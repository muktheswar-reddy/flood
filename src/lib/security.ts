import { NextResponse } from "next/server";
import {
  type SwarmState,
  type UserRole,
  UserRoleSchema,
} from "@/schemas/logistics";

export const REDACTED_TOKEN = "[REDACTED]";

/**
 * Checks whether a given RBAC role has write/mutation permissions.
 * Viewer is strictly read-only.
 */
export function canMutateForRole(role: UserRole): boolean {
  return role === "Admin" || role === "Operator";
}

/**
 * Resolves and strictly validates the user role from request headers.
 */
export function resolveUserRoleFromHeader(
  headerValue: string | null | undefined,
): UserRole {
  const parsed = UserRoleSchema.safeParse(headerValue);
  return parsed.success ? parsed.data : "Operator";
}

/**
 * Redacts sensitive PII fields (supplier phone numbers, exact warehouse coordinates,
 * warehouse manager names, and vehicle driver PII) for non-Admin roles.
 */
export function redactSwarmStateForRole(
  state: SwarmState,
  role: UserRole,
): SwarmState {
  if (role === "Admin") {
    return state;
  }

  const redactedSuppliers = state.suppliers.map((supplier) => ({
    ...supplier,
    contactPhone: REDACTED_TOKEN,
    managerName: REDACTED_TOKEN,
    exactCoordinatesDisplay: `${REDACTED_TOKEN} (Sector ~${supplier.coordinates.lat.toFixed(1)}, ${supplier.coordinates.lng.toFixed(1)})`,
    coordinatesPrecision: "MASKED" as const,
    coordinates: {
      lat: Math.round(supplier.coordinates.lat * 10) / 10,
      lng: Math.round(supplier.coordinates.lng * 10) / 10,
    },
  }));

  const redactedVehicles = state.vehicles.map((vehicle) => ({
    ...vehicle,
    driverName: REDACTED_TOKEN,
    driverPhone: REDACTED_TOKEN,
  }));

  return {
    ...state,
    suppliers: redactedSuppliers,
    vehicles: redactedVehicles,
  };
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitBucket>();

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetInMs: number;
}

/**
 * Fixed-window API rate limiter keyed by client identifier and route.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number = 90,
  windowMs: number = 60_000,
  nowMs: number = Date.now(),
): RateLimitResult {
  const existing = rateLimitStore.get(key);
  if (!existing || nowMs >= existing.resetAt) {
    rateLimitStore.set(key, { count: 1, resetAt: nowMs + windowMs });
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - 1),
      resetInMs: windowMs,
    };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      resetInMs: Math.max(0, existing.resetAt - nowMs),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    resetInMs: Math.max(0, existing.resetAt - nowMs),
  };
}

/**
 * Extracts a safe rate-limit key from incoming Request headers.
 */
export function getClientRateLimitKey(request: Request, routeTag: string): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const firstIp = forwarded?.split(",")[0]?.trim() || "local-client";
  return `${routeTag}:${firstIp}`;
}

/**
 * Builds a sanitized JSON error response without leaking stack traces or internals.
 */
export function safeApiError(
  status: number,
  message: string,
  code: string = "REQUEST_ERROR",
  details?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    {
      ok: false,
      code,
      error: message,
      ...(details ? { details } : {}),
    },
    { status },
  );
}
