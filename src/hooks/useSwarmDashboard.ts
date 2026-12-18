/**
 * Custom hook for managing the Swarm Dashboard state and synchronization.
 * Encapsulates API synchronization, simulation handlers, and persisted Google Maps key state.
 */

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type {
  ApprovalDecisionInput,
  CreateReliefRequestInput,
  ReliefRequest,
  SwarmKpis,
  SwarmState,
  UserRole,
} from "@/schemas/logistics";
import { CONFIG } from "@/config/constants";
import {
  getSavedGoogleMapsKey,
  getSavedGoogleMapsMapId,
  saveGoogleMapsConfig,
  subscribeGoogleMapsConfig,
} from "@/lib/googleMapsLoader";

export type ActiveTab = "command" | "approvals" | "audit";
export type PriorityFilter = "ALL" | "P1" | "P2" | "P3";
export type SimulationActionType =
  | "TRIGGER_FLOOD_HAZARD"
  | "INJECT_STALE_FAULTS"
  | "TRIGGER_SCARCE_MEDICAL"
  | "RESET_DEMO";

interface UseSwarmDashboardProps {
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

interface SwarmApiResponse {
  ok: boolean;
  message?: string;
  error?: string;
  state?: SwarmState;
  kpis?: SwarmKpis;
  chainStatus?: { valid: boolean; reason: string };
  services?: { gemini: boolean; maps: boolean; firebase: boolean };
  request?: { id: string };
}

interface UseSwarmDashboardReturn {
  swarmState: SwarmState;
  kpis: SwarmKpis;
  chainValid: boolean;
  chainReason: string;
  services: {
    gemini: boolean;
    maps: boolean;
    firebase: boolean;
  };
  role: UserRole;
  activeTab: ActiveTab;
  selectedRequestId: string | null;
  droneReconActive: boolean;
  runtimeMapsKey: string;
  runtimeMapId: string;
  mapsConfigOpen: boolean;
  searchInput: string;
  debouncedSearch: string;
  priorityFilter: PriorityFilter;
  statusBanner: { type: "info" | "error"; text: string } | null;
  isBusy: boolean;
  modalOpen: boolean;
  modalError: string | null;
  roleSelectId: string;
  requestSearchId: string;
  priorityFilterId: string;
  requestsHeadingId: string;
  agentsHeadingId: string;
  commandTabId: string;
  approvalsTabId: string;
  auditTabId: string;
  filteredRequests: ReliefRequest[];
  activeTabButtonId: string;
  blockedAgentsCount: number;
  healthyAgentsCount: number;
  setActiveTab: (tab: ActiveTab) => void;
  setSelectedRequestId: (id: string | null) => void;
  toggleDroneRecon: () => void;
  updateRuntimeMapsConfig: (nextKey: string, nextMapId?: string) => void;
  setMapsConfigOpen: (open: boolean) => void;
  setSearchInput: (input: string) => void;
  setPriorityFilter: (filter: PriorityFilter) => void;
  setRole: (role: UserRole) => void;
  syncStateFromApi: (targetRole: UserRole) => Promise<void>;
  runSimulation: (action: SimulationActionType) => Promise<void>;
  handleCreateReliefRequest: (payload: CreateReliefRequestInput) => Promise<void>;
  handleApprovalDecision: (payload: ApprovalDecisionInput) => Promise<void>;
  setStatusBanner: (banner: { type: "info" | "error"; text: string } | null) => void;
  setModalOpen: (open: boolean) => void;
  setModalError: (error: string | null) => void;
}

export function useSwarmDashboard({
  initialState,
  initialKpis,
  initialChainValid,
  initialChainReason,
  initialServices,
}: UseSwarmDashboardProps): UseSwarmDashboardReturn {
  const [swarmState, setSwarmState] = useState<SwarmState>(initialState);
  const swarmStateRef = useRef<SwarmState>(initialState);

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
  const toggleDroneRecon = useCallback(() => setDroneReconActive((v) => !v), []);

  const runtimeMapsKey = useSyncExternalStore(
    subscribeGoogleMapsConfig,
    getSavedGoogleMapsKey,
    () => "",
  );
  const runtimeMapId = useSyncExternalStore(
    subscribeGoogleMapsConfig,
    getSavedGoogleMapsMapId,
    () => "",
  );
  const [mapsConfigOpen, setMapsConfigOpen] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>("ALL");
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

  const applyServerSnapshot = useCallback((data: SwarmApiResponse): void => {
    if (data.state) {
      swarmStateRef.current = data.state;
      setSwarmState(data.state);
    }
    if (data.kpis) setKpis(data.kpis);
    if (data.chainStatus) {
      setChainValid(data.chainStatus.valid);
      setChainReason(data.chainStatus.reason);
    }
    if (data.services) setServices(data.services);
  }, []);

  const updateRuntimeMapsConfig = useCallback(
    (nextKey: string, nextMapId: string = ""): void => {
      saveGoogleMapsConfig(nextKey.trim(), nextMapId.trim());
    },
    [],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim().toLowerCase());
    }, CONFIG.TIMING.DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    fetch("/api/swarm/state?role=Operator", {
      headers: { "x-user-role": "Operator" },
      cache: CONFIG.HTTP.CACHE.NO_STORE,
    })
      .then((res) => (res.ok ? (res.json() as Promise<SwarmApiResponse>) : null))
      .then((data) => {
        if (active && data?.ok) {
          applyServerSnapshot(data);
        }
      })
      .catch(() => {
        // Offline / test harness fallback
      });

    return () => {
      active = false;
    };
  }, [applyServerSnapshot]);

  const syncStateFromApi = useCallback(
    async (targetRole: UserRole): Promise<void> => {
      try {
        const res = await fetch("/api/swarm/state", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-role": targetRole,
          },
          cache: CONFIG.HTTP.CACHE.NO_STORE,
          body: JSON.stringify({
            role: targetRole,
            clientState: swarmStateRef.current,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as SwarmApiResponse;
        if (data.ok) applyServerSnapshot(data);
      } catch {
        // Keep current state when offline or inside unit test harness
      }
    },
    [applyServerSnapshot],
  );

  const handleRoleChange = useCallback(
    (nextRole: UserRole): void => {
      setRole(nextRole);
      void syncStateFromApi(nextRole);
    },
    [syncStateFromApi],
  );

  const runSimulation = useCallback(
    async (action: SimulationActionType): Promise<void> => {
      setIsBusy(true);
      setStatusBanner(null);
      try {
        const res = await fetch("/api/swarm/simulate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-role": role,
          },
          body: JSON.stringify({
            action,
            ...(action === "RESET_DEMO" ? {} : { clientState: swarmStateRef.current }),
          }),
        });
        const data = (await res.json()) as SwarmApiResponse;
        if (!res.ok || !data.ok) {
          setStatusBanner({
            type: "error",
            text: data.error || "Simulation action rejected.",
          });
          return;
        }
        applyServerSnapshot(data);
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
    },
    [role, applyServerSnapshot],
  );

  const handleCreateReliefRequest = useCallback(
    async (payload: CreateReliefRequestInput): Promise<void> => {
      setIsBusy(true);
      setModalError(null);
      try {
        const res = await fetch("/api/swarm/requests", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-role": role,
          },
          body: JSON.stringify({
            ...payload,
            clientState: swarmStateRef.current,
          }),
        });
        const data = (await res.json()) as SwarmApiResponse;
        applyServerSnapshot(data);

        if (!res.ok || !data.ok) {
          setModalError(
            data.message || data.error || "Request blocked by swarm safety guardrails.",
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
    },
    [role, applyServerSnapshot],
  );

  const handleApprovalDecision = useCallback(
    async (payload: ApprovalDecisionInput): Promise<void> => {
      setIsBusy(true);
      setStatusBanner(null);
      try {
        const res = await fetch("/api/swarm/approvals", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-role": role,
          },
          body: JSON.stringify({
            ...payload,
            clientState: swarmStateRef.current,
          }),
        });
        const data = (await res.json()) as SwarmApiResponse;
        if (!res.ok || !data.ok) {
          setStatusBanner({
            type: "error",
            text: data.error || "Unable to record HITL decision.",
          });
          return;
        }
        applyServerSnapshot(data);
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
    },
    [role, applyServerSnapshot],
  );

  const filteredRequests = swarmState.requests.filter((req) => {
    if (priorityFilter === "P1" && req.priorityRank !== 1) return false;
    if (priorityFilter === "P2" && req.priorityRank !== 2) return false;
    if (priorityFilter === "P3" && req.priorityRank !== 3) return false;
    if (!debouncedSearch) return true;
    const hay =
      `${req.id} ${req.title} ${req.recipientName} ${req.recipientCategory} ${req.destinationLabel}`.toLowerCase();
    return hay.includes(debouncedSearch);
  });

  const activeTabButtonId =
    activeTab === "command"
      ? commandTabId
      : activeTab === "approvals"
        ? approvalsTabId
        : auditTabId;

  const blockedAgentsCount = swarmState.agentStatuses.filter(
    (a) => a.status === "BLOCKED",
  ).length;
  const healthyAgentsCount = 6 - blockedAgentsCount;

  return {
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
    debouncedSearch,
    priorityFilter,
    statusBanner,
    isBusy,
    modalOpen,
    modalError,
    roleSelectId,
    requestSearchId,
    priorityFilterId,
    requestsHeadingId,
    agentsHeadingId,
    commandTabId,
    approvalsTabId,
    auditTabId,
    filteredRequests,
    activeTabButtonId,
    blockedAgentsCount,
    healthyAgentsCount,
    setActiveTab,
    setSelectedRequestId,
    toggleDroneRecon,
    updateRuntimeMapsConfig,
    setMapsConfigOpen,
    setSearchInput,
    setPriorityFilter,
    setRole: handleRoleChange,
    syncStateFromApi,
    runSimulation,
    handleCreateReliefRequest,
    handleApprovalDecision,
    setStatusBanner,
    setModalOpen,
    setModalError,
  };
}
