import { evaluateFreshness } from "@/lib/freshness";
import { haversineKm } from "@/lib/geo";
import type {
  AgentStatus,
  Coordinates,
  FreshnessStatus,
  RequestedSupplyItem,
  VehicleTelemetry,
} from "@/schemas/logistics";

export interface VehicleAgentReport {
  status: AgentStatus;
  feasible: boolean;
  capacityExceeded: boolean;
  failureReason?: string;
  selectedVehicle: VehicleTelemetry | null;
  freshnessStatus: FreshnessStatus;
  staleOrUncertainVehicleIds: string[];
  totalPayloadKg: number;
  totalVolumeM3: number;
  summary: string;
  details: string[];
  confidence: number;
}

/**
 * Vehicle Agent: evaluates fleet readiness, weight/volume capacity, terrain/water clearance,
 * GPS freshness, and proximity to the selected supplier depot.
 */
export function runVehicleAgent(params: {
  items: readonly RequestedSupplyItem[];
  supplierCoordinates: Coordinates;
  requiresHighClearance: boolean;
  vehicles: readonly VehicleTelemetry[];
  nowMs?: number;
}): VehicleAgentReport {
  const nowMs = params.nowMs ?? Date.now();

  const totalPayloadKg =
    Math.round(
      params.items.reduce(
        (sum, item) => sum + item.quantity * item.unitWeightKg,
        0,
      ) * 10,
    ) / 10;
  const totalVolumeM3 =
    Math.round(
      params.items.reduce(
        (sum, item) => sum + item.quantity * item.unitVolumeM3,
        0,
      ) * 100,
    ) / 100;

  const vehicleMap = new Map<string, VehicleTelemetry>();
  const staleOrUncertainVehicleIds: string[] = [];
  let anyStale = false;
  let anyUncertain = false;

  for (const v of params.vehicles) {
    vehicleMap.set(v.id, v);
    const evalResult = evaluateFreshness(v.timestamp, v.confidenceScore, nowMs);
    if (evalResult.isStale || evalResult.isUncertain) {
      staleOrUncertainVehicleIds.push(v.id);
      if (evalResult.isStale) anyStale = true;
      if (evalResult.isUncertain) anyUncertain = true;
    }
  }

  const freshnessStatus: FreshnessStatus =
    anyStale && anyUncertain
      ? "STALE_AND_UNCERTAIN"
      : anyStale
        ? "STALE"
        : anyUncertain
          ? "UNCERTAIN"
          : "FRESH";

  const staleSet = new Set(staleOrUncertainVehicleIds);

  // Check if any vehicle in the entire fleet could physically carry the payload
  const maxFleetWeight = Math.max(
    0,
    ...params.vehicles.map((v) => v.payloadCapacityKg - v.currentPayloadKg),
  );
  const maxFleetVolume = Math.max(
    0,
    ...params.vehicles.map((v) => v.volumeCapacityM3),
  );

  if (totalPayloadKg > maxFleetWeight || totalVolumeM3 > maxFleetVolume) {
    return {
      status: "BLOCKED",
      feasible: false,
      capacityExceeded: true,
      failureReason: `Impossible order — payload (${totalPayloadKg} kg, ${totalVolumeM3} m³) exceeds max fleet capacity (${maxFleetWeight} kg, ${maxFleetVolume} m³).`,
      selectedVehicle: null,
      freshnessStatus,
      staleOrUncertainVehicleIds,
      totalPayloadKg,
      totalVolumeM3,
      summary: `Fleet capacity exceeded: ${totalPayloadKg} kg / ${totalVolumeM3} m³ cannot fit any active unit.`,
      details: [
        `Required payload: ${totalPayloadKg} kg, ${totalVolumeM3} m³`,
        `Max available unit capacity: ${maxFleetWeight} kg, ${maxFleetVolume} m³`,
      ],
      confidence: 0.98,
    };
  }

  const candidates = [...vehicleMap.values()]
    .filter((v) => {
      if (v.readiness === "MAINTENANCE") return false;
      if (staleSet.has(v.id)) return false;
      const remainingKg = v.payloadCapacityKg - v.currentPayloadKg;
      return (
        remainingKg >= totalPayloadKg &&
        v.volumeCapacityM3 >= totalVolumeM3 &&
        v.fuelPct >= 25
      );
    })
    .map((v) => {
      const clearanceMatch =
        !params.requiresHighClearance ||
        v.clearanceType === "HIGH_CLEARANCE_4WD" ||
        v.clearanceType === "AMPHIBIOUS_RESCUE";
      const distanceKm = haversineKm(v.coordinates, params.supplierCoordinates);
      const readinessPenalty = v.readiness === "READY" ? 0 : 25;
      const clearancePenalty = clearanceMatch ? 0 : 40;
      const score = distanceKm + v.delayMinutes * 0.5 + readinessPenalty + clearancePenalty;
      return { vehicle: v, clearanceMatch, distanceKm, score };
    })
    .sort((a, b) => a.score - b.score);

  const best = candidates[0];
  if (!best) {
    return {
      status: "BLOCKED",
      feasible: false,
      capacityExceeded: false,
      failureReason:
        staleOrUncertainVehicleIds.length > 0
          ? "No verified READY vehicles with fresh GPS telemetry available for safe assignment."
          : "No READY fleet vehicle currently matches payload and fuel readiness constraints.",
      selectedVehicle: null,
      freshnessStatus,
      staleOrUncertainVehicleIds,
      totalPayloadKg,
      totalVolumeM3,
      summary: "No verified vehicle passed readiness and telemetry freshness checks.",
      details: [
        `Required payload: ${totalPayloadKg} kg, ${totalVolumeM3} m³`,
        `Unverified GPS vehicles excluded: ${staleOrUncertainVehicleIds.join(", ") || "None"}`,
      ],
      confidence: 0.72,
    };
  }

  const clearanceWarning =
    params.requiresHighClearance && !best.clearanceMatch;

  return {
    status:
      clearanceWarning || staleOrUncertainVehicleIds.length > 0
        ? "WARNING"
        : "VERIFIED",
    feasible: true,
    capacityExceeded: false,
    selectedVehicle: best.vehicle,
    freshnessStatus,
    staleOrUncertainVehicleIds,
    totalPayloadKg,
    totalVolumeM3,
    summary: clearanceWarning
      ? `Assigned ${best.vehicle.callsign} (${best.vehicle.clearanceType}) — WARNING: flood/cyclone corridor prefers high-clearance 4WD.`
      : `Assigned ${best.vehicle.callsign} (${best.vehicle.clearanceType}, ${best.vehicle.fuelPct}% fuel, ${Math.round(best.distanceKm * 10) / 10} km to depot).`,
    details: [
      `Selected unit: ${best.vehicle.callsign} (${best.vehicle.clearanceType})`,
      `Payload utilization: ${totalPayloadKg} / ${best.vehicle.payloadCapacityKg} kg (${totalVolumeM3} / ${best.vehicle.volumeCapacityM3} m³)`,
      `Telemetry exclusions (stale/uncertain): ${staleOrUncertainVehicleIds.join(", ") || "None"}`,
    ],
    confidence: best.vehicle.confidenceScore,
  };
}
