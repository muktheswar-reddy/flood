import { evaluateFreshness } from "@/lib/freshness";
import { haversineKm } from "@/lib/geo";
import type {
  AgentStatus,
  Coordinates,
  FreshnessStatus,
  RequestedSupplyItem,
  SupplierWarehouse,
  SupplyCategory,
} from "@/schemas/logistics";

export interface SupplyAllocationPlan {
  supplierId: string;
  supplierName: string;
  supplierCoordinates: Coordinates;
  allocations: Array<{ category: SupplyCategory; quantity: number }>;
  scarcityTriggered: boolean;
  scarcityDetails: string;
  distanceKm: number;
}

export interface SupplyAgentReport {
  status: AgentStatus;
  fulfilled: boolean;
  insufficientReason?: string;
  selectedPlan: SupplyAllocationPlan | null;
  freshnessStatus: FreshnessStatus;
  scarcityTriggered: boolean;
  scarceMedicalIncluded: boolean;
  summary: string;
  details: string[];
  confidence: number;
}

/**
 * Supply Agent: scans regional suppliers via O(1) indexed maps, verifies available stock,
 * checks scarcity thresholds (<20% remaining), and allocates from the closest viable hub.
 */
export function runSupplyAgent(params: {
  items: readonly RequestedSupplyItem[];
  destination: Coordinates;
  suppliers: readonly SupplierWarehouse[];
  nowMs?: number;
}): SupplyAgentReport {
  const nowMs = params.nowMs ?? Date.now();
  const supplierById = new Map<string, SupplierWarehouse>();
  for (const s of params.suppliers) {
    supplierById.set(s.id, s);
  }

  const rankedSuppliers = [...params.suppliers]
    .map((s) => ({
      supplier: s,
      distanceKm: Math.round(haversineKm(s.coordinates, params.destination) * 10) / 10,
      freshness: evaluateFreshness(s.timestamp, s.confidenceScore, nowMs),
    }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const anyStale = rankedSuppliers.some((r) => r.freshness.isStale);
  const anyUncertain = rankedSuppliers.some((r) => r.freshness.isUncertain);
  const freshnessStatus: FreshnessStatus =
    anyStale && anyUncertain
      ? "STALE_AND_UNCERTAIN"
      : anyStale
        ? "STALE"
        : anyUncertain
          ? "UNCERTAIN"
          : "FRESH";

  // Find nearest single supplier capable of fulfilling all items atomically
  let chosen: (typeof rankedSuppliers)[number] | null = null;
  for (const candidate of rankedSuppliers) {
    const canFulfillAll = params.items.every((reqItem) => {
      const stock = candidate.supplier.inventory[reqItem.category];
      return stock.available >= reqItem.quantity;
    });
    if (canFulfillAll) {
      chosen = candidate;
      break;
    }
  }

  if (!chosen) {
    const totalAvailableByCategory = new Map<SupplyCategory, number>();
    for (const s of supplierById.values()) {
      for (const reqItem of params.items) {
        const current = totalAvailableByCategory.get(reqItem.category) ?? 0;
        totalAvailableByCategory.set(
          reqItem.category,
          current + s.inventory[reqItem.category].available,
        );
      }
    }

    const deficits = params.items
      .map((item) => {
        const totalAvail = totalAvailableByCategory.get(item.category) ?? 0;
        return `${item.category}: requested ${item.quantity}, max hub/network stock insufficient (total network ${totalAvail})`;
      })
      .join("; ");

    return {
      status: "BLOCKED",
      fulfilled: false,
      insufficientReason: `Impossible order — requested quantities exceed regional warehouse stock (${deficits}).`,
      selectedPlan: null,
      freshnessStatus,
      scarcityTriggered: true,
      scarceMedicalIncluded: params.items.some(
        (i) => i.category === "medicines" || i.category === "medical_kits",
      ),
      summary: `Stock verification FAILED: ${deficits}`,
      details: [
        `Scanned ${params.suppliers.length} regional warehouses`,
        deficits,
      ],
      confidence: 0.96,
    };
  }

  const scarcityWarnings: string[] = [];
  let scarcityTriggered = false;

  for (const reqItem of params.items) {
    const stock = chosen.supplier.inventory[reqItem.category];
    const remainingAfter = stock.available - reqItem.quantity;
    const remainingPct = Math.round((remainingAfter / stock.capacity) * 1000) / 10;
    if (remainingPct < stock.scarcityThresholdPct) {
      scarcityTriggered = true;
      scarcityWarnings.push(
        `${reqItem.category} drops to ${remainingAfter}/${stock.capacity} (${remainingPct}% < ${stock.scarcityThresholdPct}% threshold)`,
      );
    }
  }

  const scarceMedicalIncluded = params.items.some(
    (item) => item.category === "medicines" || item.category === "medical_kits",
  );

  const scarcityDetails =
    scarcityWarnings.length > 0
      ? scarcityWarnings.join("; ")
      : scarceMedicalIncluded
        ? "Critical medical inventory allocated within buffer limits."
        : "All category reserves remain above 20% scarcity threshold.";

  const selectedPlan: SupplyAllocationPlan = {
    supplierId: chosen.supplier.id,
    supplierName: chosen.supplier.name,
    supplierCoordinates: chosen.supplier.coordinates,
    allocations: params.items.map((i) => ({
      category: i.category,
      quantity: i.quantity,
    })),
    scarcityTriggered,
    scarcityDetails,
    distanceKm: chosen.distanceKm,
  };

  return {
    status: scarcityTriggered ? "WARNING" : "VERIFIED",
    fulfilled: true,
    selectedPlan,
    freshnessStatus,
    scarcityTriggered,
    scarceMedicalIncluded,
    summary: scarcityTriggered
      ? `Allocated from ${chosen.supplier.name} (${chosen.distanceKm} km) with SCARCITY ALERT: ${scarcityDetails}`
      : `Verified atomic reservation at ${chosen.supplier.name} (${chosen.distanceKm} km from destination).`,
    details: [
      `Selected hub: ${chosen.supplier.name} (${chosen.distanceKm} km)`,
      scarcityDetails,
      `Warehouse feed freshness: ${freshnessStatus}`,
    ],
    confidence: chosen.supplier.confidenceScore,
  };
}

/**
 * Atomically reserves stock on the selected supplier warehouse (immutably returning updated list).
 */
export function reserveSupplierStock(
  suppliers: readonly SupplierWarehouse[],
  plan: SupplyAllocationPlan,
): SupplierWarehouse[] {
  const allocMap = new Map<SupplyCategory, number>();
  for (const alloc of plan.allocations) {
    allocMap.set(alloc.category, alloc.quantity);
  }

  return suppliers.map((supplier) => {
    if (supplier.id !== plan.supplierId) {
      return supplier;
    }

    const nextInventory = { ...supplier.inventory };
    for (const [category, qty] of allocMap.entries()) {
      const current = nextInventory[category];
      nextInventory[category] = {
        ...current,
        available: Math.max(0, current.available - qty),
        reserved: current.reserved + qty,
      };
    }

    return {
      ...supplier,
      inventory: nextInventory,
    };
  });
}

/**
 * Releases previously reserved stock back to available inventory (e.g., on HITL rejection).
 */
export function releaseSupplierReservation(
  suppliers: readonly SupplierWarehouse[],
  supplierId: string,
  items: readonly RequestedSupplyItem[],
): SupplierWarehouse[] {
  return suppliers.map((supplier) => {
    if (supplier.id !== supplierId) {
      return supplier;
    }

    const nextInventory = { ...supplier.inventory };
    for (const item of items) {
      const current = nextInventory[item.category];
      const releasable = Math.min(current.reserved, item.quantity);
      nextInventory[item.category] = {
        ...current,
        available: current.available + releasable,
        reserved: Math.max(0, current.reserved - releasable),
      };
    }

    return {
      ...supplier,
      inventory: nextInventory,
    };
  });
}
