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
import { resolveSwarmStateWithFallback } from "@/lib/stateFallback";
import type { SwarmState, UserRole } from "@/schemas/logistics";
import {
  isFirebaseConfigured,
  verifyFirebaseRbacSession,
} from "@/services/firebaseService";
import { isGeminiConfigured } from "@/services/geminiService";

function buildStateResponse(role: UserRole, rawState: SwarmState): NextResponse {
  const rbacSession = verifyFirebaseRbacSession(role);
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

export async function GET(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "state"), 180, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  const url = new URL(request.url);
  const roleParam = url.searchParams.get("role") ?? request.headers.get("x-user-role");
  const role = resolveUserRoleFromHeader(roleParam);
  return buildStateResponse(role, getOrInitSwarmState());
}

export async function POST(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "state"), 180, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const bodyObj =
    typeof body === "object" && body !== null
      ? (body as { role?: unknown; clientState?: unknown })
      : {};
  const roleParam =
    typeof bodyObj.role === "string"
      ? bodyObj.role
      : request.headers.get("x-user-role");
  const role = resolveUserRoleFromHeader(roleParam);
  const rawState = resolveSwarmStateWithFallback(bodyObj.clientState);
  return buildStateResponse(role, rawState);
}
