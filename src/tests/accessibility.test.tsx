import React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { CommandCenter } from "@/components/CommandCenter";
import { parseLatLngSearch } from "@/components/DispatchHazardMap";
import { createInitialSwarmState } from "@/agents/seedData";
import { computeSwarmKpis } from "@/agents/orchestrator";
import { redactSwarmStateForRole } from "@/lib/security";
import { verifyAuditChain } from "@/lib/cryptoHash";

function renderCommandCenter() {
  const nowMs = Date.parse("2026-12-10T12:30:00.000Z");
  const state = redactSwarmStateForRole(
    createInitialSwarmState(nowMs),
    "Operator",
  );
  const kpis = computeSwarmKpis(state);
  const chain = verifyAuditChain(state.auditLog);

  return render(
    <CommandCenter
      initialState={state}
      initialKpis={kpis}
      initialChainValid={chain.valid}
      initialChainReason={chain.reason}
      initialServices={{ gemini: false, maps: false, firebase: false }}
    />,
  );
}

describe("WCAG 2.1 AA Accessibility & Landmark Semantics", () => {
  it("passes axe-core with zero violations across Command Center, Pending Approvals, Audit Log, and Modal Dialog", async () => {
    const { container } = renderCommandCenter();

    // Check semantic landmarks & ARIA structures
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByRole("navigation")).toBeInTheDocument();
    expect(screen.getByRole("main")).toBeInTheDocument();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(screen.getByText("Skip to main content")).toHaveAttribute(
      "href",
      "#main-content",
    );
    expect(screen.getByRole("tablist")).toBeInTheDocument();
    expect(
      container.querySelector('[aria-live="polite"]'),
    ).toBeInTheDocument();

    // View 1: Command Center axe audit
    const view1Axe = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(view1Axe.violations).toEqual([]);

    // Open & test Relief Request Modal + Escape key dismissal
    fireEvent.click(
      screen.getByRole("button", { name: /Submit New Relief Request/i }),
    );
    expect(
      screen.getByRole("heading", { name: /Submit Emergency Relief Request/i }),
    ).toBeInTheDocument();

    const modalAxe = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(modalAxe.violations).toEqual([]);

    const dialogEl = container.querySelector("dialog");
    expect(dialogEl).toBeInTheDocument();
    if (dialogEl) {
      fireEvent.keyDown(dialogEl, { key: "Escape" });
    }
    expect(
      screen.queryByRole("heading", {
        name: /Submit Emergency Relief Request/i,
      }),
    ).not.toBeInTheDocument();

    // View 2: Pending Approvals axe audit
    fireEvent.click(screen.getByRole("tab", { name: /Pending Approvals/i }));
    expect(
      screen.getByRole("heading", { name: /Pending Review Queue/i }),
    ).toBeInTheDocument();

    const view2Axe = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(view2Axe.violations).toEqual([]);

    // View 3: Audit Log & Security axe audit
    fireEvent.click(screen.getByRole("tab", { name: /Audit Log & Security/i }));
    expect(
      screen.getByRole("heading", { name: /Security & RBAC Controls/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();

    const view3Axe = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(view3Axe.violations).toEqual([]);
  });

  it("parses coordinate search queries and supports floating HUD drone feed close/reopen", () => {
    expect(parseLatLngSearch("29.7604, -95.3698")).toEqual({
      lat: 29.7604,
      lng: -95.3698,
    });
    expect(parseLatLngSearch("95.0, 200.0")).toBeNull();
    expect(parseLatLngSearch("SUP-NORTH")).toBeNull();

    renderCommandCenter();
    expect(
      screen.getByRole("region", { name: /Live Drone-01 aerial recon feed/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Close Drone-01 live feed overlay/i }),
    );
    expect(
      screen.queryByRole("region", { name: /Live Drone-01 aerial recon feed/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Reopen Drone-01 live recon feed/i }),
    );
    expect(
      screen.getByRole("region", { name: /Live Drone-01 aerial recon feed/i }),
    ).toBeInTheDocument();
  });
});
