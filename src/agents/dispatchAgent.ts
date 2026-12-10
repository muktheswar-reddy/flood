import type {
  AgentStatus,
  Coordinates,
  ReliefRequest,
} from "@/schemas/logistics";
import type { SupplyAgentReport } from "./supplyAgent";
import type { VehicleAgentReport } from "./vehicleAgent";
import type { RoutingAgentReport } from "./routingAgent";

export type DispatchValidationOutcome =
  | "READY_FOR_DISPATCH"
  | "DUPLICATE_BLOCKED"
  | "IMPOSSIBLE_ORDER_REJECTED"
  | "NO_VERIFIED_FLEET";

export interface DispatchPlan {
  requestId: string;
  idempotencyKey: string;
  supplierId: string;
  supplierName: string;
  vehicleId: string;
  vehicleCallsign: string;
  etaMinutes: number;
  routeWaypoints: Coordinates[];
  detourWaypoints: Coordinates[];
  avoidedHazards: string[];
}

export interface DispatchAgentReport {
  status: AgentStatus;
  outcome: DispatchValidationOutcome;
  plan: DispatchPlan | null;
  reason: string;
  summary: string;
  details: string[];
  confidence: number;
}

/**
 * Checks idempotency key in O(1) against processed keys Set.
 */
export function isDuplicateIdempotencyKey(
  idempotencyKey: string,
  processedKeys: ReadonlySet<string>,
): boolean {
  return processedKeys.has(idempotencyKey);
}

/**
 * Dispatch Agent: generates validated delivery plans, enforces idempotency keys
 * to block duplicate orders, and rejects impossible orders exceeding stock or capacity.
 */
export function runDispatchAgent(params: {
  request: ReliefRequest;
  processedKeys: ReadonlySet<string>;
  supplyReport: SupplyAgentReport;
  vehicleReport: VehicleAgentReport;
  routingReport: RoutingAgentReport | null;
}): DispatchAgentReport {
  if (isDuplicateIdempotencyKey(params.request.idempotencyKey, params.processedKeys)) {
    return {
      status: "BLOCKED",
      outcome: "DUPLICATE_BLOCKED",
      plan: null,
      reason: `Duplicate idempotency key "${params.request.idempotencyKey}" rejected to prevent double-dispatch.`,
      summary: `Blocked duplicate order (${params.request.idempotencyKey}).`,
      details: [
        `Idempotency check failed: key "${params.request.idempotencyKey}" already processed.`,
        "No inventory reservation or fleet assignment created.",
      ],
      confidence: 1.0,
    };
  }

  if (!params.supplyReport.fulfilled || !params.supplyReport.selectedPlan) {
    return {
      status: "BLOCKED",
      outcome: "IMPOSSIBLE_ORDER_REJECTED",
      plan: null,
      reason:
        params.supplyReport.insufficientReason ??
        "Impossible order: requested supplies exceed regional warehouse stock.",
      summary: "Rejected impossible order (insufficient warehouse inventory).",
      details: [
        params.supplyReport.insufficientReason ?? "Stock unavailable",
      ],
      confidence: 0.99,
    };
  }

  if (params.vehicleReport.capacityExceeded) {
    return {
      status: "BLOCKED",
      outcome: "IMPOSSIBLE_ORDER_REJECTED",
      plan: null,
      reason:
        params.vehicleReport.failureReason ??
        "Impossible order: cargo exceeds fleet payload/volume limits.",
      summary: "Rejected impossible order (exceeds fleet vehicle capacity).",
      details: [
        params.vehicleReport.failureReason ?? "Capacity exceeded",
      ],
      confidence: 0.99,
    };
  }

  if (!params.vehicleReport.feasible || !params.vehicleReport.selectedVehicle) {
    return {
      status: "BLOCKED",
      outcome: "NO_VERIFIED_FLEET",
      plan: null,
      reason:
        params.vehicleReport.failureReason ??
        "No verified vehicle available with fresh GPS telemetry.",
      summary: "Blocked dispatch: no verified READY vehicle available.",
      details: params.vehicleReport.details,
      confidence: 0.92,
    };
  }

  const route = params.routingReport?.routePlan;
  const plan: DispatchPlan = {
    requestId: params.request.id,
    idempotencyKey: params.request.idempotencyKey,
    supplierId: params.supplyReport.selectedPlan.supplierId,
    supplierName: params.supplyReport.selectedPlan.supplierName,
    vehicleId: params.vehicleReport.selectedVehicle.id,
    vehicleCallsign: params.vehicleReport.selectedVehicle.callsign,
    etaMinutes: route?.etaMinutes ?? 35,
    routeWaypoints: route?.directRoute ?? [
      params.supplyReport.selectedPlan.supplierCoordinates,
      params.request.destination,
    ],
    detourWaypoints: route?.detourRoute ?? [
      params.supplyReport.selectedPlan.supplierCoordinates,
      params.request.destination,
    ],
    avoidedHazards: route
      ? [...route.avoidedHazardTitles, ...route.avoidedClosures]
      : [],
  };

  return {
    status: "VERIFIED",
    outcome: "READY_FOR_DISPATCH",
    plan,
    reason: `Dispatch manifest generated for ${plan.vehicleCallsign} from ${plan.supplierName} (ETA ${plan.etaMinutes}m).`,
    summary: `Manifest compiled: ${plan.vehicleCallsign} -> ${params.request.recipientName} (ETA ${plan.etaMinutes}m).`,
    details: [
      `Idempotency key verified unique: ${plan.idempotencyKey}`,
      `Origin depot: ${plan.supplierName}`,
      `Assigned unit: ${plan.vehicleCallsign}`,
      `Estimated transit: ${plan.etaMinutes} minutes`,
    ],
    confidence: 0.96,
  };
}
