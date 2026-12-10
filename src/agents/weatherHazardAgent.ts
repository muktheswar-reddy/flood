import { evaluateFreshness, type FreshnessEvaluation } from "@/lib/freshness";
import {
  doesSegmentIntersectPolygon,
  haversineKm,
  isPointInPolygon,
} from "@/lib/geo";
import { summarizeHazardWithGemini } from "@/services/geminiService";
import type {
  AgentStatus,
  Coordinates,
  DisasterType,
  FreshnessStatus,
  RoadClosure,
  WeatherHazardFeed,
} from "@/schemas/logistics";

export interface WeatherHazardReport {
  status: AgentStatus;
  riskScore: number;
  freshnessStatus: FreshnessStatus;
  staleFeeds: Array<{ id: string; title: string; eval: FreshnessEvaluation }>;
  uncertainFeeds: Array<{ id: string; title: string; eval: FreshnessEvaluation }>;
  intersectingHazards: WeatherHazardFeed[];
  nearbyRoadClosures: RoadClosure[];
  blocksAutonomousRouting: boolean;
  requiresHighClearanceVehicle: boolean;
  summary: string;
  details: string[];
  confidence: number;
  usedGemini: boolean;
}

/**
 * Weather & Hazard Agent: evaluates environmental risk, checks polygon intersections
 * and road closures, and flags stale or low-confidence weather feeds.
 */
export async function runWeatherHazardAgent(params: {
  origin: Coordinates;
  destination: Coordinates;
  disasterContext: DisasterType;
  weatherFeeds: readonly WeatherHazardFeed[];
  nowMs?: number;
}): Promise<WeatherHazardReport> {
  const nowMs = params.nowMs ?? Date.now();
  const staleFeeds: WeatherHazardReport["staleFeeds"] = [];
  const uncertainFeeds: WeatherHazardReport["uncertainFeeds"] = [];
  const intersectingHazards: WeatherHazardFeed[] = [];
  const nearbyRoadClosures: RoadClosure[] = [];

  for (const feed of params.weatherFeeds) {
    const evalResult = evaluateFreshness(
      feed.timestamp,
      feed.confidenceScore,
      nowMs,
    );
    if (evalResult.isStale) {
      staleFeeds.push({ id: feed.id, title: feed.title, eval: evalResult });
    }
    if (evalResult.isUncertain) {
      uncertainFeeds.push({ id: feed.id, title: feed.title, eval: evalResult });
    }

    const hitsCorridor =
      isPointInPolygon(params.destination, feed.polygon) ||
      isPointInPolygon(params.origin, feed.polygon) ||
      doesSegmentIntersectPolygon(params.origin, params.destination, feed.polygon);

    if (hitsCorridor) {
      intersectingHazards.push(feed);
    }

    for (const closure of feed.roadClosures) {
      if (
        haversineKm(closure.coordinates, params.destination) <= 12 ||
        haversineKm(closure.coordinates, params.origin) <= 12
      ) {
        nearbyRoadClosures.push(closure);
      }
    }
  }

  let freshnessStatus: FreshnessStatus = "FRESH";
  if (staleFeeds.length > 0 && uncertainFeeds.length > 0) {
    freshnessStatus = "STALE_AND_UNCERTAIN";
  } else if (staleFeeds.length > 0) {
    freshnessStatus = "STALE";
  } else if (uncertainFeeds.length > 0) {
    freshnessStatus = "UNCERTAIN";
  }

  let riskScore = 18;
  for (const h of intersectingHazards) {
    if (h.severity === "CRITICAL") riskScore += 42;
    else if (h.severity === "ELEVATED") riskScore += 28;
    else if (h.severity === "MODERATE") riskScore += 15;
    else riskScore += 8;
  }
  if (nearbyRoadClosures.length > 0) {
    riskScore += Math.min(20, nearbyRoadClosures.length * 10);
  }
  if (staleFeeds.length > 0) {
    riskScore += 18;
  }
  if (uncertainFeeds.length > 0) {
    riskScore += 16;
  }
  if (params.disasterContext === "flood" || params.disasterContext === "cyclone") {
    riskScore += 8;
  }
  riskScore = Math.min(100, riskScore);

  const hasElevatedOrCriticalHazard = intersectingHazards.some(
    (h) => h.severity === "CRITICAL" || h.severity === "ELEVATED",
  );
  const blocksAutonomousRouting =
    staleFeeds.length > 0 || uncertainFeeds.length > 0;
  const requiresHighClearanceVehicle =
    params.disasterContext === "flood" ||
    params.disasterContext === "cyclone" ||
    intersectingHazards.some(
      (h) => h.hazardType === "flood" || h.hazardType === "cyclone",
    );

  const status: AgentStatus = blocksAutonomousRouting
    ? "WARNING"
    : hasElevatedOrCriticalHazard
      ? "WARNING"
      : "VERIFIED";

  const details: string[] = [
    `Evaluated ${params.weatherFeeds.length} weather/hazard feeds (${freshnessStatus})`,
    `Corridor hazard intersections: ${intersectingHazards.map((h) => `${h.title} [${h.severity}]`).join(", ") || "None"}`,
    `Nearby road closures: ${nearbyRoadClosures.map((c) => c.name).join(", ") || "None"}`,
  ];
  if (blocksAutonomousRouting) {
    details.push(
      "GUARDRAIL TRIGGERED: Stale or low-confidence weather feed blocks autonomous high-risk routing.",
    );
  }

  const fallbackSummary =
    intersectingHazards.length > 0
      ? `Detected ${intersectingHazards.length} intersecting hazard zone(s) (${intersectingHazards.map((h) => h.severity).join("/")}); corridor risk ${riskScore}/100.`
      : blocksAutonomousRouting
        ? `Weather feed freshness warning (${freshnessStatus}); autonomous high-risk dispatch gated.`
        : `Corridor clear of active hazard polygons; environmental risk ${riskScore}/100.`;

  const geminiBrief = await summarizeHazardWithGemini(
    details.join(" | "),
    fallbackSummary,
  );

  const avgConf =
    params.weatherFeeds.length > 0
      ? params.weatherFeeds.reduce((acc, f) => acc + f.confidenceScore, 0) /
        params.weatherFeeds.length
      : 0.9;

  return {
    status,
    riskScore,
    freshnessStatus,
    staleFeeds,
    uncertainFeeds,
    intersectingHazards,
    nearbyRoadClosures,
    blocksAutonomousRouting,
    requiresHighClearanceVehicle,
    summary: geminiBrief.summary,
    details,
    confidence: Math.round(avgConf * 100) / 100,
    usedGemini: geminiBrief.usedGemini,
  };
}
