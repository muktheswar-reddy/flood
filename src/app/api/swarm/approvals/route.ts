import { NextResponse } from "next/server";
import {
  computeSwarmKpis,
  resolveApprovalDecisionInSwarm,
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
import { ApprovalDecisionInputSchema } from "@/schemas/logistics";
import { verifyFirebaseRbacSession } from "@/services/firebaseService";

export async function POST(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "approvals"), 60, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const role = resolveUserRoleFromHeader(request.headers.get("x-user-role"));
  verifyFirebaseRbacSession(role);

  if (!canMutateForRole(role)) {
    return safeApiError(
      403,
      "Viewer role cannot approve or reject dispatches. Switch to Operator or Admin.",
      "FORBIDDEN_ROLE",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return safeApiError(400, "Invalid JSON request body", "INVALID_JSON");
  }

  const parsed = ApprovalDecisionInputSchema.safeParse(body);
  if (!parsed.success) {
    return safeApiError(400, "Validation failed for approval decision", "VALIDATION_ERROR", {
      issues: parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      })),
    });
  }

  try {
    const actor = request.headers.get("x-user-actor")?.trim() || `${role}-Reviewer`;
    const rawFallback =
      typeof body === "object" && body !== null && "clientState" in body
        ? (body as { clientState?: unknown }).clientState
        : undefined;
    const baseState = resolveSwarmStateWithFallback(
      rawFallback,
      parsed.data.approvalId,
    );
    const result = await resolveApprovalDecisionInSwarm(
      parsed.data,
      actor,
      role,
      baseState,
    );

    if (!result.ok) {
      return safeApiError(422, result.message, "APPROVAL_RULE_VIOLATION");
    }

    const redactedState = redactSwarmStateForRole(result.state, role);
    const kpis = computeSwarmKpis(redactedState);
    const chainStatus = verifyAuditChain(redactedState.auditLog);

    return NextResponse.json({
      ok: true,
      message: result.message,
      kpis,
      chainStatus,
      state: redactedState,
    });
  } catch {
    return safeApiError(
      500,
      "Internal error resolving HITL approval decision.",
      "INTERNAL_ERROR",
    );
  }
}
