import { createInitialSwarmState } from "@/agents/seedData";
import { getOrInitSwarmState } from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import { SwarmStateSchema, type SwarmState } from "@/schemas/logistics";
import { setInMemorySwarmState } from "@/services/firebaseService";

/**
 * Restores unredacted supplier/vehicle PII from seed baselines when a redacted
 * client snapshot hydrates a fresh serverless container.
 */
function rehydrateBaselinePii(candidate: SwarmState): SwarmState {
  const baseline = createInitialSwarmState();
  const supById = new Map(baseline.suppliers.map((s) => [s.id, s]));
  const vehById = new Map(baseline.vehicles.map((v) => [v.id, v]));

  return {
    ...candidate,
    suppliers: candidate.suppliers.map((sup) => {
      const seed = supById.get(sup.id);
      if (!seed) return sup;
      return {
        ...sup,
        contactPhone: seed.contactPhone,
        managerName: seed.managerName,
        exactCoordinatesDisplay: seed.exactCoordinatesDisplay,
        coordinatesPrecision: "EXACT",
      };
    }),
    vehicles: candidate.vehicles.map((veh) => {
      const seed = vehById.get(veh.id);
      if (!seed) return veh;
      return {
        ...veh,
        driverName: seed.driverName,
        driverPhone: seed.driverPhone,
      };
    }),
  };
}

/**
 * Resolves the authoritative server SwarmState, safely adopting a verified
 * client snapshot only when a cold serverless instance lacks newer session state.
 */
export function resolveSwarmStateWithFallback(
  rawFallbackState: unknown,
  requiredApprovalId?: string,
): SwarmState {
  const serverState = getOrInitSwarmState();
  if (!rawFallbackState) {
    return serverState;
  }

  const parsed = SwarmStateSchema.safeParse(rawFallbackState);
  if (!parsed.success) {
    return serverState;
  }

  const candidate = parsed.data;
  if (!verifyAuditChain(candidate.auditLog).valid) {
    return serverState;
  }

  const serverMissingTarget =
    Boolean(requiredApprovalId) &&
    !serverState.approvals.some((a) => a.id === requiredApprovalId) &&
    candidate.approvals.some((a) => a.id === requiredApprovalId);

  const clientHasNewerLedger =
    candidate.auditLog.length > serverState.auditLog.length;

  if (serverMissingTarget || clientHasNewerLedger) {
    const hydrated = rehydrateBaselinePii(candidate);
    setInMemorySwarmState(hydrated);
    return hydrated;
  }

  return serverState;
}
