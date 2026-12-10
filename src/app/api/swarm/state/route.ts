import { NextResponse } from "next/server";
import { computeSwarmKpis, getOrInitSwarmState } from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import {
  checkRateLimit,
  getClientRateLimitKey,
  redactSwarmStateForRole,
  resolveUserRoleFromHeader,
  safeApiError,
} from "@/lib/security";
import {
  isFirebaseConfigured,
  verifyFirebaseRbacSession,
} from "@/services/firebaseService";
import { isGeminiConfigured } from "@/services/geminiService";

export async function GET(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "state"), 180, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const url = new URL(request.url);
  const roleParam = url.searchParams.get("role") ?? request.headers.get("x-user-role");
  const role = resolveUserRoleFromHeader(roleParam);
  const rbacSession = verifyFirebaseRbacSession(role);

  const rawState = getOrInitSwarmState();
  const redactedState = redactSwarmStateForRole(rawState, role);
  const kpis = computeSwarmKpis(redactedState);
  const chainStatus = verifyAuditChain(redactedState.auditLog);

  return NextResponse.json({
    ok: true,
    role,
    rbacSession,
    kpis,
    chainStatus,
    services: {
      gemini: isGeminiConfigured(),
      maps: Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim()),
      firebase: isFirebaseConfigured(),
    },
    state: redactedState,
  });
}
