"use client";

import React from "react";
import type {
  Coordinates,
  ReliefRequest,
  RoadClosure,
  SupplierWarehouse,
  VehicleTelemetry,
  WeatherHazardFeed,
} from "@/schemas/logistics";

export type MapDisplayMode = "hybrid" | "roadmap" | "terrain";

export const MAP_BOUNDS = {
  minLat: 29.32,
  maxLat: 29.98,
  minLng: -95.68,
  maxLng: -94.78,
} as const;

export const SVG_WIDTH = 780;
export const SVG_HEIGHT = 500;
export const DRONE_RECON_POSITION: Coordinates = { lat: 29.738, lng: -95.295 };
export const DRONE_CORRIDOR_PATH: Coordinates[] = [
  { lat: 29.83, lng: -95.46 },
  DRONE_RECON_POSITION,
  { lat: 29.77, lng: -95.13 },
  { lat: 29.66, lng: -95.32 },
];

export function projectCoord(coord: Coordinates): { x: number; y: number } {
  const xRatio =
    (coord.lng - MAP_BOUNDS.minLng) / (MAP_BOUNDS.maxLng - MAP_BOUNDS.minLng);
  const yRatio =
    (MAP_BOUNDS.maxLat - coord.lat) / (MAP_BOUNDS.maxLat - MAP_BOUNDS.minLat);

  return {
    x: Math.round((32 + xRatio * (SVG_WIDTH - 64)) * 10) / 10,
    y: Math.round((32 + yRatio * (SVG_HEIGHT - 64)) * 10) / 10,
  };
}

function buildPoints(coords: readonly Coordinates[]): string {
  return coords
    .map((c) => {
      const p = projectCoord(c);
      return `${p.x},${p.y}`;
    })
    .join(" ");
}

interface DispatchMapSvgFallbackProps {
  viewBox: string;
  mapMode: MapDisplayMode;
  liveTraffic: boolean;
  showHazards: boolean;
  showSuppliers: boolean;
  showVehicles: boolean;
  showRoutes: boolean;
  droneReconActive: boolean;
  weatherFeeds: readonly WeatherHazardFeed[];
  roadClosures: readonly (RoadClosure & { hazardTitle: string })[];
  suppliers: readonly SupplierWarehouse[];
  vehicles: readonly VehicleTelemetry[];
  requests: readonly ReliefRequest[];
  selectedRequestId: string | null;
  searchLower: string;
  customPinCoord: Coordinates | null;
}

/**
 * Clean daylight cartographic vector fallback map rendered on white/slate surfaces
 * whenever no Google Maps JavaScript API key is connected.
 */
export function DispatchMapSvgFallback({
  viewBox,
  mapMode,
  liveTraffic,
  showHazards,
  showSuppliers,
  showVehicles,
  showRoutes,
  droneReconActive,
  weatherFeeds,
  roadClosures,
  suppliers,
  vehicles,
  requests,
  selectedRequestId,
  searchLower,
  customPinCoord,
}: DispatchMapSvgFallbackProps): React.ReactElement {
  const palette =
    mapMode === "hybrid"
      ? { bg: "#eef3f8", block: "#dfe8f0", road: "#ffffff", roadStroke: "#cbd5e1", river: "#bfdbfe", grid: "#e2e8f0" }
      : mapMode === "terrain"
        ? { bg: "#f1f5ef", block: "#e1ebe0", road: "#ffffff", roadStroke: "#cbd5e1", river: "#bae6fd", grid: "#e2e8dc" }
        : { bg: "#f8fafc", block: "#edf2f7", road: "#ffffff", roadStroke: "#cbd5e1", river: "#dbeafe", grid: "#e2e8f0" };

  return (
    <svg
      role="img"
      aria-label="Light cartographic tactical disaster logistics map displaying flood inundation polygons, roadblocks, supplier hubs, fleet vehicles, and safe detour corridors"
      viewBox={viewBox}
      className="h-[500px] min-h-[470px] w-full select-none"
    >
      <defs>
        <pattern id="sector-grid-light" width="44" height="44" patternUnits="userSpaceOnUse">
          <path d="M 44 0 L 0 0 0 44" fill="none" stroke={palette.grid} strokeWidth="0.8" />
        </pattern>
        <marker
          id="detour-arrow-light"
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto-start-reverse"
        >
          <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
        </marker>
      </defs>

      <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill={palette.bg} />
      <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="url(#sector-grid-light)" />

      {/* City sector blocks */}
      <g fill={palette.block} opacity="0.9">
        <rect x="45" y="55" width="130" height="82" rx="8" />
        <rect x="200" y="48" width="150" height="70" rx="8" />
        <rect x="405" y="65" width="160" height="90" rx="8" />
        <rect x="595" y="85" width="130" height="100" rx="8" />
        <rect x="65" y="295" width="145" height="95" rx="8" />
        <rect x="520" y="305" width="175" height="95" rx="8" />
      </g>

      {/* Bayou waterway */}
      <path
        d="M 10 215 Q 160 165 280 235 T 510 225 T 770 285"
        fill="none"
        stroke={palette.river}
        strokeWidth="28"
        strokeLinecap="round"
      />
      <path
        d="M 10 215 Q 160 165 280 235 T 510 225 T 770 285"
        fill="none"
        stroke="#60a5fa"
        strokeOpacity="0.45"
        strokeWidth="1.8"
        strokeDasharray="8 6"
      />

      {/* Primary road corridors */}
      <g stroke={palette.roadStroke} strokeWidth="7" strokeLinecap="round">
        <line x1="20" y1="120" x2="760" y2="140" />
        <line x1="40" y1="360" x2="740" y2="330" />
        <line x1="220" y1="20" x2="255" y2="480" />
        <line x1="510" y1="20" x2="480" y2="480" />
      </g>
      <g stroke={palette.road} strokeWidth="4.5" strokeLinecap="round">
        <line x1="20" y1="120" x2="760" y2="140" />
        <line x1="40" y1="360" x2="740" y2="330" />
        <line x1="220" y1="20" x2="255" y2="480" />
        <line x1="510" y1="20" x2="480" y2="480" />
      </g>

      {liveTraffic && (
        <g stroke="#10b981" strokeOpacity="0.6" strokeWidth="2.5">
          <line x1="20" y1="120" x2="290" y2="127" />
          <line x1="510" y1="133" x2="760" y2="140" />
          <line x1="40" y1="360" x2="310" y2="348" />
        </g>
      )}

      {/* Flood & Hazard Polygons */}
      {showHazards &&
        weatherFeeds.map((feed) => {
          const pts = buildPoints(feed.polygon);
          const first = feed.polygon[0];
          const labelPos = first ? projectCoord(first) : { x: 140, y: 140 };
          const isCritical = feed.severity === "CRITICAL";
          return (
            <g key={feed.id}>
              <polygon
                points={pts}
                fill={isCritical ? "rgba(225, 29, 72, 0.16)" : "rgba(217, 119, 6, 0.16)"}
                stroke={isCritical ? "#e11d48" : "#d97706"}
                strokeWidth="2.2"
                strokeDasharray={feed.confidenceScore < 0.75 ? "6 4" : undefined}
              />
              <rect
                x={labelPos.x + 4}
                y={labelPos.y - 21}
                width={Math.min(205, feed.title.length * 6.4 + 16)}
                height="18"
                rx="5"
                fill="#ffffff"
                stroke={isCritical ? "#fda4af" : "#fcd34d"}
                strokeWidth="1"
              />
              <text
                x={labelPos.x + 11}
                y={labelPos.y - 9}
                fill={isCritical ? "#9f1239" : "#92400e"}
                fontSize="9.5"
                fontWeight="700"
              >
                {feed.title.slice(0, 30)}
              </text>
            </g>
          );
        })}

      {/* Road Closures */}
      {showHazards &&
        roadClosures.map((closure) => {
          const pt = projectCoord(closure.coordinates);
          return (
            <g key={closure.id} transform={`translate(${pt.x}, ${pt.y})`}>
              <polygon points="0,-11 10,8 -10,8" fill="#e11d48" stroke="#ffffff" strokeWidth="1.6" />
              <text x="0" y="5" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="bold">
                !
              </text>
              <rect
                x="13"
                y="-9"
                width="124"
                height="18"
                rx="4"
                fill="#ffffff"
                stroke="#fecdd3"
                strokeWidth="1"
              />
              <text x="18" y="3" fill="#9f1239" fontSize="9" fontWeight="700">
                {closure.name.slice(0, 20)}
              </text>
            </g>
          );
        })}

      {/* Drone Corridor */}
      {droneReconActive && (
        <g>
          <polyline
            points={buildPoints(DRONE_CORRIDOR_PATH)}
            fill="none"
            stroke="#7c3aed"
            strokeWidth="2.2"
            strokeDasharray="6 4"
          />
          {(() => {
            const dp = projectCoord(DRONE_RECON_POSITION);
            return (
              <g transform={`translate(${dp.x}, ${dp.y})`}>
                <polygon
                  points="0,0 42,48 -38,56"
                  fill="rgba(124, 58, 237, 0.14)"
                  stroke="#a78bfa"
                  strokeWidth="1"
                />
                <circle r="9" fill="#7c3aed" stroke="#ffffff" strokeWidth="2" />
                <text y="3" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="bold">
                  D1
                </text>
                <rect
                  x="12"
                  y="-10"
                  width="112"
                  height="18"
                  rx="4"
                  fill="#ffffff"
                  stroke="#ddd6fe"
                  strokeWidth="1"
                />
                <text x="18" y="2" fill="#5b21b6" fontSize="9" fontWeight="700">
                  DRONE-01 RECON
                </text>
              </g>
            );
          })()}
        </g>
      )}

      {/* Routes & Detours */}
      {showRoutes &&
        requests.map((req) => {
          const isSelected = req.id === selectedRequestId;
          const direct = req.routeWaypoints;
          const detour = req.detourWaypoints;
          const dest = projectCoord(req.destination);
          const matchesSearch =
            Boolean(searchLower) &&
            `${req.id} ${req.title} ${req.recipientName}`.toLowerCase().includes(searchLower);
          const hasDetour =
            detour && detour.length >= 2 && req.avoidedHazards && req.avoidedHazards.length > 0;

          return (
            <g key={`route-${req.id}`}>
              {hasDetour && direct && direct.length >= 2 && (
                <polyline
                  points={buildPoints(direct)}
                  fill="none"
                  stroke="#f43f5e"
                  strokeOpacity="0.6"
                  strokeWidth="1.8"
                  strokeDasharray="5 5"
                />
              )}
              {detour && detour.length >= 2 && (
                <>
                  <polyline
                    points={buildPoints(detour)}
                    fill="none"
                    stroke="#0284c7"
                    strokeOpacity="0.18"
                    strokeWidth={isSelected || matchesSearch ? 9 : 6}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={buildPoints(detour)}
                    fill="none"
                    stroke={isSelected || matchesSearch ? "#0284c7" : "#0ea5e9"}
                    strokeOpacity={isSelected || matchesSearch ? 1 : 0.85}
                    strokeWidth={isSelected || matchesSearch ? 3.5 : 2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd="url(#detour-arrow-light)"
                  />
                </>
              )}
              <circle
                cx={dest.x}
                cy={dest.y}
                r={isSelected || matchesSearch ? 7.5 : 5.5}
                fill={req.priorityRank === 1 ? "#e11d48" : "#7c3aed"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <rect
                x={dest.x + 8}
                y={dest.y - 8}
                width={Math.min(138, (`${req.id}: ${req.recipientName}`).length * 5.2 + 12)}
                height="16"
                rx="4"
                fill="rgba(255,255,255,0.92)"
                stroke="#e2e8f0"
                strokeWidth="0.8"
              />
              <text
                x={dest.x + 13}
                y={dest.y + 3}
                fill="#0f172a"
                fontSize="9.5"
                fontWeight={isSelected ? "700" : "600"}
              >
                {req.id}: {req.recipientName.slice(0, 17)}
              </text>
            </g>
          );
        })}

      {/* Supplier Hubs */}
      {showSuppliers &&
        suppliers.map((sup) => {
          const pt = projectCoord(sup.coordinates);
          const matchesSearch =
            Boolean(searchLower) && `${sup.id} ${sup.name}`.toLowerCase().includes(searchLower);
          return (
            <g key={sup.id} transform={`translate(${pt.x}, ${pt.y})`}>
              <circle r={matchesSearch ? 15 : 12} fill="rgba(5, 150, 105, 0.16)" />
              <rect
                x="-9"
                y="-9"
                width="18"
                height="18"
                rx="5"
                fill="#059669"
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="bold">
                H
              </text>
              <rect
                x="12"
                y="-8"
                width="74"
                height="16"
                rx="4"
                fill="#ffffff"
                stroke="#a7f3d0"
                strokeWidth="1"
              />
              <text x="16" y="3" fill="#065f46" fontSize="9" fontWeight="700">
                {sup.id}
              </text>
            </g>
          );
        })}

      {/* Vehicles */}
      {showVehicles &&
        vehicles.map((veh) => {
          const pt = projectCoord(veh.coordinates);
          const isLowConf = veh.confidenceScore < 0.75;
          return (
            <g key={veh.id} transform={`translate(${pt.x}, ${pt.y})`}>
              <circle
                r="9"
                fill={isLowConf ? "#d97706" : "#2563eb"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="bold">
                T
              </text>
              <rect
                x="11"
                y="-14"
                width={Math.min(115, veh.callsign.length * 5.8 + 10)}
                height="15"
                rx="4"
                fill="#ffffff"
                stroke={isLowConf ? "#fcd34d" : "#bfdbfe"}
                strokeWidth="1"
              />
              <text
                x="15"
                y="-3.5"
                fill={isLowConf ? "#92400e" : "#1e40af"}
                fontSize="8.5"
                fontWeight="700"
              >
                {veh.callsign}
              </text>
            </g>
          );
        })}

      {customPinCoord &&
        (() => {
          const cp = projectCoord(customPinCoord);
          return (
            <g transform={`translate(${cp.x}, ${cp.y})`}>
              <circle r="11" fill="rgba(2, 132, 199, 0.2)" stroke="#0284c7" strokeWidth="2" />
              <circle r="4.5" fill="#0284c7" stroke="#ffffff" strokeWidth="1.5" />
            </g>
          );
        })()}
    </svg>
  );
}
