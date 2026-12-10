import { describe, expect, it } from "vitest";
import { createInitialSwarmState } from "@/agents/seedData";
import { resetSwarmState } from "@/agents/orchestrator";
import {
  REDACTED_TOKEN,
  redactSwarmStateForRole,
} from "@/lib/security";
import {
  createChainedAuditEntry,
  verifyAuditChain,
} from "@/lib/cryptoHash";
import { POST as postRequest } from "@/app/api/swarm/requests/route";
import { POST as postSimulate } from "@/app/api/swarm/simulate/route";
import { GET as getState } from "@/app/api/swarm/state/route";

describe("Security, Zod API Validation, RBAC PII Masking & SHA-256 Chain", () => {
  it("redacts supplier phone, warehouse manager, exact coordinates, and driver PII for Operator & Viewer but preserves for Admin", () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const raw = createInitialSwarmState(nowMs);

    const adminView = redactSwarmStateForRole(raw, "Admin");
    expect(adminView.suppliers[0]?.contactPhone).not.toBe(REDACTED_TOKEN);
    expect(adminView.suppliers[0]?.managerName).not.toBe(REDACTED_TOKEN);
    expect(adminView.suppliers[0]?.coordinatesPrecision).toBe("EXACT");
    expect(adminView.vehicles[0]?.driverName).not.toBe(REDACTED_TOKEN);
    expect(adminView.vehicles[0]?.driverPhone).not.toBe(REDACTED_TOKEN);

    for (const role of ["Operator", "Viewer"] as const) {
      const redacted = redactSwarmStateForRole(raw, role);
      expect(redacted.suppliers[0]?.contactPhone).toBe(REDACTED_TOKEN);
      expect(redacted.suppliers[0]?.managerName).toBe(REDACTED_TOKEN);
      expect(redacted.suppliers[0]?.exactCoordinatesDisplay).toContain(
        REDACTED_TOKEN,
      );
      expect(redacted.suppliers[0]?.coordinatesPrecision).toBe("MASKED");
      expect(redacted.vehicles[0]?.driverName).toBe(REDACTED_TOKEN);
      expect(redacted.vehicles[0]?.driverPhone).toBe(REDACTED_TOKEN);
    }
  });

  it("verifies SHA-256 hash chaining and detects tampered entries", () => {
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const state = createInitialSwarmState(nowMs);

    const validCheck = verifyAuditChain(state.auditLog);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.checkedCount).toBe(state.auditLog.length);

    const appended = createChainedAuditEntry(
      state.auditLog,
      {
        timestamp: new Date(nowMs + 5000).toISOString(),
        actor: "Auditor-1",
        actorRole: "Admin",
        actionType: "LEDGER_CHECK",
        rationale: "Periodic integrity audit",
        freshnessStatus: "FRESH",
        outcome: "SUCCESS",
      },
      "AUD-NEW",
    );
    const chainWithAppend = [...state.auditLog, appended];
    expect(verifyAuditChain(chainWithAppend).valid).toBe(true);

    // Tamper with middle entry rationale
    const tampered = chainWithAppend.map((entry, idx) =>
      idx === 1 ? { ...entry, rationale: "TAMPERED RATIONALE" } : entry,
    );
    const tamperCheck = verifyAuditChain(tampered);
    expect(tamperCheck.valid).toBe(false);
    expect(tamperCheck.brokenIndex).toBe(1);
  });

  it("rejects malformed Zod payloads (400) and blocks Viewer mutations (403) at API routes", async () => {
    resetSwarmState(Date.parse("2026-12-10T12:30:00.000Z"));

    // 1. Malformed body -> 400
    const badReq = new Request("http://localhost/api/swarm/requests", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "Operator",
      },
      body: JSON.stringify({ title: "x", items: [] }),
    });
    const badRes = await postRequest(badReq);
    expect(badRes.status).toBe(400);

    // 2. Viewer attempting mutation -> 403
    const viewerSimReq = new Request("http://localhost/api/swarm/simulate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-role": "Viewer",
      },
      body: JSON.stringify({ action: "TRIGGER_FLOOD_HAZARD" }),
    });
    const viewerRes = await postSimulate(viewerSimReq);
    expect(viewerRes.status).toBe(403);

    // 3. State endpoint honors role redaction
    const opStateRes = await getState(
      new Request("http://localhost/api/swarm/state?role=Operator"),
    );
    expect(opStateRes.status).toBe(200);
    const opJson = (await opStateRes.json()) as {
      state: { suppliers: Array<{ contactPhone: string }> };
    };
    expect(opJson.state.suppliers[0]?.contactPhone).toBe(REDACTED_TOKEN);
  });
});
