import { NextResponse } from "next/server";
import { getOrInitSwarmState } from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import {
  checkRateLimit,
  getClientRateLimitKey,
  resolveUserRoleFromHeader,
  safeApiError,
} from "@/lib/security";
import { AuditQuerySchema } from "@/schemas/logistics";

export async function GET(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "audit"), 120, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const url = new URL(request.url);
  const parsed = AuditQuerySchema.safeParse({
    search: url.searchParams.get("search") ?? undefined,
    actor: url.searchParams.get("actor") ?? undefined,
    actionType: url.searchParams.get("actionType") ?? undefined,
    outcome: url.searchParams.get("outcome") ?? undefined,
    freshness: url.searchParams.get("freshness") ?? undefined,
  });

  if (!parsed.success) {
    return safeApiError(400, "Invalid audit query parameters", "VALIDATION_ERROR");
  }

  const role = resolveUserRoleFromHeader(
    url.searchParams.get("role") ?? request.headers.get("x-user-role"),
  );
  const state = getOrInitSwarmState();
  const chainStatus = verifyAuditChain(state.auditLog);

  const q = parsed.data;
  const searchLower = q.search?.trim().toLowerCase() ?? "";

  const entries = state.auditLog.filter((entry) => {
    if (q.actor && q.actor !== "ALL" && entry.actor !== q.actor) return false;
    if (q.actionType && q.actionType !== "ALL" && entry.actionType !== q.actionType)
      return false;
    if (q.outcome && q.outcome !== "ALL" && entry.outcome !== q.outcome) return false;
    if (q.freshness && q.freshness !== "ALL" && entry.freshnessStatus !== q.freshness)
      return false;
    if (searchLower) {
      const hay = `${entry.actor} ${entry.actionType} ${entry.rationale} ${entry.outcome} ${entry.hash}`.toLowerCase();
      if (!hay.includes(searchLower)) return false;
    }
    return true;
  });

  return NextResponse.json({
    ok: true,
    role,
    chainStatus,
    totalEvents: state.auditLog.length,
    staleFeedsFlagged: state.auditLog.filter(
      (e) => e.freshnessStatus !== "FRESH",
    ).length,
    entries,
  });
}
