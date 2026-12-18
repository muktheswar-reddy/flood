import { NextResponse } from "next/server";
import {
  computeSwarmKpis,
  injectStaleSensorFaultsSimulation,
  resetSwarmState,
  triggerFloodHazardSimulation,
  triggerScarceMedicalSimulation,
} from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import { resolveSwarmStateWithFallback } from "@/lib/stateFallback";
import {
  canMutateForRole,
  checkRateLimit,
  getClientRateLimitKey,
  redactSwarmStateForRole,
  resolveUserRoleFromHeader,
  safeApiError,
} from "@/lib/security";
import { SimulationActionSchema } from "@/schemas/logistics";
import { verifyFirebaseRbacSession } from "@/services/firebaseService";

export async function POST(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "simulate"), 60, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const role = resolveUserRoleFromHeader(request.headers.get("x-user-role"));
  verifyFirebaseRbacSession(role);

  if (!canMutateForRole(role)) {
    return safeApiError(
      403,
      "Viewer role is read-only. Switch to Operator or Admin to run disaster simulations.",
      "FORBIDDEN_ROLE",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return safeApiError(400, "Invalid JSON request body", "INVALID_JSON");
  }

  const parsed = SimulationActionSchema.safeParse(body);
  if (!parsed.success) {
    return safeApiError(400, "Invalid simulation action", "VALIDATION_ERROR", {
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  try {
    const actor = request.headers.get("x-user-actor")?.trim() || `${role}-Commander`;
    const rawFallback =
      typeof body === "object" && body !== null && "clientState" in body
        ? (body as { clientState?: unknown }).clientState
        : undefined;
    const baseState =
      parsed.data.action === "RESET_DEMO"
        ? undefined
        : resolveSwarmStateWithFallback(rawFallback);
    let nextState;
    let message = "";

    switch (parsed.data.action) {
      case "TRIGGER_FLOOD_HAZARD": {
        const res = await triggerFloodHazardSimulation(actor, role, baseState);
        nextState = res.state;
        message = res.message;
        break;
      }
      case "INJECT_STALE_FAULTS": {
        const res = await injectStaleSensorFaultsSimulation(actor, role, baseState);
        nextState = res.state;
        message = res.message;
        break;
      }
      case "TRIGGER_SCARCE_MEDICAL": {
        const res = await triggerScarceMedicalSimulation(actor, role, baseState);
        nextState = res.state;
        message = res.message;
        break;
      }
      case "RESET_DEMO": {
        nextState = resetSwarmState();
        message = "Swarm simulation reset to clean baseline scenario.";
        break;
      }
    }

    const redactedState = redactSwarmStateForRole(nextState, role);
    const kpis = computeSwarmKpis(redactedState);
    const chainStatus = verifyAuditChain(redactedState.auditLog);

    return NextResponse.json({
      ok: true,
      message,
      kpis,
      chainStatus,
      state: redactedState,
    });
  } catch {
    return safeApiError(
      500,
      "Failed to execute simulation event.",
      "INTERNAL_ERROR",
    );
  }
}
