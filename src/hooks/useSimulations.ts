/**
 * Custom hook for handling disaster simulation actions.
 * Encapsulates simulation API calls and state updates.
 */

import { useCallback } from "react";
import type {
  SwarmState,
  SwarmKpis,
  UserRole,
} from "@/schemas/logistics";

interface UseSimulationsProps {
  role: UserRole;
  setSwarmState: (state: SwarmState) => void;
  setKpis: (kpis: SwarmKpis) => void;
  setChainValid: (valid: boolean) => void;
  setChainReason: (reason: string) => void;
  setStatusBanner: (banner: { type: "info" | "error"; text: string } | null) => void;
  setIsBusy: (busy: boolean) => void;
}

interface UseSimulationsReturn {
  runSimulation: (
    action: "TRIGGER_FLOOD_HAZARD" | "INJECT_STALE_FAULTS" | "TRIGGER_SCARCE_MEDICAL" | "RESET_DEMO",
  ) => Promise<void>;
}

/**
 * Hook for executing disaster simulation actions against the swarm API.
 */
export function useSimulations({
  role,
  setSwarmState,
  setKpis,
  setChainValid,
  setChainReason,
  setStatusBanner,
  setIsBusy,
}: UseSimulationsProps): UseSimulationsReturn {
  const runSimulation = useCallback(
    async (
      action: "TRIGGER_FLOOD_HAZARD" | "INJECT_STALE_FAULTS" | "TRIGGER_SCARCE_MEDICAL" | "RESET_DEMO",
    ): Promise<void> => {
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
    },
    [role, setSwarmState, setKpis, setChainValid, setChainReason, setStatusBanner, setIsBusy],
  );

  return { runSimulation };
}