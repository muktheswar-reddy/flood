import { describe, expect, it } from "vitest";
import {
  computeSwarmKpis,
  processReliefRequestInSwarm,
  resetSwarmState,
  resolveApprovalDecisionInSwarm,
  triggerFloodHazardSimulation,
  triggerScarceMedicalSimulation,
} from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import type { CreateReliefRequestInput } from "@/schemas/logistics";

describe("End-to-End 6-Agent Swarm Integration Flow", () => {
  it("runs request ingestion -> flood hazard dynamic reroute -> scarce medical HITL -> approval -> SHA-256 ledger verification", async () => {
    const t0 = Date.parse("2026-12-10T12:30:00.000Z");
    const initial = resetSwarmState(t0);

    // 1. Ingest valid non-scarce Priority 1 shelter request
    const shelterReq: CreateReliefRequestInput = {
      idempotencyKey: "e2e-shelter-water-01",
      title: "Potable Water for East Shelter",
      recipientName: "Pasadena Vulnerable Shelter",
      recipientCategory: "VULNERABLE_SHELTER",
      urgency: "HIGH",
      items: [{ category: "water", quantity: 30 }],
      destination: { lat: 29.68, lng: -95.18 },
      destinationLabel: "Pasadena Sector",
      disasterContext: "supply_disruption",
      confidenceScore: 0.96,
    };

    const step1 = await processReliefRequestInSwarm(
      shelterReq,
      "Operator-E2E",
      "Operator",
      initial,
      t0 + 1000,
    );
    expect(step1.accepted).toBe(true);
    expect(step1.code).toBe("DISPATCHED");
    expect(step1.state.agentMessages.length).toBeGreaterThan(
      initial.agentMessages.length,
    );

    // 2. Trigger flood hazard intersecting REQ-002 East Corridor -> dynamic mid-transit reroute
    const step2 = await triggerFloodHazardSimulation(
      "Operator-E2E",
      "Operator",
      step1.state,
      t0 + 2000,
    );
    const req002 = step2.state.requests.find((r) => r.id === "REQ-002");
    expect(req002?.status).toBe("REROUTED");
    expect(step2.state.hazardsAvoidedCount).toBeGreaterThan(
      step1.state.hazardsAvoidedCount,
    );

    // 3. Trigger scarce medical dispatch -> gated into PENDING_APPROVAL
    const step3 = await triggerScarceMedicalSimulation(
      "Operator-E2E",
      "Operator",
      step2.state,
      t0 + 3000,
    );
    expect(step3.code).toBe("PENDING_APPROVAL");
    const pendingItem = step3.state.approvals.find(
      (a) => a.requestId === step3.request.id,
    );
    expect(pendingItem?.status).toBe("PENDING_APPROVAL");

    // 4. Approve HITL decision with verified safety checks -> transitions to DISPATCHED
    const step4 = await resolveApprovalDecisionInSwarm(
      {
        approvalId: pendingItem?.id ?? "",
        decision: "APPROVE",
        safetyChecksConfirmed: true,
      },
      "Admin-E2E",
      "Admin",
      step3.state,
      t0 + 4000,
    );
    expect(step4.ok).toBe(true);
    expect(
      step4.state.requests.find((r) => r.id === step3.request.id)?.status,
    ).toBe("DISPATCHED");

    // 5. Verify KPI counts & full SHA-256 chain integrity across all events
    const kpis = computeSwarmKpis(step4.state);
    expect(kpis.activeDispatches).toBeGreaterThanOrEqual(4);
    expect(kpis.pendingApprovals).toBe(1); // APR-001 still pending, new one approved

    const chainCheck = verifyAuditChain(step4.state.auditLog);
    expect(chainCheck.valid).toBe(true);
    expect(chainCheck.checkedCount).toBe(step4.state.auditLog.length);
  });
});
