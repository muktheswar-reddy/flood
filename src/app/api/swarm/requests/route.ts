import { NextResponse } from "next/server";
import {
  computeSwarmKpis,
  processReliefRequestInSwarm,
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
import { CreateReliefRequestInputSchema } from "@/schemas/logistics";
import { verifyFirebaseRbacSession } from "@/services/firebaseService";

export async function POST(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "requests"), 60, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const role = resolveUserRoleFromHeader(request.headers.get("x-user-role"));
  verifyFirebaseRbacSession(role);

  if (!canMutateForRole(role)) {
    return safeApiError(
      403,
      "Viewer role is read-only. Switch to Operator or Admin to submit relief dispatches.",
      "FORBIDDEN_ROLE",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return safeApiError(400, "Invalid JSON request body", "INVALID_JSON");
  }

  const parsed = CreateReliefRequestInputSchema.safeParse(body);
  if (!parsed.success) {
    return safeApiError(400, "Validation failed for relief request", "VALIDATION_ERROR", {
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
    const baseState = resolveSwarmStateWithFallback(rawFallback);
    const result = await processReliefRequestInSwarm(parsed.data, actor, role, baseState);
    const redactedState = redactSwarmStateForRole(result.state, role);
    const kpis = computeSwarmKpis(redactedState);
    const chainStatus = verifyAuditChain(redactedState.auditLog);

    const status =
      result.code === "DUPLICATE_BLOCKED"
        ? 409
        : result.code === "IMPOSSIBLE_ORDER_REJECTED" || result.code === "BLOCKED"
          ? 422
          : 201;

    return NextResponse.json(
      {
        ok: result.accepted,
        code: result.code,
        message: result.message,
        request: result.request,
        kpis,
        chainStatus,
        state: redactedState,
      },
      { status },
    );
  } catch {
    return safeApiError(
      500,
      "Internal swarm coordination error while processing relief request.",
      "INTERNAL_ERROR",
    );
  }
}
