import { describe, expect, it } from "vitest";
import { createInitialSwarmState } from "@/agents/seedData";
import {
  processReliefRequestInSwarm,
  resolveApprovalDecisionInSwarm,
  triggerScarceMedicalSimulation,
} from "@/agents/orchestrator";
import {
  computeSafeDetourRoute,
  doesSegmentIntersectPolygon,
  isPointInPolygon,
} from "@/lib/geo";
import type { CreateReliefRequestInput } from "@/schemas/logistics";

describe("Safety Guardrails, Idempotency, Geo Detours & HITL Gating", () => {
  it("blocks duplicate idempotency keys in O(1) without double allocation", async () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const state = createInitialSwarmState(nowMs);

    const dupInput: CreateReliefRequestInput = {
      idempotencyKey: "seed-hosp-memorial-001", // already exists in seedData
      title: "Duplicate Hospital Request",
      recipientName: "Memorial Trauma Center",
      recipientCategory: "HOSPITAL",
      urgency: "CRITICAL",
      items: [{ category: "water", quantity: 10 }],
      destination: { lat: 29.71, lng: -95.4 },
      destinationLabel: "Memorial",
      disasterContext: "flood",
      confidenceScore: 0.95,
    };

    const result = await processReliefRequestInSwarm(
      dupInput,
      "Operator-1",
      "Operator",
      state,
      nowMs + 1000,
    );

    expect(result.accepted).toBe(false);
    expect(result.code).toBe("DUPLICATE_BLOCKED");
    expect(result.state.auditLog.at(-1)?.actionType).toBe(
      "DUPLICATE_ORDER_BLOCKED",
    );
    expect(result.state.auditLog.at(-1)?.outcome).toBe("BLOCKED");
  });

  it("rejects impossible orders exceeding warehouse stock or fleet vehicle capacity", async () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const state = createInitialSwarmState(nowMs);

    const overStockInput: CreateReliefRequestInput = {
      idempotencyKey: "impossible-stock-999",
      title: "Massive Stock Overflow Order",
      recipientName: "Regional Depot",
      recipientCategory: "REGIONAL_DEPOT",
      urgency: "MODERATE",
      items: [{ category: "medicines", quantity: 5000 }],
      destination: { lat: 29.55, lng: -95.25 },
      destinationLabel: "South Sector",
      disasterContext: "supply_disruption",
      confidenceScore: 0.94,
    };

    const stockRes = await processReliefRequestInSwarm(
      overStockInput,
      "Operator-1",
      "Operator",
      state,
      nowMs + 1000,
    );
    expect(stockRes.accepted).toBe(false);
    expect(stockRes.code).toBe("IMPOSSIBLE_ORDER_REJECTED");

    const overCapacityInput: CreateReliefRequestInput = {
      idempotencyKey: "impossible-weight-888",
      title: "Massive Capacity Overflow Order",
      recipientName: "Aldine Shelter",
      recipientCategory: "VULNERABLE_SHELTER",
      urgency: "HIGH",
      items: [{ category: "water", quantity: 400 }], // 400 * 20kg = 8000 kg > max 5000 kg
      destination: { lat: 29.85, lng: -95.32 },
      destinationLabel: "Aldine",
      disasterContext: "flood",
      confidenceScore: 0.94,
    };

    const capRes = await processReliefRequestInSwarm(
      overCapacityInput,
      "Operator-1",
      "Operator",
      stockRes.state,
      nowMs + 2000,
    );
    expect(capRes.accepted).toBe(false);
    expect(capRes.code).toBe("IMPOSSIBLE_ORDER_REJECTED");
  });

  it("detects hazard polygon intersections and generates safe non-intersecting detour polylines", () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const state = createInitialSwarmState(nowMs);
    const floodFeed = state.weatherFeeds[0];
    expect(floodFeed).toBeDefined();
    if (!floodFeed) return;

    expect(
      isPointInPolygon({ lat: 29.74, lng: -95.31 }, floodFeed.polygon),
    ).toBe(true);
    expect(
      isPointInPolygon({ lat: 29.92, lng: -95.42 }, floodFeed.polygon),
    ).toBe(false);

    const origin = { lat: 29.74, lng: -95.46 };
    const destination = { lat: 29.74, lng: -95.16 };
    expect(
      doesSegmentIntersectPolygon(origin, destination, floodFeed.polygon),
    ).toBe(true);

    const route = computeSafeDetourRoute(
      origin,
      destination,
      state.weatherFeeds,
      floodFeed.roadClosures,
    );
    expect(route.intersectsHazard).toBe(true);
    expect(route.detourRoute.length).toBeGreaterThan(2);
    expect(route.avoidedHazardTitles).toContain(floodFeed.title);

    // Confirm every detour segment is clear of the flood polygon
    for (let i = 0; i < route.detourRoute.length - 1; i++) {
      const p1 = route.detourRoute[i];
      const p2 = route.detourRoute[i + 1];
      if (p1 && p2) {
        expect(
          doesSegmentIntersectPolygon(p1, p2, floodFeed.polygon),
        ).toBe(false);
      }
    }
  });

  it("gates scarce medical dispatches into PENDING_APPROVAL and releases stock if rejected", async () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const initial = createInitialSwarmState(nowMs);
    const westBefore = initial.suppliers.find((s) => s.id === "SUP-WEST");
    const availBefore = westBefore?.inventory.medicines.available ?? 0;

    const scarceOutcome = await triggerScarceMedicalSimulation(
      "Operator-1",
      "Operator",
      initial,
      nowMs + 1000,
    );
    expect(scarceOutcome.accepted).toBe(true);
    expect(scarceOutcome.code).toBe("PENDING_APPROVAL");

    const newApproval = scarceOutcome.state.approvals[0];
    expect(newApproval?.status).toBe("PENDING_APPROVAL");
    expect(newApproval?.scarcityAlert).toBe(true);

    // Rejecting must restore reserved stock back to available inventory
    const rejectResult = await resolveApprovalDecisionInSwarm(
      {
        approvalId: newApproval?.id ?? "",
        decision: "REJECT",
        reason: "Hold scarce trauma insulin for Level-1 mass casualty intake",
        safetyChecksConfirmed: false,
      },
      "Commander-1",
      "Admin",
      scarceOutcome.state,
      nowMs + 2000,
    );

    expect(rejectResult.ok).toBe(true);
    const westAfter = rejectResult.state.suppliers.find(
      (s) => s.id === "SUP-WEST",
    );
    expect(westAfter?.inventory.medicines.available).toBe(availBefore);
    expect(
      rejectResult.state.requests.find(
        (r) => r.id === scarceOutcome.request.id,
      )?.status,
    ).toBe("REJECTED");
  });
});
