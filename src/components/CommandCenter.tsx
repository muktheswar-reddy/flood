"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Atom,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  CloudLightning,
  Database,
  Flame,
  Navigation,
  Package,
  PackagePlus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Truck,
  UserCheck,
  WifiOff,
  Zap,
} from "lucide-react";
import type {
  AgentName,
  CreateReliefRequestInput,
  SwarmKpis,
  SwarmState,
  UserRole,
} from "@/schemas/logistics";
import { DispatchHazardMap } from "./DispatchHazardMap";
import { PendingApprovalsView } from "./PendingApprovalsView";
import { AuditSecurityView } from "./AuditSecurityView";
import { ReliefRequestModal } from "./ReliefRequestModal";
import { ErrorBoundary } from "./ErrorBoundary";

type ActiveTab = "command" | "approvals" | "audit";

interface CommandCenterProps {
  initialState: SwarmState;
  initialKpis: SwarmKpis;
  initialChainValid: boolean;
  initialChainReason: string;
  initialServices: {
    gemini: boolean;
    maps: boolean;
    firebase: boolean;
  };
}

function AgentCardIcon({ agent }: { agent: AgentName }) {
  switch (agent) {
    case "WEATHER":
      return <CloudLightning className="h-3.5 w-3.5 text-sky-300" aria-hidden="true" />;
    case "SUPPLY":
      return <Package className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />;
    case "VEHICLE":
      return <Truck className="h-3.5 w-3.5 text-blue-300" aria-hidden="true" />;
    case "ROUTING":
      return <Navigation className="h-3.5 w-3.5 text-cyan-300" aria-hidden="true" />;
    case "DISPATCH":
      return <Zap className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />;
    case "SUPERVISOR":
      return <UserCheck className="h-3.5 w-3.5 text-purple-300" aria-hidden="true" />;
  }
}

/**
 * Primary 3-View Autonomous Emergency Response & Supply Chain Logistics Command Center.
 */
export function CommandCenter({
  initialState,
  initialKpis,
  initialChainValid,
  initialChainReason,
  initialServices,
}: CommandCenterProps) {
  const [swarmState, setSwarmState] = useState<SwarmState>(initialState);
  const [kpis, setKpis] = useState<SwarmKpis>(initialKpis);
  const [chainValid, setChainValid] = useState<boolean>(initialChainValid);
  const [chainReason, setChainReason] = useState<string>(initialChainReason);
  const [services, setServices] = useState(initialServices);

  const [role, setRole] = useState<UserRole>("Operator");
  const [activeTab, setActiveTab] = useState<ActiveTab>("command");
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(
    initialState.requests[0]?.id ?? null,
  );
  const [droneReconActive, setDroneReconActive] = useState(true);
  const [runtimeMapsKey, setRuntimeMapsKey] = useState("");

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | "P1" | "P2" | "P3">(
    "ALL",
  );
  const [statusBanner, setStatusBanner] = useState<{
    type: "info" | "error";
    text: string;
  } | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const roleSelectId = useId();
  const requestSearchId = useId();
  const priorityFilterId = useId();
  const requestsHeadingId = useId();
  const agentsHeadingId = useId();
  const commandTabId = useId();
  const approvalsTabId = useId();
  const auditTabId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim().toLowerCase());
    }, 150);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const syncStateFromApi = useCallback(async (targetRole: UserRole) => {
    try {
      const res = await fetch(
        `/api/swarm/state?role=${encodeURIComponent(targetRole)}`,
        {
          headers: { "x-user-role": targetRole },
          cache: "no-store",
        },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok: boolean;
        state: SwarmState;
        kpis: SwarmKpis;
        chainStatus: { valid: boolean; reason: string };
        services: { gemini: boolean; maps: boolean; firebase: boolean };
      };
      if (data.ok) {
        setSwarmState(data.state);
        setKpis(data.kpis);
        setChainValid(data.chainStatus.valid);
        setChainReason(data.chainStatus.reason);
        setServices(data.services);
      }
    } catch {
      // Gracefully keep current state when offline or inside unit test harness
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/swarm/state?role=Operator", {
      headers: { "x-user-role": "Operator" },
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            ok: boolean;
            state: SwarmState;
            kpis: SwarmKpis;
            chainStatus: { valid: boolean; reason: string };
            services: { gemini: boolean; maps: boolean; firebase: boolean };
          } | null,
        ) => {
          if (!active || !data?.ok) return;
          setSwarmState(data.state);
          setKpis(data.kpis);
          setChainValid(data.chainStatus.valid);
          setChainReason(data.chainStatus.reason);
          setServices(data.services);
        },
      )
      .catch(() => {
        // Offline / test harness fallback
      });

    return () => {
      active = false;
    };
  }, []);

  function handleRoleChange(nextRole: UserRole) {
    setRole(nextRole);
    void syncStateFromApi(nextRole);
  }

  async function runSimulation(
    action:
      | "TRIGGER_FLOOD_HAZARD"
      | "INJECT_STALE_FAULTS"
      | "TRIGGER_SCARCE_MEDICAL"
      | "RESET_DEMO",
  ) {
    setIsBusy(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/swarm/simulate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": role,
        },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message?: string;
        error?: string;
        state?: SwarmState;
        kpis?: SwarmKpis;
        chainStatus?: { valid: boolean; reason: string };
      };
      if (!res.ok || !data.ok) {
        setStatusBanner({
          type: "error",
          text: data.error || "Simulation action rejected.",
        });
        return;
      }
      if (data.state) setSwarmState(data.state);
      if (data.kpis) setKpis(data.kpis);
      if (data.chainStatus) {
        setChainValid(data.chainStatus.valid);
        setChainReason(data.chainStatus.reason);
      }
      setStatusBanner({
        type: "info",
        text: data.message || "Simulation executed across 6-agent swarm.",
      });
    } catch {
      setStatusBanner({
        type: "error",
        text: "Network error communicating with swarm coordinator.",
      });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCreateReliefRequest(payload: CreateReliefRequestInput) {
    setIsBusy(true);
    setModalError(null);
    try {
      const res = await fetch("/api/swarm/requests", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": role,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message?: string;
        error?: string;
        state?: SwarmState;
        kpis?: SwarmKpis;
        chainStatus?: { valid: boolean; reason: string };
        request?: { id: string };
      };

      if (data.state) setSwarmState(data.state);
      if (data.kpis) setKpis(data.kpis);
      if (data.chainStatus) {
        setChainValid(data.chainStatus.valid);
        setChainReason(data.chainStatus.reason);
      }

      if (!res.ok || !data.ok) {
        setModalError(
          data.message ||
            data.error ||
            "Request blocked by swarm safety guardrails.",
        );
        return;
      }

      if (data.request?.id) {
        setSelectedRequestId(data.request.id);
      }
      setModalOpen(false);
      setStatusBanner({
        type: "info",
        text: data.message || "Relief request evaluated by 6-agent swarm.",
      });
    } catch {
      setModalError("Failed to submit relief request to coordinator API.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleApprovalDecision(payload: {
    approvalId: string;
    decision: "APPROVE" | "REJECT";
    reason?: string;
    safetyChecksConfirmed: boolean;
  }) {
    setIsBusy(true);
    setStatusBanner(null);
    try {
      const res = await fetch("/api/swarm/approvals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": role,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok: boolean;
        message?: string;
        error?: string;
        state?: SwarmState;
        kpis?: SwarmKpis;
        chainStatus?: { valid: boolean; reason: string };
      };
      if (!res.ok || !data.ok) {
        setStatusBanner({
          type: "error",
          text: data.error || "Unable to record HITL decision.",
        });
        return;
      }
      if (data.state) setSwarmState(data.state);
      if (data.kpis) setKpis(data.kpis);
      if (data.chainStatus) {
        setChainValid(data.chainStatus.valid);
        setChainReason(data.chainStatus.reason);
      }
      setStatusBanner({
        type: "info",
        text: data.message || "HITL decision persisted to SHA-256 ledger.",
      });
    } catch {
      setStatusBanner({
        type: "error",
        text: "Network error resolving HITL approval.",
      });
    } finally {
      setIsBusy(false);
    }
  }

  const filteredRequests = useMemo(() => {
    return swarmState.requests.filter((req) => {
      if (priorityFilter === "P1" && req.priorityRank !== 1) return false;
      if (priorityFilter === "P2" && req.priorityRank !== 2) return false;
      if (priorityFilter === "P3" && req.priorityRank !== 3) return false;
      if (debouncedSearch) {
        const hay =
          `${req.id} ${req.title} ${req.recipientName} ${req.recipientCategory} ${req.destinationLabel}`.toLowerCase();
        if (!hay.includes(debouncedSearch)) return false;
      }
      return true;
    });
  }, [swarmState.requests, priorityFilter, debouncedSearch]);

  const activeTabButtonId =
    activeTab === "command"
      ? commandTabId
      : activeTab === "approvals"
        ? approvalsTabId
        : auditTabId;

  function handleTabKeyDown(
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) {
    const order: ActiveTab[] = ["command", "approvals", "audit"];
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % order.length;
    else if (e.key === "ArrowLeft")
      nextIdx = (idx - 1 + order.length) % order.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = order.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = order[nextIdx];
      if (targetTab) {
        setActiveTab(targetTab);
        tabRefs.current[nextIdx]?.focus();
      }
    }
  }

  const blockedAgentsCount = swarmState.agentStatuses.filter(
    (a) => a.status === "BLOCKED",
  ).length;
  const healthyAgentsCount = 6 - blockedAgentsCount;

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen flex-col bg-[#050912] text-slate-50">
        {/* Top Persistent Command Bar matching mockups */}
        <header className="border-b border-slate-800 bg-[#080e1a]">
          <a href="#main-content" className="skip-link visually-hidden">
            Skip to main content
          </a>

          <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-4 px-4 py-3">
            {/* Brand + Incident Banner */}
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/50 bg-cyan-950/90 text-cyan-300 shadow-[0_0_16px_rgba(34,211,238,0.2)]">
                <Atom className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-sm font-extrabold tracking-wider uppercase text-slate-50">
                    ARES SWARM
                  </h1>
                  <span className="text-xs font-medium text-slate-300">
                    {"//"} EMERGENCY RESPONSE &amp; SUPPLY CHAIN COMMAND CENTER
                  </span>
                </div>
                <p className="mt-1 inline-flex items-center gap-1.5 rounded border border-red-500/60 bg-red-950/80 px-2.5 py-0.5 text-[11px] font-bold text-red-100">
                  <Flame className="h-3.5 w-3.5 text-red-300" aria-hidden="true" />
                  <span>{swarmState.crisisBanner}</span>
                </p>
              </div>
            </div>

            {/* Center Tab Switcher */}
            <nav aria-label="Command center views">
              <div
                role="tablist"
                aria-label="Primary operational views"
                className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0d1526] p-1"
              >
                <button
                  ref={(el) => {
                    tabRefs.current[0] = el;
                  }}
                  id={commandTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "command"}
                  tabIndex={activeTab === "command" ? 0 : -1}
                  onClick={() => setActiveTab("command")}
                  onKeyDown={(e) => handleTabKeyDown(e, 0)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    activeTab === "command"
                      ? "border border-cyan-400/70 bg-cyan-950/70 text-cyan-200"
                      : "text-slate-200 hover:bg-slate-800/70"
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                  Command Center (Live)
                </button>
                <button
                  ref={(el) => {
                    tabRefs.current[1] = el;
                  }}
                  id={approvalsTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "approvals"}
                  tabIndex={activeTab === "approvals" ? 0 : -1}
                  onClick={() => setActiveTab("approvals")}
                  onKeyDown={(e) => handleTabKeyDown(e, 1)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    activeTab === "approvals"
                      ? "border border-cyan-400/70 bg-cyan-950/70 text-cyan-200"
                      : "text-slate-200 hover:bg-slate-800/70"
                  }`}
                >
                  <span>Pending Approvals</span>
                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-extrabold text-slate-950">
                    {kpis.pendingApprovals}
                  </span>
                </button>
                <button
                  ref={(el) => {
                    tabRefs.current[2] = el;
                  }}
                  id={auditTabId}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "audit"}
                  tabIndex={activeTab === "audit" ? 0 : -1}
                  onClick={() => setActiveTab("audit")}
                  onKeyDown={(e) => handleTabKeyDown(e, 2)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
                    activeTab === "audit"
                      ? "border border-cyan-400/70 bg-cyan-950/70 text-cyan-200"
                      : "text-slate-200 hover:bg-slate-800/70"
                  }`}
                >
                  <span>Audit Log &amp; Security</span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      chainValid ? "bg-emerald-400" : "bg-red-500"
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </nav>

            {/* Right Health Pill + RBAC Role Selector */}
            <div className="flex flex-col items-end gap-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                  <span
                    className="h-2 w-2 rounded-full bg-emerald-400"
                    aria-hidden="true"
                  />
                  {healthyAgentsCount}/6 AI AGENTS OPERATIONAL •{" "}
                  {Math.round((healthyAgentsCount / 6) * 100)}% HEALTH
                </span>
                <span className="inline-flex items-center gap-1 rounded border border-cyan-500/40 bg-cyan-950/70 px-2 py-0.5 font-semibold text-cyan-100">
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  {services.gemini ? "Gemini Live" : "Deterministic"}
                </span>
                <span className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-900 px-2 py-0.5 font-semibold text-slate-200">
                  <Database className="h-3 w-3" aria-hidden="true" />
                  {services.firebase ? "Firestore" : "In-Memory"}
                </span>
              </div>

              <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1">
                <label
                  htmlFor={roleSelectId}
                  className="text-[11px] font-bold uppercase tracking-wide text-slate-300"
                >
                  RBAC Mode:
                </label>
                <select
                  id={roleSelectId}
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value as UserRole)}
                  className="rounded border border-slate-600 bg-slate-950 px-2 py-0.5 text-xs font-bold text-cyan-300"
                >
                  <option value="Admin">ADMIN // FULL PII</option>
                  <option value="Operator">OPERATOR // MASKED VIEW</option>
                  <option value="Viewer">VIEWER // READ-ONLY</option>
                </select>
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1640px] flex-1 space-y-4 px-4 py-4"
        >
          {statusBanner && (
            <div
              role={statusBanner.type === "error" ? "alert" : "status"}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
                statusBanner.type === "error"
                  ? "border-red-500 bg-red-950/90 text-red-100"
                  : "border-cyan-400/60 bg-cyan-950/80 text-cyan-100"
              }`}
            >
              <div className="flex items-center gap-2">
                {statusBanner.type === "error" ? (
                  <AlertTriangle
                    className="h-4 w-4 shrink-0 text-red-300"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-cyan-300"
                    aria-hidden="true"
                  />
                )}
                <span>{statusBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="underline hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}

          <div role="tabpanel" aria-labelledby={activeTabButtonId}>
            {activeTab === "command" && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* LEFT COLUMN: Relief Requests & Dispatch Triage + Simulation Controls + 4-Card KPI Strip */}
                <section
                  aria-labelledby={requestsHeadingId}
                  className="flex flex-col space-y-3.5 rounded-xl border border-slate-700/80 bg-[#0b1220] p-3.5 xl:col-span-4"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <h2
                      id={requestsHeadingId}
                      className="text-xs font-extrabold uppercase tracking-wider text-slate-100"
                    >
                      Relief Requests &amp; Dispatch Triage
                    </h2>
                    <button
                      type="button"
                      onClick={() => void syncStateFromApi(role)}
                      disabled={isBusy}
                      aria-label="Refresh telemetry state"
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Refresh
                    </button>
                  </div>

                  {/* Search & Priority Sort/Filter */}
                  <div role="search" aria-label="Filter relief requests">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor={requestSearchId}
                          className="block text-[11px] font-semibold text-slate-200"
                        >
                          Search Requests
                        </label>
                        <input
                          id={requestSearchId}
                          type="search"
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                          placeholder="Hospital, shelter, item..."
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-50 placeholder:text-slate-400"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={priorityFilterId}
                          className="block text-[11px] font-semibold text-slate-200"
                        >
                          Priority
                        </label>
                        <select
                          id={priorityFilterId}
                          value={priorityFilter}
                          onChange={(e) =>
                            setPriorityFilter(
                              e.target.value as "ALL" | "P1" | "P2" | "P3",
                            )
                          }
                          className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-50"
                        >
                          <option value="ALL">All Priorities</option>
                          <option value="P1">P1 Life-Critical</option>
                          <option value="P2">P2 High / Clinic</option>
                          <option value="P3">P3 Depot</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Priority-Sorted Cards matching Image 1 */}
                  <ul className="max-h-[340px] space-y-2.5 overflow-y-auto pr-1">
                    {filteredRequests.map((req) => {
                      const isP1 = req.priorityRank === 1;
                      const isStale =
                        req.freshnessStatus && req.freshnessStatus !== "FRESH";
                      const isSelected = selectedRequestId === req.id;

                      const accentBorder =
                        req.status === "PENDING_APPROVAL" ||
                        req.status === "BLOCKED"
                          ? "border-l-4 border-l-red-500"
                          : req.status === "REROUTED"
                            ? "border-l-4 border-l-cyan-400"
                            : req.status === "DISPATCHED" ||
                                req.status === "APPROVED"
                              ? "border-l-4 border-l-emerald-400"
                              : "border-l-4 border-l-amber-400";

                      return (
                        <li
                          key={req.id}
                          className={`rounded-xl border border-slate-700/80 ${accentBorder} p-3 transition ${
                            isSelected ? "bg-slate-800/95" : "bg-slate-950/90"
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-50">
                              {req.recipientName}
                            </h3>
                            <div className="flex flex-wrap items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  isP1
                                    ? "bg-red-700 text-white"
                                    : req.priorityRank === 2
                                      ? "bg-amber-900 text-amber-100 border border-amber-500/60"
                                      : "bg-slate-800 text-slate-200"
                                }`}
                              >
                                {isP1 ? "P1 LIFE-CRITICAL" : `P${req.priorityRank}`}
                              </span>
                              <span className="rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-slate-100">
                                {req.recipientCategory.replace("_", " ")}
                              </span>
                            </div>
                          </div>

                          <p className="mt-1 text-xs font-semibold text-slate-200">
                            {req.title} —{" "}
                            {req.items
                              .map(
                                (i) =>
                                  `${i.quantity}x ${i.category.replace("_", " ")}`,
                              )
                              .join(", ")}
                          </p>

                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              <span
                                className={`font-semibold ${
                                  req.status === "PENDING_APPROVAL"
                                    ? "text-amber-300"
                                    : req.status === "REROUTED"
                                      ? "text-cyan-300"
                                      : req.status === "DISPATCHED" ||
                                          req.status === "APPROVED"
                                        ? "text-emerald-300"
                                        : "text-red-300"
                                }`}
                              >
                                {req.status}
                              </span>
                              {isStale && (
                                <span className="inline-flex items-center gap-1 rounded border border-amber-400 bg-amber-950 px-1.5 py-0.5 text-[10px] font-bold text-amber-100">
                                  <AlertOctagon
                                    className="h-2.5 w-2.5"
                                    aria-hidden="true"
                                  />
                                  {req.freshnessStatus}
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => setSelectedRequestId(req.id)}
                              className="text-[11px] font-bold text-cyan-300 underline hover:text-cyan-200"
                            >
                              Focus Route
                            </button>
                          </div>

                          {/* Mini progress / ETA bar matching Image 1 */}
                          <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-slate-300">
                            <span>
                              {req.etaMinutes
                                ? `ETA ${req.etaMinutes}m`
                                : "Awaiting assignment"}
                              {req.avoidedHazards?.length
                                ? ` • Avoided ${req.avoidedHazards.length} hazard(s)`
                                : ""}
                            </span>
                            {req.riskScore !== undefined && (
                              <span className="font-mono text-amber-200">
                                Risk {req.riskScore}/100
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {/* CRISIS SIMULATION CONTROLS matching Image 1 */}
                  <div className="space-y-2 border-t border-slate-800 pt-3">
                    <div className="flex items-center justify-between">
                      <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
                        Crisis Simulation Controls
                      </h3>
                      <button
                        type="button"
                        onClick={() => void runSimulation("RESET_DEMO")}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 underline hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        Reset
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void runSimulation("TRIGGER_FLOOD_HAZARD")}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-amber-400/60 bg-gradient-to-r from-amber-950/90 to-slate-900 px-3 py-2 text-xs font-bold text-amber-100 hover:from-amber-900 disabled:opacity-60"
                    >
                      <Zap className="h-4 w-4 text-amber-300" aria-hidden="true" />
                      Trigger Flood Hazard / Roadblock
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setModalError(null);
                        setModalOpen(true);
                      }}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-400 px-3 py-2 text-xs font-extrabold text-slate-950 hover:bg-cyan-300 disabled:opacity-60"
                    >
                      <PackagePlus className="h-4 w-4" aria-hidden="true" />
                      Submit New Relief Request
                    </button>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runSimulation("INJECT_STALE_FAULTS")
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/50 bg-slate-900 px-2.5 py-2 text-[11px] font-bold text-amber-100 hover:bg-slate-800 disabled:opacity-60"
                      >
                        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        Inject Stale Sensor Faults
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          void runSimulation("TRIGGER_SCARCE_MEDICAL")
                        }
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-purple-400/60 bg-purple-950/80 px-2.5 py-2 text-[11px] font-bold text-purple-100 hover:bg-purple-900 disabled:opacity-60"
                      >
                        <ShieldAlert
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        Trigger Scarce Medical Dispatch
                      </button>
                    </div>

                    <button
                      type="button"
                      aria-pressed={droneReconActive}
                      onClick={() => setDroneReconActive((v) => !v)}
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-[11px] font-semibold text-purple-200 hover:bg-slate-900"
                    >
                      <Radio className="h-3.5 w-3.5" aria-hidden="true" />
                      {droneReconActive
                        ? "Hide Drone Recon Feed Overlay"
                        : "Show Drone Recon Feed Overlay"}
                    </button>
                  </div>

                  {/* 4-Card KPI Strip with Mini Sparklines at bottom-left matching Image 1 */}
                  <section aria-label="Operational key metrics">
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2">
                      <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-2.5">
                        <p className="text-[10px] font-semibold text-slate-300">
                          Active Dispatches
                        </p>
                        <div className="mt-1 flex items-end justify-between">
                          <span className="text-lg font-extrabold text-slate-50">
                            {kpis.activeDispatches}
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 40 16"
                            className="h-4 w-10"
                          >
                            <polyline
                              points="2,13 10,9 18,11 28,5 38,3"
                              fill="none"
                              stroke="#22d3ee"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-2.5">
                        <p className="text-[10px] font-semibold text-slate-300">
                          Supplies Allocated
                        </p>
                        <div className="mt-1 flex items-end justify-between">
                          <span className="text-lg font-extrabold text-emerald-300">
                            {kpis.suppliesAllocated}
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 40 16"
                            className="h-4 w-10"
                          >
                            <polyline
                              points="2,14 12,11 22,7 30,8 38,2"
                              fill="none"
                              stroke="#34d399"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-2.5">
                        <p className="text-[10px] font-semibold text-slate-300">
                          Hazards Avoided
                        </p>
                        <div className="mt-1 flex items-end justify-between">
                          <span className="text-lg font-extrabold text-amber-300">
                            {kpis.hazardsAvoided}
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 40 16"
                            className="h-4 w-10"
                          >
                            <polyline
                              points="2,12 11,13 20,6 30,9 38,4"
                              fill="none"
                              stroke="#fbbf24"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-700/80 bg-slate-950 p-2.5">
                        <p className="text-[10px] font-semibold text-slate-300">
                          Pending Approvals
                        </p>
                        <div className="mt-1 flex items-end justify-between">
                          <span className="text-lg font-extrabold text-red-300">
                            {kpis.pendingApprovals}
                          </span>
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 40 16"
                            className="h-4 w-10"
                          >
                            <polyline
                              points="2,10 12,12 20,8 30,10 38,5"
                              fill="none"
                              stroke="#f87171"
                              strokeWidth="2"
                            />
                          </svg>
                        </div>
                      </div>
                    </div>
                  </section>
                </section>

                {/* CENTER COLUMN: Live Interactive Dispatch & Hazard Map */}
                <div className="xl:col-span-5">
                  <DispatchHazardMap
                    weatherFeeds={swarmState.weatherFeeds}
                    suppliers={swarmState.suppliers}
                    vehicles={swarmState.vehicles}
                    requests={swarmState.requests}
                    selectedRequestId={selectedRequestId}
                    droneReconActive={droneReconActive}
                    runtimeMapsKey={runtimeMapsKey}
                    onUpdateRuntimeMapsKey={setRuntimeMapsKey}
                    onToggleDroneRecon={() => setDroneReconActive((v) => !v)}
                    onSelectRequest={setSelectedRequestId}
                  />
                </div>

                {/* RIGHT COLUMN: AI Agents Collaboration Feed matching Image 1 */}
                <aside
                  aria-labelledby={agentsHeadingId}
                  className="flex flex-col space-y-3 rounded-xl border border-slate-700/80 bg-[#0b1220] p-3.5 xl:col-span-3"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                    <h2
                      id={agentsHeadingId}
                      className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-slate-100"
                    >
                      <Bot className="h-4 w-4 text-cyan-300" aria-hidden="true" />
                      AI Agents Collaboration Feed
                    </h2>
                    <span className="text-[10px] font-bold text-emerald-300">
                      {healthyAgentsCount}/6 OPERATIONAL
                    </span>
                  </div>

                  {/* 6-Agent Status Grid matching Image 1 */}
                  <div className="grid grid-cols-2 gap-2">
                    {swarmState.agentStatuses.map((card) => {
                      const dotColor =
                        card.status === "VERIFIED"
                          ? "bg-emerald-400"
                          : card.status === "WARNING"
                            ? "bg-amber-400"
                            : card.status === "BLOCKED"
                              ? "bg-red-500"
                              : "bg-slate-400";
                      const badgeText =
                        card.status === "VERIFIED"
                          ? "ACTIVE"
                          : card.status;
                      return (
                        <div
                          key={card.agent}
                          className="rounded-lg border border-slate-700/80 bg-slate-950/90 p-2.5"
                        >
                          <div className="flex items-center gap-1.5">
                            <AgentCardIcon agent={card.agent} />
                            <span className="text-[11px] font-extrabold tracking-wide text-slate-100">
                              {card.agent}
                            </span>
                          </div>
                          <p className="mt-1 flex items-center gap-1.5 text-[10px] font-bold text-slate-200">
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${dotColor}`}
                              aria-hidden="true"
                            />
                            {badgeText}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Chronological Reasoning Timeline */}
                  <div
                    aria-live="polite"
                    aria-atomic="false"
                    aria-label="Live AI agent reasoning stream"
                    className="max-h-[450px] flex-1 space-y-3 overflow-y-auto pr-1"
                  >
                    {swarmState.agentMessages.slice(0, 24).map((msg) => (
                      <article
                        key={msg.id}
                        className="relative border-l-2 border-slate-700 pl-3 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] text-slate-300">
                            {msg.timestamp.slice(11, 19)}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                              msg.agent === "SUPERVISOR"
                                ? "bg-purple-900 text-purple-100"
                                : msg.agent === "WEATHER"
                                  ? "bg-amber-900 text-amber-100"
                                  : msg.agent === "ROUTING"
                                    ? "bg-cyan-900 text-cyan-100"
                                    : msg.agent === "SUPPLY"
                                      ? "bg-emerald-900 text-emerald-100"
                                      : msg.agent === "VEHICLE"
                                        ? "bg-blue-900 text-blue-100"
                                        : "bg-slate-800 text-slate-100"
                            }`}
                          >
                            {msg.agent}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed text-slate-100">
                          {msg.summary}
                        </p>
                        {msg.details.length > 0 && (
                          <p className="mt-0.5 text-[11px] text-slate-300">
                            {msg.details[0]}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>

                  <p className="border-t border-slate-800 pt-2 text-[10px] font-bold uppercase tracking-wide text-cyan-300">
                    ⚡ Autonomous Swarm Active • 100% Audit Traceability • HITL Enabled
                  </p>
                </aside>
              </div>
            )}

            {activeTab === "approvals" && (
              <PendingApprovalsView
                approvals={swarmState.approvals}
                kpis={kpis}
                weatherFeeds={swarmState.weatherFeeds}
                role={role}
                isSubmitting={isBusy}
                runtimeMapsKey={runtimeMapsKey}
                onDecision={handleApprovalDecision}
              />
            )}

            {activeTab === "audit" && (
              <AuditSecurityView
                auditLog={swarmState.auditLog}
                chainValid={chainValid}
                chainReason={chainReason}
                role={role}
                suppliers={swarmState.suppliers}
                vehicles={swarmState.vehicles}
              />
            )}
          </div>
        </main>

        {/* Footer Landmark */}
        <footer className="border-t border-slate-800 bg-[#080e1a] px-4 py-2.5 text-xs text-slate-300">
          <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5">
              <ClipboardCheck
                className="h-4 w-4 text-emerald-300"
                aria-hidden="true"
              />
              ARES Swarm Command Center • WCAG 2.1 AA Compliant • SHA-256 Chained Audit Ledger
            </p>
            <p>
              Keyboard: Tab to navigate, Left/Right Arrows on tabs, Esc closes dialogs.
            </p>
          </div>
        </footer>

        <ReliefRequestModal
          open={modalOpen}
          isSubmitting={isBusy}
          serverError={modalError}
          onClose={() => {
            setModalOpen(false);
            setModalError(null);
          }}
          onSubmit={handleCreateReliefRequest}
        />
      </div>
    </ErrorBoundary>
  );
}
