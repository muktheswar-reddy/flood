import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CommandCenter } from "@/components/CommandCenter";
import { computeSwarmKpis, resetSwarmState } from "@/agents/orchestrator";
import { verifyAuditChain } from "@/lib/cryptoHash";
import {
  getSavedGoogleMapsKey,
  getSavedGoogleMapsMapId,
  saveGoogleMapsConfig,
} from "@/lib/googleMapsLoader";
import { REDACTED_TOKEN, redactSwarmStateForRole } from "@/lib/security";
import { POST as postSimulate } from "@/app/api/swarm/simulate/route";
import { POST as postApproval } from "@/app/api/swarm/approvals/route";
import { POST as postState } from "@/app/api/swarm/state/route";
import type { SwarmState } from "@/schemas/logistics";

describe("Serverless State Continuity & Google Maps Key UI Integration", () => {
  it("preserves simulated HITL approvals across cold serverless instances and rehydrates Admin PII on role switch", async () => {
    const t0 = Date.parse("2026-12-10T12:30:00.000Z");
    resetSwarmState(t0);

    // 1. Trigger scarce medical dispatch on Instance A
    const simRes = await postSimulate(
      new Request("http://localhost/api/swarm/simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": "Operator",
        },
        body: JSON.stringify({ action: "TRIGGER_SCARCE_MEDICAL" }),
      }),
    );
    expect(simRes.status).toBe(200);
    const simJson = (await simRes.json()) as { ok: boolean; state: SwarmState };
    expect(simJson.ok).toBe(true);
    const createdApproval = simJson.state.approvals[0];
    expect(createdApproval?.status).toBe("PENDING_APPROVAL");

    // 2. Simulate cold serverless Instance B by resetting server memory before approval
    resetSwarmState(t0);
    const approveRes = await postApproval(
      new Request("http://localhost/api/swarm/approvals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": "Operator",
        },
        body: JSON.stringify({
          approvalId: createdApproval?.id,
          decision: "APPROVE",
          safetyChecksConfirmed: true,
          clientState: simJson.state,
        }),
      }),
    );
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as {
      ok: boolean;
      state: SwarmState;
    };
    expect(approveJson.ok).toBe(true);
    expect(
      approveJson.state.approvals.find((a) => a.id === createdApproval?.id)?.status,
    ).toBe("APPROVED");

    // 3. Simulate cold Instance C role switch from Operator -> Admin
    resetSwarmState(t0);
    const roleSwitchRes = await postState(
      new Request("http://localhost/api/swarm/state", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": "Admin",
        },
        body: JSON.stringify({
          role: "Admin",
          clientState: approveJson.state,
        }),
      }),
    );
    expect(roleSwitchRes.status).toBe(200);
    const roleJson = (await roleSwitchRes.json()) as {
      ok: boolean;
      state: SwarmState;
    };
    expect(roleJson.ok).toBe(true);
    expect(roleJson.state.suppliers[0]?.contactPhone).not.toBe(REDACTED_TOKEN);
    expect(
      roleJson.state.approvals.find((a) => a.id === createdApproval?.id)?.status,
    ).toBe("APPROVED");
  });

  it("allows entering, persisting, and removing a Google Maps API key in the white-background Command Center", () => {
    saveGoogleMapsConfig("", "");
    const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
    const state = redactSwarmStateForRole(
      resetSwarmState(nowMs),
      "Operator",
    );
    const kpis = computeSwarmKpis(state);
    const chain = verifyAuditChain(state.auditLog);

    render(
      <CommandCenter
        initialState={state}
        initialKpis={kpis}
        initialChainValid={chain.valid}
        initialChainReason={chain.reason}
        initialServices={{ gemini: false, maps: false, firebase: false }}
      />,
    );

    const addButtons = screen.getAllByRole("button", {
      name: /Add (Maps API|Google Maps) Key/i,
    });
    expect(addButtons.length).toBeGreaterThanOrEqual(1);
    const firstBtn = addButtons[0];
    if (firstBtn) {
      fireEvent.click(firstBtn);
    }

    const keyInput = screen.getByLabelText(/Google Maps JavaScript API Key/i);
    fireEvent.change(keyInput, { target: { value: "test-maps-key-fixture-12345" } });
    const mapIdInput = screen.getByLabelText(/Custom Map ID/i);
    fireEvent.change(mapIdInput, { target: { value: "CUSTOM_LIGHT_ID" } });

    fireEvent.click(screen.getByRole("button", { name: /Save & Activate Map/i }));

    expect(getSavedGoogleMapsKey()).toBe("test-maps-key-fixture-12345");
    expect(getSavedGoogleMapsMapId()).toBe("CUSTOM_LIGHT_ID");
    expect(
      screen.getByRole("button", { name: /Maps Key Connected/i }),
    ).toBeInTheDocument();

    // Clean up localStorage state
    saveGoogleMapsConfig("", "");
  });
});
