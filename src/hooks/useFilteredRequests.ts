/**
 * Custom hook for filtering relief requests by priority and search terms.
 * Extracted from CommandCenter component for reusability and testability.
 */

import { useMemo } from "react";
import type { ReliefRequest } from "@/schemas/logistics";

interface UseFilteredRequestsProps {
  requests: readonly ReliefRequest[];
  priorityFilter: "ALL" | "P1" | "P2" | "P3";
  debouncedSearch: string;
}

/**
 * Filters relief requests by priority rank and search query.
 * Returns a memoized array that only recalculates when inputs change.
 */
export function useFilteredRequests({
  requests,
  priorityFilter,
  debouncedSearch,
}: UseFilteredRequestsProps): ReliefRequest[] {
  return useMemo(() => {
    return requests.filter((req) => {
      // Priority filter
      if (priorityFilter === "P1" && req.priorityRank !== 1) return false;
      if (priorityFilter === "P2" && req.priorityRank !== 2) return false;
      if (priorityFilter === "P3" && req.priorityRank !== 3) return false;

      // Search filter
      if (debouncedSearch) {
        const hay = `${req.id} ${req.title} ${req.recipientName} ${req.recipientCategory} ${req.destinationLabel}`.toLowerCase();
        if (!hay.includes(debouncedSearch)) return false;
      }
      return true;
    });
  }, [requests, priorityFilter, debouncedSearch]);
}