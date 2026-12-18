"use client";

import React, { useRef, useState } from "react";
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

function shortVehicleCode(callsign: string): string {
  const parts = callsign.split("-");
  if (parts.length >= 2) {
    return `${parts[0]?.slice(0, 3) ?? "V"}-${parts[1]?.slice(0, 3) ?? ""}`;
  }
  return callsign.slice(0, 6);
}

interface DispatchMapSvgFallbackProps {
  zoomLevel: number;
  panOffset: { x: number; y: number };
  onPanChange: (next: { x: number; y: number }) => void;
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
  onSelectHazard?: (feed: WeatherHazardFeed) => void;
  onSelectClosure?: (closure: RoadClosure & { hazardTitle: string }) => void;
  onSelectSupplier?: (supplier: SupplierWarehouse) => void;
  onSelectVehicle?: (vehicle: VehicleTelemetry) => void;
  onSelectRequest?: (requestId: string) => void;
}

/**
 * Interactive daylight cartographic vector map with drag-to-pan, clean non-overlapping
 * compact pins, and clickable entities for immediate inspection.
 */
export function DispatchMapSvgFallback({
  zoomLevel,
  panOffset,
  onPanChange,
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
  onSelectHazard,
  onSelectClosure,
  onSelectSupplier,
  onSelectVehicle,
  onSelectRequest,
}: DispatchMapSvgFallbackProps): React.ReactElement {
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(
    null,
  );
  const [dragging, setDragging] = useState(false);

  const w = SVG_WIDTH / zoomLevel;
  const h = SVG_HEIGHT / zoomLevel;
  const minX = (SVG_WIDTH - w) / 2 + panOffset.x;
  const minY = (SVG_HEIGHT - h) / 2 + panOffset.y;
  const viewBox = `${minX} ${minY} ${w} ${h}`;

  const palette =
    mapMode === "hybrid"
      ? {
          bg: "#eef4f8",
          block: "#dfe9f1",
          road: "#ffffff",
          roadStroke: "#cbd5e1",
          river: "#bfdbfe",
          grid: "#e2eaf0",
        }
      : mapMode === "terrain"
        ? {
            bg: "#f2f6ef",
            block: "#e2ece0",
            road: "#ffffff",
            roadStroke: "#cbd5e1",
            river: "#bae6fd",
            grid: "#e3eadc",
          }
        : {
            bg: "#f8fafc",
            block: "#edf2f7",
            road: "#ffffff",
            roadStroke: "#cbd5e1",
            river: "#dbeafe",
            grid: "#e2e8f0",
          };

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>): void {
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: panOffset.x,
      panY: panOffset.y,
    };
    setDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>): void {
    const start = dragStartRef.current;
    if (!start) return;
    const scale = 1 / zoomLevel;
    const dx = (e.clientX - start.x) * scale;
    const dy = (e.clientY - start.y) * scale;
    onPanChange({
      x: Math.max(-220, Math.min(220, start.panX - dx)),
      y: Math.max(-160, Math.min(160, start.panY - dy)),
    });
  }

  function handlePointerUp(): void {
    dragStartRef.current = null;
    setDragging(false);
  }

  return (
    <svg
      role="img"
      aria-label="Interactive daylight cartographic disaster logistics map displaying flood zones, roadblocks, supplier hubs, fleet vehicles, and safe detour corridors"
      viewBox={viewBox}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      className={`h-[520px] min-h-[480px] w-full select-none ${
        dragging ? "cursor-grabbing" : "cursor-grab"
      }`}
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

      {/* Urban Sector Blocks */}
      <g fill={palette.block} opacity="0.9">
        <rect x="42" y="52" width="132" height="84" rx="10" />
        <rect x="200" y="46" width="150" height="72" rx="10" />
        <rect x="405" y="65" width="160" height="90" rx="10" />
        <rect x="595" y="85" width="130" height="100" rx="10" />
        <rect x="65" y="295" width="145" height="95" rx="10" />
        <rect x="520" y="305" width="175" height="95" rx="10" />
      </g>

      {/* Bayou Waterway */}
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
        strokeWidth="1.6"
        strokeDasharray="8 6"
      />

      {/* Primary Arterials */}
      <g stroke={palette.roadStroke} strokeWidth="7.5" strokeLinecap="round">
        <line x1="20" y1="120" x2="760" y2="140" />
        <line x1="40" y1="360" x2="740" y2="330" />
        <line x1="220" y1="20" x2="255" y2="480" />
        <line x1="510" y1="20" x2="480" y2="480" />
      </g>
      <g stroke={palette.road} strokeWidth="5" strokeLinecap="round">
        <line x1="20" y1="120" x2="760" y2="140" />
        <line x1="40" y1="360" x2="740" y2="330" />
        <line x1="220" y1="20" x2="255" y2="480" />
        <line x1="510" y1="20" x2="480" y2="480" />
      </g>

      {liveTraffic && (
        <g stroke="#10b981" strokeOpacity="0.55" strokeWidth="2.5">
          <line x1="20" y1="120" x2="290" y2="127" />
          <line x1="510" y1="133" x2="760" y2="140" />
          <line x1="40" y1="360" x2="310" y2="348" />
        </g>
      )}

      {/* Flood & Cyclone Polygons (Click to inspect, minimal label inside polygon corner) */}
      {showHazards &&
        weatherFeeds.map((feed) => {
          const pts = buildPoints(feed.polygon);
          const first = feed.polygon[0];
          const labelPos = first ? projectCoord(first) : { x: 140, y: 140 };
          const isCritical = feed.severity === "CRITICAL";
          return (
            <g
              key={feed.id}
              onClick={() => onSelectHazard?.(feed)}
              className="cursor-pointer"
            >
              <polygon
                points={pts}
                fill={isCritical ? "rgba(225, 29, 72, 0.14)" : "rgba(217, 119, 6, 0.14)"}
                stroke={isCritical ? "#e11d48" : "#d97706"}
                strokeWidth="2"
                strokeDasharray={feed.confidenceScore < 0.75 ? "6 4" : undefined}
              />
              <rect
                x={labelPos.x + 6}
                y={labelPos.y + 6}
                width="80"
                height="16"
                rx="4"
                fill="rgba(255,255,255,0.92)"
                stroke={isCritical ? "#fda4af" : "#fcd34d"}
                strokeWidth="0.9"
              />
              <text
                x={labelPos.x + 11}
                y={labelPos.y + 17}
                fill={isCritical ? "#9f1239" : "#92400e"}
                fontSize="8.5"
                fontWeight="700"
              >
                {feed.id}
              </text>
            </g>
          );
        })}

      {/* Drone Corridor & Marker */}
      {droneReconActive && (
        <g>
          <polyline
            points={buildPoints(DRONE_CORRIDOR_PATH)}
            fill="none"
            stroke="#7c3aed"
            strokeWidth="2"
            strokeDasharray="6 4"
          />
          {(() => {
            const dp = projectCoord(DRONE_RECON_POSITION);
            return (
              <g transform={`translate(${dp.x}, ${dp.y})`}>
                <polygon
                  points="0,0 38,44 -34,50"
                  fill="rgba(124, 58, 237, 0.12)"
                  stroke="#a78bfa"
                  strokeWidth="1"
                />
                <circle r="8.5" fill="#7c3aed" stroke="#ffffff" strokeWidth="2" />
                <text y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                  D1
                </text>
              </g>
            );
          })()}
        </g>
      )}

      {/* Routes & Destination Pins (De-cluttered: full label only when selected/matched!) */}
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
          const showLabel = isSelected || matchesSearch || zoomLevel >= 1.45;

          return (
            <g
              key={`route-${req.id}`}
              onClick={() => onSelectRequest?.(req.id)}
              className="cursor-pointer"
            >
              {hasDetour && direct && direct.length >= 2 && (
                <polyline
                  points={buildPoints(direct)}
                  fill="none"
                  stroke="#f43f5e"
                  strokeOpacity="0.45"
                  strokeWidth="1.6"
                  strokeDasharray="5 5"
                />
              )}
              {detour && detour.length >= 2 && (
                <>
                  <polyline
                    points={buildPoints(detour)}
                    fill="none"
                    stroke="#0284c7"
                    strokeOpacity={isSelected ? 0.24 : 0.12}
                    strokeWidth={isSelected || matchesSearch ? 9 : 5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={buildPoints(detour)}
                    fill="none"
                    stroke={isSelected || matchesSearch ? "#0284c7" : "#38bdf8"}
                    strokeOpacity={isSelected || matchesSearch ? 1 : 0.85}
                    strokeWidth={isSelected || matchesSearch ? 3.5 : 2.2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd="url(#detour-arrow-light)"
                  />
                </>
              )}
              <circle
                cx={dest.x}
                cy={dest.y}
                r={isSelected || matchesSearch ? 9 : 7}
                fill={req.priorityRank === 1 ? "#e11d48" : "#7c3aed"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text
                x={dest.x}
                y={dest.y + 3}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="7.5"
                fontWeight="700"
              >
                {req.id.replace("REQ-00", "R").replace("REQ-", "R")}
              </text>
              {showLabel && (
                <g transform={`translate(${dest.x + 11}, ${dest.y - 9})`}>
                  <rect
                    width={Math.min(148, req.recipientName.length * 5.3 + 14)}
                    height="17"
                    rx="5"
                    fill="#ffffff"
                    stroke="#0284c7"
                    strokeWidth="1"
                  />
                  <text x="6" y="11.5" fill="#0f172a" fontSize="9" fontWeight="700">
                    {req.recipientName.slice(0, 22)}
                  </text>
                </g>
              )}
            </g>
          );
        })}

      {/* Road Closures (Compact triangle pins) */}
      {showHazards &&
        roadClosures.map((closure) => {
          const pt = projectCoord(closure.coordinates);
          return (
            <g
              key={closure.id}
              transform={`translate(${pt.x}, ${pt.y - 14})`}
              onClick={() => onSelectClosure?.(closure)}
              className="cursor-pointer"
            >
              <polygon points="0,-10 9,7 -9,7" fill="#e11d48" stroke="#ffffff" strokeWidth="1.6" />
              <text x="0" y="4.5" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold">
                !
              </text>
            </g>
          );
        })}

      {/* Supplier Hubs (Crisp Green Square Pins) */}
      {showSuppliers &&
        suppliers.map((sup) => {
          const pt = projectCoord(sup.coordinates);
          const matchesSearch =
            Boolean(searchLower) && `${sup.id} ${sup.name}`.toLowerCase().includes(searchLower);
          return (
            <g
              key={sup.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              onClick={() => onSelectSupplier?.(sup)}
              className="cursor-pointer"
            >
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
              <text x="0" y="3.5" textAnchor="middle" fill="#ffffff" fontSize="9" fontWeight="bold">
                H
              </text>
              <rect
                x="11"
                y="-15"
                width="56"
                height="14"
                rx="4"
                fill="rgba(255,255,255,0.94)"
                stroke="#a7f3d0"
                strokeWidth="0.9"
              />
              <text x="15" y="-5" fill="#065f46" fontSize="8" fontWeight="700">
                {sup.id}
              </text>
            </g>
          );
        })}

      {/* Fleet Vehicles (Compact Blue/Amber Dots with short code) */}
      {showVehicles &&
        vehicles.map((veh) => {
          const pt = projectCoord(veh.coordinates);
          const isLowConf = veh.confidenceScore < 0.75;
          const matchesSearch =
            Boolean(searchLower) &&
            `${veh.id} ${veh.callsign}`.toLowerCase().includes(searchLower);
          return (
            <g
              key={veh.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              onClick={() => onSelectVehicle?.(veh)}
              className="cursor-pointer"
            >
              <circle
                r="8.5"
                fill={isLowConf ? "#d97706" : "#2563eb"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              <text x="0" y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                T
              </text>
              {(matchesSearch || zoomLevel >= 1.25) && (
                <g transform="translate(10, -8)">
                  <rect
                    width="48"
                    height="14"
                    rx="4"
                    fill="rgba(255,255,255,0.95)"
                    stroke={isLowConf ? "#fcd34d" : "#bfdbfe"}
                    strokeWidth="0.9"
                  />
                  <text
                    x="4"
                    y="10"
                    fill={isLowConf ? "#92400e" : "#1e40af"}
                    fontSize="8"
                    fontWeight="700"
                  >
                    {shortVehicleCode(veh.callsign)}
                  </text>
                </g>
              )}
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
