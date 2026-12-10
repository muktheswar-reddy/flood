import {
  type FreshnessStatus,
  type ReliefRequest,
  type RequestUrgency,
  getPriorityRankForRecipient,
} from "@/schemas/logistics";

export interface FreshnessEvaluation {
  status: FreshnessStatus;
  ageMinutes: number;
  isStale: boolean;
  isUncertain: boolean;
  reason: string;
}

const DEFAULT_FRESHNESS_THRESHOLD_MINUTES = 15;
const DEFAULT_CONFIDENCE_THRESHOLD = 0.75;

/**
 * Resolves configured freshness and confidence thresholds from environment variables.
 */
export function getGuardrailThresholds(): {
  freshnessThresholdMinutes: number;
  confidenceThreshold: number;
} {
  const envFreshness = Number(process.env.FRESHNESS_THRESHOLD_MINUTES);
  const envConfidence = Number(process.env.CONFIDENCE_THRESHOLD);

  const freshnessThresholdMinutes =
    Number.isFinite(envFreshness) && envFreshness > 0
      ? envFreshness
      : DEFAULT_FRESHNESS_THRESHOLD_MINUTES;
  const confidenceThreshold =
    Number.isFinite(envConfidence) && envConfidence > 0 && envConfidence <= 1
      ? envConfidence
      : DEFAULT_CONFIDENCE_THRESHOLD;

  return { freshnessThresholdMinutes, confidenceThreshold };
}

/**
 * Evaluates feed freshness (age vs. threshold) and uncertainty (confidence vs. threshold).
 */
export function evaluateFreshness(
  timestampIso: string,
  confidenceScore: number,
  nowMs: number = Date.now(),
  freshnessThresholdMinutes?: number,
  confidenceThreshold?: number,
): FreshnessEvaluation {
  const defaults = getGuardrailThresholds();
  const maxAgeMin =
    freshnessThresholdMinutes ?? defaults.freshnessThresholdMinutes;
  const minConf = confidenceThreshold ?? defaults.confidenceThreshold;

  const parsedMs = Date.parse(timestampIso);
  const ageMinutes = Number.isFinite(parsedMs)
    ? Math.max(0, Math.round(((nowMs - parsedMs) / 60_000) * 10) / 10)
    : maxAgeMin + 1;

  const isStale = ageMinutes > maxAgeMin;
  const isUncertain = confidenceScore < minConf;

  let status: FreshnessStatus = "FRESH";
  if (isStale && isUncertain) {
    status = "STALE_AND_UNCERTAIN";
  } else if (isStale) {
    status = "STALE";
  } else if (isUncertain) {
    status = "UNCERTAIN";
  }

  const reasons: string[] = [];
  if (isStale) {
    reasons.push(`Feed age ${ageMinutes}m exceeds ${maxAgeMin}m threshold`);
  }
  if (isUncertain) {
    reasons.push(
      `Confidence ${(confidenceScore * 100).toFixed(0)}% below ${(minConf * 100).toFixed(0)}% minimum`,
    );
  }

  return {
    status,
    ageMinutes,
    isStale,
    isUncertain,
    reason:
      reasons.length > 0
        ? reasons.join("; ")
        : "Verified within freshness and confidence limits",
  };
}

const URGENCY_WEIGHT: Record<RequestUrgency, number> = {
  CRITICAL: 1,
  HIGH: 2,
  MODERATE: 3,
};

/**
 * Strictly prioritizes Life-Critical recipients (Hospitals, Rescue Teams, Vulnerable Shelters)
 * as Priority 1 ahead of General Clinics (Priority 2) and Regional Depots (Priority 3),
 * then sorts by urgency and oldest requestedAt timestamp.
 */
export function sortReliefRequestsByPriority(
  requests: readonly ReliefRequest[],
): ReliefRequest[] {
  return [...requests].sort((a, b) => {
    const rankA = getPriorityRankForRecipient(a.recipientCategory);
    const rankB = getPriorityRankForRecipient(b.recipientCategory);
    if (rankA !== rankB) {
      return rankA - rankB;
    }

    const urgA = URGENCY_WEIGHT[a.urgency];
    const urgB = URGENCY_WEIGHT[b.urgency];
    if (urgA !== urgB) {
      return urgA - urgB;
    }

    return Date.parse(a.requestedAt) - Date.parse(b.requestedAt);
  });
}
