"use client";

import React, { useCallback, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  Atom,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  CloudLightning,
  Flame,
  KeyRound,
  Navigation,
  Package,
  PackagePlus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Truck,
  UserCheck,
  WifiOff,
  Zap,
} from "lucide-react";
import type {
  AgentName,
  AgentStatus,
  ReliefRequest,
  SwarmKpis,
  SwarmState,
  UserRole,
} from "@/schemas/logistics";
import { resolveGoogleMapsApiKey } from "@/lib/googleMapsLoader";
import { useSwarmDashboard, type PriorityFilter } from "@/hooks/useSwarmDashboard";
import { DispatchHazardMap } from "./DispatchHazardMap";
import { PendingApprovalsView } from "./PendingApprovalsView";
import { AuditSecurityView } from "./AuditSecurityView";
import { ReliefRequestModal } from "./ReliefRequestModal";
import { GoogleMapsKeyModal } from "./GoogleMapsKeyModal";
import { KpiOverviewStrip } from "./KpiOverviewStrip";
import { ErrorBoundary } from "./ErrorBoundary";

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

const AGENT_LABELS: Record<AgentName, string> = {
  WEATHER: "Weather",
  SUPPLY: "Supply",
  VEHICLE: "Vehicle",
  ROUTING: "Routing",
  DISPATCH: "Dispatch",
  SUPERVISOR: "Supervisor",
};

function AgentCardIcon({ agent }: { agent: AgentName }): React.ReactElement {
  const iconMap: Record<AgentName, React.ReactElement> = {
    WEATHER: <CloudLightning className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />,
    SUPPLY: <Package className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />,
    VEHICLE: <Truck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />,
    ROUTING: <Navigation className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />,
    DISPATCH: <Zap className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />,
    SUPERVISOR: <UserCheck className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />,
  };
  return iconMap[agent];
}

function getAgentStatusStyle(status: AgentStatus): {
  dot: string;
  text: string;
  label: string;
} {
  const styleMap: Record<AgentStatus, { dot: string; text: string; label: string }> = {
    VERIFIED: { dot: "bg-emerald-500", text: "text-emerald-700", label: "Active" },
    WARNING: { dot: "bg-amber-500", text: "text-amber-800", label: "Alert" },
    BLOCKED: { dot: "bg-rose-500", text: "text-rose-700", label: "Halted" },
    ANALYZING: { dot: "bg-sky-500", text: "text-sky-700", label: "Analyzing" },
    IDLE: { dot: "bg-slate-400", text: "text-slate-600", label: "Idle" },
  };
  return styleMap[status];
}

function getAgentBadgeStyle(agent: AgentName): string {
  const styleMap: Record<AgentName, string> = {
    SUPERVISOR: "bg-violet-50 text-violet-800 border-violet-200",
    WEATHER: "bg-amber-50 text-amber-800 border-amber-200",
    ROUTING: "bg-sky-50 text-sky-800 border-sky-200",
    SUPPLY: "bg-emerald-50 text-emerald-800 border-emerald-200",
    VEHICLE: "bg-blue-50 text-blue-800 border-blue-200",
    DISPATCH: "bg-slate-100 text-slate-800 border-slate-200",
  };
  return styleMap[agent];
}

function getRequestStatusMeta(status: ReliefRequest["status"]): {
  label: string;
  stripe: string;
  pill: string;
} {
  switch (status) {
    case "PENDING_APPROVAL":
      return {
        label: "Needs Approval",
        stripe: "border-l-amber-500",
        pill: "bg-amber-50 text-amber-800 border-amber-200",
      };
    case "BLOCKED":
    case "REJECTED":
      return {
        label: status === "BLOCKED" ? "Blocked" : "Rejected",
        stripe: "border-l-rose-500",
        pill: "bg-rose-50 text-rose-800 border-rose-200",
      };
    case "REROUTED":
      return {
        label: "Rerouted Safely",
        stripe: "border-l-sky-500",
        pill: "bg-sky-50 text-sky-800 border-sky-200",
      };
    case "DISPATCHED":
    case "APPROVED":
      return {
        label: status === "DISPATCHED" ? "Dispatched" : "Approved",
        stripe: "border-l-emerald-500",
        pill: "bg-emerald-50 text-emerald-800 border-emerald-200",
      };
    default:
      return {
        label: "Evaluating",
        stripe: "border-l-slate-400",
        pill: "bg-slate-100 text-slate-700 border-slate-200",
      };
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
}: CommandCenterProps): React.ReactElement {
  const {
    swarmState,
    kpis,
    chainValid,
    chainReason,
    services,
    role,
    activeTab,
    selectedRequestId,
    droneReconActive,
    runtimeMapsKey,
    runtimeMapId,
    mapsConfigOpen,
    searchInput,
    priorityFilter,
    statusBanner,
    isBusy,
    modalOpen,
    modalError,
    roleSelectId,
    requestSearchId,
    requestsHeadingId,
    agentsHeadingId,
    commandTabId,
    approvalsTabId,
    auditTabId,
    filteredRequests,
    activeTabButtonId,
    healthyAgentsCount,
    setActiveTab,
    setSelectedRequestId,
    toggleDroneRecon,
    updateRuntimeMapsConfig,
    setMapsConfigOpen,
    setSearchInput,
    setPriorityFilter,
    setRole,
    syncStateFromApi,
    runSimulation,
    handleCreateReliefRequest,
    handleApprovalDecision,
    setStatusBanner,
    setModalOpen,
    setModalError,
  } = useSwarmDashboard({
    initialState,
    initialKpis,
    initialChainValid,
    initialChainReason,
    initialServices,
  });

  const [agentFilter, setAgentFilter] = useState<AgentName | "ALL">("ALL");
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null]);

  const handleTabKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, idx: number): void => {
      const order = ["command", "approvals", "audit"] as const;
      let nextIdx: number | null = null;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % order.length;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + order.length) % order.length;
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
    },
    [setActiveTab],
  );

  const hasActiveMapsKey = Boolean(resolveGoogleMapsApiKey(runtimeMapsKey));
  const crisisSummary = swarmState.crisisBanner
    .replace(/^ACTIVE CRISIS:\s*/i, "")
    .replace(/\s*—\s*AUTONOMOUS SWARM COORDINATOR$/i, "");

  const visibleMessages =
    agentFilter === "ALL"
      ? swarmState.agentMessages
      : swarmState.agentMessages.filter((m) => m.agent === agentFilter);

  return (
    <ErrorBoundary>
      <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        {/* Clean Single-Row White Command Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md">
          <a href="#main-content" className="skip-link visually-hidden">
            Skip to main content
          </a>

          <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-3 px-5 py-2.5">
            {/* Left: Brand & Active Crisis */}
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600 text-white shadow-xs">
                <Atom className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-bold tracking-tight text-slate-900">
                    ARES Swarm
                  </h1>
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                    <Flame className="h-3 w-3 text-rose-600" aria-hidden="true" />
                    <span className="hidden sm:inline">{crisisSummary}</span>
                    <span className="sm:hidden">Active Crisis</span>
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  Emergency Logistics Coordinator
                </p>
              </div>
            </div>

            {/* Center: Segmented Navigation Tabs */}
            <nav aria-label="Command center views">
              <div
                role="tablist"
                aria-label="Primary operational views"
                className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1"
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "command"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Activity className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
                  Command Center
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "approvals"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>Pending Approvals</span>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    activeTab === "audit"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span>Audit Log &amp; Security</span>
                  <span
                    className={`h-2 w-2 rounded-full ${
                      chainValid ? "bg-emerald-500" : "bg-rose-500"
                    }`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </nav>

            {/* Right: Agent Health, API Key Button, Role Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 2xl:inline-flex">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                {healthyAgentsCount}/6 Agents
              </span>

              <button
                type="button"
                onClick={() => setMapsConfigOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  hasActiveMapsKey
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                    : "border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                {hasActiveMapsKey ? "Maps Key Connected" : "Add Maps API Key"}
              </button>

              <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1">
                <label htmlFor={roleSelectId} className="text-xs font-medium text-slate-500">
                  Role
                </label>
                <select
                  id={roleSelectId}
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="rounded-lg bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-900"
                >
                  <option value="Admin">Admin (Full Access)</option>
                  <option value="Operator">Operator (PII Masked)</option>
                  <option value="Viewer">Viewer (Read-Only)</option>
                </select>
              </div>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1640px] flex-1 space-y-5 px-5 py-5"
        >
          {statusBanner && (
            <div
              role={statusBanner.type === "error" ? "alert" : "status"}
              className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium shadow-xs ${
                statusBanner.type === "error"
                  ? "border-rose-200 bg-rose-50 text-rose-900"
                  : "border-sky-200 bg-sky-50 text-sky-900"
              }`}
            >
              <div className="flex items-center gap-2.5">
                {statusBanner.type === "error" ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
                )}
                <span>{statusBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="font-semibold underline hover:opacity-80"
              >
                Dismiss
              </button>
            </div>
          )}

          <div role="tabpanel" aria-labelledby={activeTabButtonId}>
            {activeTab === "command" && (
              <div className="space-y-5">
                <KpiOverviewStrip
                  kpis={kpis}
                  onOpenApprovals={() => setActiveTab("approvals")}
                />

                <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                  {/* LEFT COLUMN: Relief Requests Triage + Scenario Simulator */}
                  <section
                    aria-labelledby={requestsHeadingId}
                    className="flex flex-col space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs xl:col-span-4"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div>
                        <h2 id={requestsHeadingId} className="text-sm font-bold text-slate-900">
                          Relief Triage Queue
                        </h2>
                        <p className="text-xs text-slate-500">
                          {filteredRequests.length} missions sorted by urgency
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void syncStateFromApi(role)}
                        disabled={isBusy}
                        aria-label="Refresh telemetry state"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        Refresh
                      </button>
                    </div>

                    {/* Search & Priority Filter Pills */}
                    <div role="search" aria-label="Filter relief requests" className="space-y-2.5">
                      <div>
                        <label htmlFor={requestSearchId} className="sr-only">
                          Search relief requests
                        </label>
                        <input
                          id={requestSearchId}
                          type="search"
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                          placeholder="Search hospital, shelter, or item..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-sky-500"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by priority">
                        {(
                          [
                            { id: "ALL", label: "All" },
                            { id: "P1", label: "P1 Critical" },
                            { id: "P2", label: "P2 High" },
                            { id: "P3", label: "P3 Depot" },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={priorityFilter === opt.id}
                            onClick={() => setPriorityFilter(opt.id as PriorityFilter)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                              priorityFilter === opt.id
                                ? "bg-slate-900 text-white"
                                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Airy Triage Request Cards */}
                    <ul className="max-h-[370px] space-y-2.5 overflow-y-auto pr-1">
                      {filteredRequests.map((req) => {
                        const isP1 = req.priorityRank === 1;
                        const isStale = req.freshnessStatus && req.freshnessStatus !== "FRESH";
                        const isSelected = selectedRequestId === req.id;
                        const statusMeta = getRequestStatusMeta(req.status);

                        return (
                          <li
                            key={req.id}
                            className={`rounded-xl border border-slate-200 border-l-4 ${statusMeta.stripe} p-3.5 transition ${
                              isSelected
                                ? "bg-sky-50/50 ring-1 ring-sky-300"
                                : "bg-white hover:border-slate-300 hover:bg-slate-50/50"
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                                {req.recipientName}
                              </h3>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                                  isP1
                                    ? "bg-rose-600 text-white"
                                    : req.priorityRank === 2
                                      ? "bg-amber-100 text-amber-900"
                                      : "bg-slate-100 text-slate-700"
                                }`}
                              >
                                {isP1 ? "P1 Critical" : `P${req.priorityRank}`}
                              </span>
                            </div>

                            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                              {req.title} ·{" "}
                              <span className="font-medium text-slate-800">
                                {req.items
                                  .map((i) => `${i.quantity}× ${i.category.replace("_", " ")}`)
                                  .join(", ")}
                              </span>
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusMeta.pill}`}
                                >
                                  {statusMeta.label}
                                </span>
                                {isStale && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                    <AlertOctagon className="h-3 w-3" aria-hidden="true" />
                                    {req.freshnessStatus}
                                  </span>
                                )}
                              </div>

                              <button
                                type="button"
                                onClick={() => setSelectedRequestId(req.id)}
                                className="rounded-lg px-2 py-1 text-xs font-semibold text-sky-700 hover:bg-sky-50"
                              >
                                Focus Route →
                              </button>
                            </div>

                            <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                              <span>
                                {req.etaMinutes ? `ETA ${req.etaMinutes} min` : "Awaiting vehicle"}
                                {req.avoidedHazards?.length
                                  ? ` · ${req.avoidedHazards.length} hazard avoided`
                                  : ""}
                              </span>
                              {req.riskScore !== undefined && (
                                <span
                                  className={`font-mono font-semibold ${
                                    req.riskScore >= 70
                                      ? "text-rose-700"
                                      : req.riskScore >= 50
                                        ? "text-amber-700"
                                        : "text-slate-700"
                                  }`}
                                >
                                  Risk {req.riskScore}/100
                                </span>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    {/* Scenario Simulator */}
                    <div className="space-y-2.5 border-t border-slate-100 pt-3.5">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                            Actions &amp; Scenario Simulator
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            Test live swarm routing, safety holds, and approvals
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void runSimulation("RESET_DEMO")}
                          disabled={isBusy}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                          Reset
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setModalError(null);
                          setModalOpen(true);
                        }}
                        className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-600 px-3.5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-sky-700 disabled:opacity-60"
                      >
                        <PackagePlus className="h-4 w-4" aria-hidden="true" />
                        Submit New Relief Request
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void runSimulation("TRIGGER_FLOOD_HAZARD")}
                        className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50/90 px-3 py-2 text-left text-xs font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Zap className="h-4 w-4 text-amber-600" aria-hidden="true" />
                          Simulate Flood Blockage
                        </span>
                        <span className="text-[11px] font-normal text-amber-800">
                          Auto-reroutes trucks
                        </span>
                      </button>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runSimulation("INJECT_STALE_FAULTS")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                        >
                          <WifiOff className="h-3.5 w-3.5 text-amber-600 shrink-0" aria-hidden="true" />
                          Test Stale Sensors
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void runSimulation("TRIGGER_SCARCE_MEDICAL")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-2 text-xs font-semibold text-violet-900 hover:bg-violet-100 disabled:opacity-60"
                        >
                          <ShieldAlert className="h-3.5 w-3.5 text-violet-600 shrink-0" aria-hidden="true" />
                          Test Scarce Medical
                        </button>
                      </div>

                      <button
                        type="button"
                        aria-pressed={droneReconActive}
                        onClick={toggleDroneRecon}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Radio className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
                        {droneReconActive
                          ? "Hide Drone Recon Overlay"
                          : "Show Drone Recon Overlay"}
                      </button>
                    </div>
                  </section>

                  {/* CENTER COLUMN: Interactive Dispatch & Hazard Map */}
                  <div className="xl:col-span-5">
                    <DispatchHazardMap
                      weatherFeeds={swarmState.weatherFeeds}
                      suppliers={swarmState.suppliers}
                      vehicles={swarmState.vehicles}
                      requests={swarmState.requests}
                      selectedRequestId={selectedRequestId}
                      droneReconActive={droneReconActive}
                      runtimeMapsKey={runtimeMapsKey}
                      runtimeMapId={runtimeMapId}
                      onOpenKeyModal={() => setMapsConfigOpen(true)}
                      onToggleDroneRecon={toggleDroneRecon}
                      onSelectRequest={setSelectedRequestId}
                    />
                  </div>

                  {/* RIGHT COLUMN: Interactive AI Swarm Activity */}
                  <aside
                    aria-labelledby={agentsHeadingId}
                    className="flex flex-col space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs xl:col-span-3"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <Bot className="h-4 w-4 text-sky-600" aria-hidden="true" />
                        <div>
                          <h2 id={agentsHeadingId} className="text-sm font-bold text-slate-900">
                            AI Swarm Activity
                          </h2>
                          <p className="text-[11px] text-slate-500">
                            Click an agent to filter updates
                          </p>
                        </div>
                      </div>
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                        {healthyAgentsCount}/6 Online
                      </span>
                    </div>

                    {/* Interactive 6-Agent Filter Cards */}
                    <div className="grid grid-cols-2 gap-2">
                      {swarmState.agentStatuses.map((card) => {
                        const statusStyle = getAgentStatusStyle(card.status);
                        const isFiltered = agentFilter === card.agent;
                        return (
                          <button
                            key={card.agent}
                            type="button"
                            aria-pressed={isFiltered}
                            onClick={() =>
                              setAgentFilter((curr) =>
                                curr === card.agent ? "ALL" : card.agent,
                              )
                            }
                            className={`rounded-xl border p-2.5 text-left transition ${
                              isFiltered
                                ? "border-sky-400 bg-sky-50/70 ring-1 ring-sky-300"
                                : "border-slate-200 bg-slate-50/70 hover:border-slate-300 hover:bg-white"
                            }`}
                          >
                            <div className="flex items-center gap-1.5">
                              <AgentCardIcon agent={card.agent} />
                              <span className="text-xs font-semibold text-slate-900">
                                {AGENT_LABELS[card.agent]}
                              </span>
                            </div>
                            <p
                              className={`mt-1 flex items-center gap-1.5 text-[11px] font-medium ${statusStyle.text}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${statusStyle.dot}`}
                                aria-hidden="true"
                              />
                              {statusStyle.label}
                            </p>
                          </button>
                        );
                      })}
                    </div>

                    {agentFilter !== "ALL" && (
                      <div className="flex items-center justify-between rounded-lg bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
                        <span>Showing {AGENT_LABELS[agentFilter]} agent messages</span>
                        <button
                          type="button"
                          onClick={() => setAgentFilter("ALL")}
                          className="font-semibold underline"
                        >
                          Show all
                        </button>
                      </div>
                    )}

                    {/* Chronological Reasoning Timeline */}
                    <div
                      aria-live="polite"
                      aria-atomic="false"
                      aria-label="Live AI agent reasoning stream"
                      className="max-h-[500px] flex-1 space-y-2.5 overflow-y-auto pr-1"
                    >
                      {visibleMessages.slice(0, 24).map((msg) => (
                        <article
                          key={msg.id}
                          className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${getAgentBadgeStyle(
                                msg.agent,
                              )}`}
                            >
                              {AGENT_LABELS[msg.agent]}
                            </span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {msg.timestamp.slice(11, 19)}
                            </span>
                          </div>
                          <p className="mt-1.5 leading-relaxed font-medium text-slate-800">
                            {msg.summary}
                          </p>
                          {msg.details.length > 0 && (
                            <p className="mt-1 text-[11px] text-slate-500 leading-relaxed">
                              {msg.details[0]}
                            </p>
                          )}
                        </article>
                      ))}
                    </div>

                    <p className="border-t border-slate-100 pt-2.5 text-[11px] font-medium text-slate-500">
                      SHA-256 audit logging active · Human-in-the-loop safety gating enabled
                    </p>
                  </aside>
                </div>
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
                runtimeMapId={runtimeMapId}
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

        {/* Clean White Footer Landmark */}
        <footer className="border-t border-slate-200 bg-white px-5 py-3 text-xs text-slate-500">
          <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5">
              <ClipboardCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ARES Swarm Command Center · WCAG 2.1 AA · SHA-256 Audit Ledger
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

        {mapsConfigOpen && (
          <GoogleMapsKeyModal
            open={mapsConfigOpen}
            currentKey={runtimeMapsKey}
            currentMapId={runtimeMapId}
            services={services}
            authError={null}
            onClose={() => setMapsConfigOpen(false)}
            onSave={(nextKey, nextMapId) => updateRuntimeMapsConfig(nextKey, nextMapId)}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
