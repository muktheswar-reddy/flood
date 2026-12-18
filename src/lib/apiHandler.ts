/**
 * Centralized API route handler utilities.
 * Provides consistent request parsing, Zod validation, RBAC role extraction,
 * rate limiting, and sanitized error responses across all /api/swarm/* routes.
 */

import { NextRequest, NextResponse } from "next/server";
import { z, type ZodSchema, type ZodError } from "zod";
import {
  canMutateForRole,
  checkRateLimit,
  getClientRateLimitKey,
  resolveUserRoleFromHeader,
  safeApiError,
  RateLimitResult,
} from "./security";
import { createApiLogger } from "./logger";
import { CONFIG } from "@/config/constants";

const routeLogger = createApiLogger;

export interface ApiHandlerConfig<
  TBody extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Zod schema for request body validation */
  bodySchema?: ZodSchema<TBody>;
  /** Required RBAC role for mutation operations */
  requireMutationRole?: boolean;
  /** Rate limit configuration */
  rateLimit?: {
    maxRequests: number;
    windowMs: number;
    routeTag: string;
  };
  /** Skip body parsing for GET/DELETE */
  skipBodyParse?: boolean;
}

export interface ValidatedRequest<
  TBody extends Record<string, unknown> = Record<string, unknown>,
> {
  request: NextRequest;
  body: TBody;
  role: ReturnType<typeof resolveUserRoleFromHeader>;
  rateLimit: RateLimitResult;
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  details?: Record<string, unknown>;
}

/**
 * Creates a standardized success response.
 */
export function apiSuccess<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data }, { status: CONFIG.HTTP.STATUS.OK });
}

/**
 * Creates a standardized created response.
 */
export function apiCreated<T>(data: T): NextResponse {
  return NextResponse.json({ ok: true, data }, { status: CONFIG.HTTP.STATUS.CREATED });
}

/**
 * Centralized request handler with validation, rate limiting, and RBAC.
 */
export async function handleApiRequest<
  TBody extends Record<string, unknown> = Record<string, unknown>,
  TResponse = unknown,
>(
  request: NextRequest,
  config: ApiHandlerConfig<TBody>,
  handler: (validated: ValidatedRequest<TBody>) => Promise<ApiResponse<TResponse>>,
): Promise<NextResponse> {
  const routeTag = config.rateLimit?.routeTag ?? "default";
  const apiLogger = routeLogger(routeTag);

  // 1. Rate limiting
  if (config.rateLimit) {
    const rateKey = getClientRateLimitKey(request, routeTag);
    const rateResult = checkRateLimit(
      rateKey,
      config.rateLimit.maxRequests,
      config.rateLimit.windowMs,
    );

    if (!rateResult.allowed) {
      apiLogger.warn("Rate limit exceeded", { routeTag, rateKey });
      return safeApiError(
        CONFIG.HTTP.STATUS.TOO_MANY_REQUESTS,
        "Rate limit exceeded",
        "RATE_LIMITED",
        { resetInMs: rateResult.resetInMs },
      );
    }
  }

  // 2. Role resolution
  const role = resolveUserRoleFromHeader(request.headers.get("x-user-role"));

  // 3. Mutation permission check
  if (config.requireMutationRole && !canMutateForRole(role)) {
    apiLogger.warn("Mutation attempted by read-only role", { role });
    return safeApiError(
      CONFIG.HTTP.STATUS.FORBIDDEN,
      `${role} role is read-only. Switch to Operator or Admin to perform this action.`,
      "FORBIDDEN_ROLE",
    );
  }

  // 4. Body parsing & validation
  let body: TBody;
  if (!config.skipBodyParse) {
    try {
      const rawBody = await request.json();
      if (config.bodySchema) {
        const parsed = config.bodySchema.safeParse(rawBody);
        if (!parsed.success) {
          apiLogger.warn("Validation failed", {
            routeTag,
            issues: parsed.error.issues.map((i) => ({
              path: i.path.join("."),
              message: i.message,
            })),
          });
          return safeApiError(
            CONFIG.HTTP.STATUS.BAD_REQUEST,
            "Invalid request body",
            "VALIDATION_ERROR",
            { issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
          );
        }
        body = parsed.data;
      } else {
        body = rawBody as TBody;
      }
    } catch {
      apiLogger.warn("Invalid JSON body", { routeTag });
      return safeApiError(
        CONFIG.HTTP.STATUS.BAD_REQUEST,
        "Invalid JSON request body",
        "INVALID_JSON",
      );
    }
  } else {
    body = {} as TBody;
  }

  // 5. Execute handler
  const rateResult = config.rateLimit
    ? checkRateLimit(getClientRateLimitKey(request, routeTag), config.rateLimit.maxRequests, config.rateLimit.windowMs)
    : { allowed: true, remaining: 0, resetInMs: 0 };

  try {
    const validated: ValidatedRequest<TBody> = {
      request,
      body,
      role,
      rateLimit: rateResult,
    };

    const result = await handler(validated);

    if (result.ok) {
      return NextResponse.json(
        { ok: true, data: result.data },
        { status: CONFIG.HTTP.STATUS.OK },
      );
    }

    return safeApiError(
      CONFIG.HTTP.STATUS.BAD_REQUEST,
      result.error ?? "Request failed",
      result.code ?? "REQUEST_ERROR",
      result.details,
    );
  } catch (error) {
    apiLogger.error("Unhandled route error", { error: String(error) });
    return safeApiError(
      CONFIG.HTTP.STATUS.INTERNAL_SERVER_ERROR,
      "Internal server error",
      "INTERNAL_ERROR",
    );
  }
}

/**
 * Convenience wrapper for GET routes.
 */
export function handleGetRequest<
  TBody extends Record<string, unknown> = Record<string, unknown>,
  TResponse = unknown,
>(
  request: NextRequest,
  config: Omit<ApiHandlerConfig<TBody>, "skipBodyParse" | "requireMutationRole">,
  handler: (validated: ValidatedRequest<TBody>) => Promise<ApiResponse<TResponse>>,
): Promise<NextResponse> {
  return handleApiRequest(request, { ...config, skipBodyParse: true }, handler);
}

/**
 * Convenience wrapper for POST/PUT/PATCH routes requiring mutation role.
 */
export function handleMutationRequest<
  TBody extends Record<string, unknown> = Record<string, unknown>,
  TResponse = unknown,
>(
  request: NextRequest,
  config: Omit<ApiHandlerConfig<TBody>, "requireMutationRole">,
  handler: (validated: ValidatedRequest<TBody>) => Promise<ApiResponse<TResponse>>,
): Promise<NextResponse> {
  return handleApiRequest(request, { ...config, requireMutationRole: true }, handler);
}

/**
 * Extracts query parameters as a typed object.
 */
export function getQueryParams<T extends Record<string, string>>(
  request: NextRequest,
): T {
  const params = new URL(request.url).searchParams;
  const result: Record<string, string> = {};
  params.forEach((value, key) => {
    result[key] = value;
  });
  return result as T;
}

/**
 * Sanitizes an error for logging without exposing sensitive data.
 */
export function sanitizeError(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * Type guard for Zod validation errors.
 */
export function isZodError(error: unknown): error is ZodError {
  return error instanceof z.ZodError;
}

/**
 * Creates a rate-limited handler for high-frequency endpoints.
 */
export function withRateLimit<
  TBody extends Record<string, unknown> = Record<string, unknown>,
>(
  handler: (validated: ValidatedRequest<TBody>) => Promise<ApiResponse<unknown>>,
  maxRequests: number,
  windowMs: number,
  routeTag: string,
): (request: NextRequest) => Promise<NextResponse> {
  return (request: NextRequest) =>
    handleApiRequest(
      request,
      {
        rateLimit: { maxRequests, windowMs, routeTag },
        skipBodyParse: request.method === "GET" || request.method === "DELETE",
      },
      handler,
    );
}