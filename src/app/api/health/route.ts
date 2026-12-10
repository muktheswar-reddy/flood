import { NextResponse } from "next/server";
import { isGeminiConfigured } from "@/services/geminiService";
import { isFirebaseConfigured } from "@/services/firebaseService";
import { checkRateLimit, getClientRateLimitKey, safeApiError } from "@/lib/security";

export async function GET(request: Request): Promise<NextResponse> {
  const rate = checkRateLimit(getClientRateLimitKey(request, "health"), 120, 60_000);
  if (!rate.allowed) {
    return safeApiError(429, "Rate limit exceeded", "RATE_LIMITED");
  }

  return NextResponse.json({
    ok: true,
    status: "healthy",
    services: {
      geminiApi: isGeminiConfigured() ? "live" : "deterministic-fallback",
      googleMaps: process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim()
        ? "live"
        : "tactical-svg-fallback",
      firebase: isFirebaseConfigured() ? "live" : "in-memory-fallback",
    },
    timestamp: new Date().toISOString(),
  });
}
