import { describe, expect, it } from "vitest";
import {
  evaluateFreshness,
  sortReliefRequestsByPriority,
} from "@/lib/freshness";
import { createInitialSwarmState } from "@/agents/seedData";
import { runWeatherHazardAgent } from "@/agents/weatherHazardAgent";
import { injectStaleSensorFaultsSimulation } from "@/agents/orchestrator";
import { getPriorityRankForRecipient, type ReliefRequest } from "@/schemas/logistics";

describe("Life-Critical Priority Sorting & Data Freshness Guardrails", () => {
  it("ranks Hospitals, Rescue Teams, and Vulnerable Shelters strictly as Priority 1 ahead of Clinics and Depots", () => {
    const baseMs = Date.parse("2026-12-10T12:00:00.000Z");
    const makeReq = (
      id: string,
      recipientCategory: ReliefRequest["recipientCategory"],
      urgency: ReliefRequest["urgency"],
      offsetMin: number,
    ): ReliefRequest => ({
      id,
      idempotencyKey: `key-${id}`,
      title: `Req ${id}`,
      recipientName: `Org ${id}`,
      recipientCategory,
      urgency,
      priorityRank: getPriorityRankForRecipient(recipientCategory),
      items: [
        { category: "water", quantity: 10, unitWeightKg: 20, unitVolumeM3: 0.03 },
      ],
      destination: { lat: 29.7, lng: -95.3 },
      destinationLabel: "Sector",
      disasterContext: "flood",
      requestedAt: new Date(baseMs + offsetMin * 60_000).toISOString(),
      confidenceScore: 0.95,
      status: "NEW",
    });

    const unsorted = [
      makeReq("DEPOT", "REGIONAL_DEPOT", "CRITICAL", 1),
      makeReq("CLINIC", "GENERAL_CLINIC", "CRITICAL", 2),
      makeReq("SHELTER", "VULNERABLE_SHELTER", "HIGH", 3),
      makeReq("RESCUE", "RESCUE_TEAM", "CRITICAL", 4),
      makeReq("HOSP", "HOSPITAL", "CRITICAL", 2),
    ];

    const sorted = sortReliefRequestsByPriority(unsorted);
    expect(sorted.map((r) => r.id)).toEqual([
      "HOSP",
      "RESCUE",
      "SHELTER",
      "CLINIC",
      "DEPOT",
    ]);
    expect(sorted.slice(0, 3).every((r) => r.priorityRank === 1)).toBe(true);
    expect(sorted[3]?.priorityRank).toBe(2);
    expect(sorted[4]?.priorityRank).toBe(3);
  });

  it("flags STALE (>15m), UNCERTAIN (<0.75), and STALE_AND_UNCERTAIN feeds accurately", () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");

    const fresh = evaluateFreshness(
      new Date(nowMs - 5 * 60_000).toISOString(),
      0.91,
      nowMs,
    );
    expect(fresh.status).toBe("FRESH");
    expect(fresh.isStale).toBe(false);
    expect(fresh.isUncertain).toBe(false);

    const stale = evaluateFreshness(
      new Date(nowMs - 20 * 60_000).toISOString(),
      0.88,
      nowMs,
    );
    expect(stale.status).toBe("STALE");
    expect(stale.isStale).toBe(true);

    const uncertain = evaluateFreshness(
      new Date(nowMs - 3 * 60_000).toISOString(),
      0.62,
      nowMs,
    );
    expect(uncertain.status).toBe("UNCERTAIN");
    expect(uncertain.isUncertain).toBe(true);

    const both = evaluateFreshness(
      new Date(nowMs - 25 * 60_000).toISOString(),
      0.45,
      nowMs,
    );
    expect(both.status).toBe("STALE_AND_UNCERTAIN");
    expect(both.isStale).toBe(true);
    expect(both.isUncertain).toBe(true);
  });

  it("blocks autonomous high-risk routing when stale/uncertain sensor faults are injected", async () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const initial = createInitialSwarmState(nowMs);
    const faulted = await injectStaleSensorFaultsSimulation(
      "QA-Operator",
      "Operator",
      initial,
      nowMs,
    );

    const weatherReport = await runWeatherHazardAgent({
      origin: { lat: 29.78, lng: -95.62 },
      destination: { lat: 29.705, lng: -95.398 },
      disasterContext: "flood",
      weatherFeeds: faulted.state.weatherFeeds,
      nowMs,
    });

    expect(weatherReport.freshnessStatus).toBe("STALE_AND_UNCERTAIN");
    expect(weatherReport.blocksAutonomousRouting).toBe(true);
    expect(faulted.state.auditLog.at(-1)?.freshnessStatus).toBe(
      "STALE_AND_UNCERTAIN",
    );
  });
});
