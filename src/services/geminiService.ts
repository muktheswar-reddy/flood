import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type { AgentRecommendationSummary, RecipientCategory } from "@/schemas/logistics";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

/**
 * Checks whether a Gemini API key is configured in server environment variables.
 */
export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key.length > 0);
}

/**
 * Invokes the official Gemini API (@google/genai) with structured JSON output
 * validated by Zod, falling back deterministically when GEMINI_API_KEY is unset.
 */
export async function analyzeWithGemini<T>(
  prompt: string,
  schema: z.ZodType<T>,
  fallbackFn: () => T,
): Promise<{ data: T; usedGemini: boolean }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return { data: fallbackFn(), usedGemini: false };
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.2,
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return { data: fallbackFn(), usedGemini: false };
    }

    const parsedJson: unknown = JSON.parse(rawText);
    const validated = schema.safeParse(parsedJson);
    if (!validated.success) {
      return { data: fallbackFn(), usedGemini: false };
    }

    return { data: validated.data, usedGemini: true };
  } catch {
    return { data: fallbackFn(), usedGemini: false };
  }
}

export const SupervisorConsensusOutputSchema = z.object({
  consensusReasoning: z.string().min(10).max(1200),
  conflictResolutionNote: z.string().min(5).max(400),
  recommendedOutcome: z.enum(["DISPATCHED", "PENDING_APPROVAL", "BLOCKED"]),
});
export type SupervisorConsensusOutput = z.infer<
  typeof SupervisorConsensusOutputSchema
>;

export interface SupervisorSynthesisContext {
  requestTitle: string;
  recipientName: string;
  recipientCategory: RecipientCategory;
  priorityRank: number;
  riskScore: number;
  scarcityTriggered: boolean;
  requiresHitl: boolean;
  avoidedHazards: string[];
  staleOrUncertainCount: number;
  specialistReports: AgentRecommendationSummary[];
}

/**
 * Generates an explainable 6-agent consensus summary via Gemini API,
 * or returns deterministic structured reasoning when offline / in CI.
 */
export async function generateSupervisorConsensusWithGemini(
  ctx: SupervisorSynthesisContext,
  fallbackResult: SupervisorConsensusOutput,
): Promise<{ data: SupervisorConsensusOutput; usedGemini: boolean }> {
  const prompt = [
    "You are the Supervisor Agent in a 6-agent Autonomous Emergency Response & Supply Chain Logistics Swarm.",
    "Synthesize the verified specialist agent reports into a crisp JSON object matching:",
    '{ "consensusReasoning": string, "conflictResolutionNote": string, "recommendedOutcome": "DISPATCHED" | "PENDING_APPROVAL" | "BLOCKED" }',
    `Context: Request "${ctx.requestTitle}" for ${ctx.recipientName} (${ctx.recipientCategory}, Priority Rank P${ctx.priorityRank}).`,
    `Computed Risk Score: ${ctx.riskScore}/100. Scarcity Alert: ${ctx.scarcityTriggered}. HITL Required: ${ctx.requiresHitl}.`,
    `Avoided Hazards: ${ctx.avoidedHazards.join(", ") || "None"}. Stale/Uncertain Feeds: ${ctx.staleOrUncertainCount}.`,
    `Specialist Verdicts: ${JSON.stringify(ctx.specialistReports)}`,
    "Return ONLY valid JSON.",
  ].join("\n");

  return analyzeWithGemini(
    prompt,
    SupervisorConsensusOutputSchema,
    () => fallbackResult,
  );
}

export const WeatherBriefOutputSchema = z.object({
  tacticalSummary: z.string().min(5).max(400),
});

/**
 * Generates an environmental risk summary via Gemini API with deterministic fallback.
 */
export async function summarizeHazardWithGemini(
  hazardSummary: string,
  fallbackText: string,
): Promise<{ summary: string; usedGemini: boolean }> {
  const prompt = [
    "You are the Weather & Hazard Agent for disaster logistics.",
    'Return valid JSON: { "tacticalSummary": string } summarizing operational impact in 1-2 sentences.',
    `Hazard input: ${hazardSummary}`,
  ].join("\n");

  const result = await analyzeWithGemini(
    prompt,
    WeatherBriefOutputSchema,
    () => ({ tacticalSummary: fallbackText }),
  );
  return { summary: result.data.tacticalSummary, usedGemini: result.usedGemini };
}
