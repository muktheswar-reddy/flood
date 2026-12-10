import { computeSafeDetourRoute, type RouteCalculationResult } from "@/lib/geo";
import type {
  AgentStatus,
  Coordinates,
  ReliefRequest,
  WeatherHazardFeed,
} from "@/schemas/logistics";

export interface RoutingAgentReport {
  status: AgentStatus;
  routePlan: RouteCalculationResult;
  highRiskDetour: boolean;
  summary: string;
  details: string[];
  confidence: number;
}

/**
 * Routing Agent: calculates safe detour polylines around flood/wildfire polygons
 * and closed roads.
 */
export function runRoutingAgent(params: {
  origin: Coordinates;
  destination: Coordinates;
  weatherFeeds: readonly WeatherHazardFeed[];
}): RoutingAgentReport {
  const allClosures = params.weatherFeeds.flatMap((f) => f.roadClosures);
  const routePlan = computeSafeDetourRoute(
    params.origin,
    params.destination,
    params.weatherFeeds,
    allClosures,
  );

  const highRiskDetour =
    routePlan.intersectsHazard &&
    params.weatherFeeds.some(
      (f) =>
        routePlan.avoidedHazardIds.includes(f.id) &&
        (f.severity === "CRITICAL" || f.severity === "ELEVATED"),
    );

  const status: AgentStatus = highRiskDetour
    ? "WARNING"
    : routePlan.intersectsHazard
      ? "VERIFIED"
      : "VERIFIED";

  const summary = routePlan.intersectsHazard
    ? `Safe detour computed (+${routePlan.detourExtraKm} km, ETA ${routePlan.etaMinutes}m) bypassing ${routePlan.avoidedHazardTitles.join(", ") || "roadblocks"}.`
    : `Direct corridor verified clear (${routePlan.directDistanceKm} km, ETA ${routePlan.etaMinutes}m).`;

  return {
    status,
    routePlan,
    highRiskDetour,
    summary,
    details: [
      `Direct distance: ${routePlan.directDistanceKm} km | Safe route: ${routePlan.detourDistanceKm} km`,
      `Hazards bypassed: ${routePlan.avoidedHazardTitles.join(", ") || "None"}`,
      `Road closures avoided: ${routePlan.avoidedClosures.join(", ") || "None"}`,
    ],
    confidence: 0.93,
  };
}

export interface MidTransitRerouteUpdate {
  requestId: string;
  requestTitle: string;
  detourWaypoints: Coordinates[];
  avoidedHazards: string[];
  etaMinutes: number;
}

/**
 * Monitors active en-route dispatches when a new hazard appears and recomputes
 * safe detours for any active route now intersecting hazard polygons.
 */
export function monitorActiveDispatchesForReroute(
  requests: readonly ReliefRequest[],
  weatherFeeds: readonly WeatherHazardFeed[],
): {
  rerouted: MidTransitRerouteUpdate[];
  updatedRequests: ReliefRequest[];
} {
  const allClosures = weatherFeeds.flatMap((f) => f.roadClosures);
  const rerouted: MidTransitRerouteUpdate[] = [];

  const updatedRequests = requests.map((req) => {
    if (req.status !== "DISPATCHED" && req.status !== "APPROVED") {
      return req;
    }

    const currentRoute = req.detourWaypoints ?? req.routeWaypoints;
    const origin = currentRoute?.[0];
    if (!origin) {
      return req;
    }

    const recalculated = computeSafeDetourRoute(
      origin,
      req.destination,
      weatherFeeds,
      allClosures,
    );

    const existingAvoided = new Set(req.avoidedHazards ?? []);
    const newlyAvoided = recalculated.avoidedHazardTitles.filter(
      (title) => !existingAvoided.has(title),
    );

    if (recalculated.intersectsHazard && newlyAvoided.length > 0) {
      const mergedAvoided = Array.from(
        new Set([...existingAvoided, ...recalculated.avoidedHazardTitles]),
      );
      rerouted.push({
        requestId: req.id,
        requestTitle: req.title,
        detourWaypoints: recalculated.detourRoute,
        avoidedHazards: mergedAvoided,
        etaMinutes: recalculated.etaMinutes,
      });

      return {
        ...req,
        status: "REROUTED" as const,
        detourWaypoints: recalculated.detourRoute,
        avoidedHazards: mergedAvoided,
        etaMinutes: recalculated.etaMinutes,
        statusReason: `Dynamic mid-transit reroute avoiding ${newlyAvoided.join(", ")}`,
      };
    }

    return req;
  });

  return { rerouted, updatedRequests };
}
