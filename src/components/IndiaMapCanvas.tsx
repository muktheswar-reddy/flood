"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type {
  Coordinates,
  ReliefRequest,
  RoadClosure,
  SupplierWarehouse,
  VehicleTelemetry,
  WeatherHazardFeed,
} from "@/schemas/logistics";

export type MapDisplayMode = "hybrid" | "roadmap" | "terrain";

export const INDIA_ALL_CENTER: Coordinates = { lat: 21.8, lng: 79.0 };
export const INDIA_ALL_ZOOM = 4.6;
export const KARNATAKA_STATE_CENTER: Coordinates = { lat: 14.95, lng: 76.15 };
export const KARNATAKA_STATE_ZOOM = 6.7;
export const BENGALURU_HOMES_CENTER: Coordinates = { lat: 12.9716, lng: 77.5946 };
export const BENGALURU_HOMES_ZOOM = 15.2;

const SOURCE_BOUNDS = {
  minLat: 29.32,
  maxLat: 29.98,
  minLng: -95.68,
  maxLng: -94.78,
} as const;

const BENGALURU_SECTOR_BOUNDS = {
  minLat: 12.9615,
  maxLat: 12.9825,
  minLng: 77.5835,
  maxLng: 77.6065,
} as const;

/** Authentic Karnataka state geographic outline shown cleanly when zoomed at state/country scale */
const KARNATAKA_STATE_BOUNDARY: readonly Coordinates[] = [
  { lat: 14.92, lng: 74.08 },
  { lat: 15.42, lng: 74.34 },
  { lat: 15.86, lng: 74.22 },
  { lat: 16.38, lng: 74.38 },
  { lat: 16.75, lng: 74.88 },
  { lat: 17.28, lng: 75.72 },
  { lat: 17.65, lng: 76.62 },
  { lat: 18.18, lng: 77.12 },
  { lat: 18.44, lng: 77.45 },
  { lat: 17.85, lng: 77.66 },
  { lat: 17.32, lng: 77.46 },
  { lat: 16.82, lng: 77.42 },
  { lat: 16.22, lng: 77.58 },
  { lat: 15.88, lng: 76.95 },
  { lat: 15.26, lng: 77.08 },
  { lat: 14.66, lng: 76.95 },
  { lat: 14.12, lng: 77.32 },
  { lat: 13.78, lng: 77.82 },
  { lat: 13.38, lng: 78.38 },
  { lat: 12.92, lng: 78.42 },
  { lat: 12.66, lng: 77.78 },
  { lat: 12.14, lng: 77.54 },
  { lat: 11.78, lng: 77.12 },
  { lat: 11.58, lng: 76.58 },
  { lat: 11.98, lng: 75.95 },
  { lat: 12.42, lng: 75.56 },
  { lat: 12.78, lng: 74.88 },
  { lat: 13.34, lng: 74.68 },
  { lat: 13.98, lng: 74.52 },
  { lat: 14.44, lng: 74.38 },
  { lat: 14.82, lng: 74.12 },
];

export const DRONE_RECON_INDIA: Coordinates = { lat: 12.9742, lng: 77.596 };
export const DRONE_CORRIDOR_INDIA: readonly Coordinates[] = [
  { lat: 12.979, lng: 77.588 },
  DRONE_RECON_INDIA,
  { lat: 12.976, lng: 77.603 },
  { lat: 12.966, lng: 77.594 },
];

const TRAFFIC_CORRIDORS_INDIA: ReadonlyArray<readonly Coordinates[]> = [
  [
    { lat: 12.976, lng: 77.584 },
    { lat: 12.9756, lng: 77.5946 },
    { lat: 12.9745, lng: 77.605 },
  ],
  [
    { lat: 12.982, lng: 77.5935 },
    { lat: 12.9716, lng: 77.5946 },
    { lat: 12.962, lng: 77.5955 },
  ],
];

/**
 * Projects operational seed coordinates smoothly into the real Bengaluru/India street sector
 * while keeping coordinates already inside India untouched.
 */
export function mapToIndiaCoords(coord: Coordinates): Coordinates {
  if (coord.lat >= 6.0 && coord.lat <= 37.5 && coord.lng >= 68.0 && coord.lng <= 97.5) {
    return coord;
  }
  const rx = (coord.lng - SOURCE_BOUNDS.minLng) / (SOURCE_BOUNDS.maxLng - SOURCE_BOUNDS.minLng);
  const ry = (coord.lat - SOURCE_BOUNDS.minLat) / (SOURCE_BOUNDS.maxLat - SOURCE_BOUNDS.minLat);
  return {
    lat:
      BENGALURU_SECTOR_BOUNDS.minLat +
      ry * (BENGALURU_SECTOR_BOUNDS.maxLat - BENGALURU_SECTOR_BOUNDS.minLat),
    lng:
      BENGALURU_SECTOR_BOUNDS.minLng +
      rx * (BENGALURU_SECTOR_BOUNDS.maxLng - BENGALURU_SECTOR_BOUNDS.minLng),
  };
}

function latLngToNorm(lat: number, lng: number): { nx: number; ny: number } {
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const nx = (lng + 180) / 360;
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const ny = 0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI);
  return { nx, ny };
}

function normToLatLng(nx: number, ny: number): Coordinates {
  const lng = Math.max(-180, Math.min(180, nx * 360 - 180));
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * ny))) * 180) / Math.PI;
  return {
    lat: Math.max(-85, Math.min(85, lat)),
    lng,
  };
}

function getTileUrl(
  mode: MapDisplayMode,
  z: number,
  x: number,
  y: number,
  labelsOnly: boolean,
): string {
  const subs = ["a", "b", "c", "d"];
  const sub = subs[(x + y) % subs.length] ?? "a";

  if (labelsOnly) {
    return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager_only_labels/${z}/${x}/${y}.png`;
  }
  if (mode === "hybrid") {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
  }
  if (mode === "terrain") {
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${y}/${x}`;
  }
  // OpenStreetMap Standard renders authentic houses, building footprints, lanes, and parks across India
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
}

function getFallbackTileUrl(mode: MapDisplayMode, z: number, x: number, y: number): string {
  const subs = ["a", "b", "c", "d"];
  const sub = subs[(x + y) % subs.length] ?? "a";
  if (mode === "roadmap") {
    return `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`;
  }
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;
}

function shortVehicleCode(callsign: string): string {
  const parts = callsign.split("-");
  if (parts.length >= 2) {
    return `${parts[0]?.slice(0, 3) ?? "V"}-${parts[1]?.slice(0, 3) ?? ""}`;
  }
  return callsign.slice(0, 6);
}

interface IndiaMapCanvasProps {
  center: Coordinates;
  zoom: number;
  onCenterChange: (next: Coordinates) => void;
  onZoomChange: (next: number) => void;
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
 * Interactive Web Mercator Slippy-Tile Map of India supporting zoom 4.2 (All India)
 * through zoom 18.5 (individual houses, building footprints, lanes & satellite rooftops).
 */
export function IndiaMapCanvas({
  center,
  zoom,
  onCenterChange,
  onZoomChange,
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
}: IndiaMapCanvasProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState({ width: 640, height: 520 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ clientX: number; clientY: number; startCenter: Coordinates } | null>(
    null,
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = (): void => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const worldPx = 256 * Math.pow(2, zoom);
  const centerNorm = latLngToNorm(center.lat, center.lng);

  const project = (coord: Coordinates): { x: number; y: number } => {
    const p = latLngToNorm(coord.lat, coord.lng);
    return {
      x: size.width / 2 + (p.nx - centerNorm.nx) * worldPx,
      y: size.height / 2 + (p.ny - centerNorm.ny) * worldPx,
    };
  };

  const toPolylinePoints = (coords: readonly Coordinates[]): string =>
    coords
      .map((c) => {
        const pt = project(c);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(" ");

  const tiles = useMemo(() => {
    const tileZoom = Math.min(18, Math.max(4, Math.floor(zoom)));
    const tileCount = Math.pow(2, tileZoom);
    const tilePx = 256 * Math.pow(2, zoom - tileZoom);

    const minNx = centerNorm.nx - size.width / (2 * worldPx);
    const maxNx = centerNorm.nx + size.width / (2 * worldPx);
    const minNy = centerNorm.ny - size.height / (2 * worldPx);
    const maxNy = centerNorm.ny + size.height / (2 * worldPx);

    const minTx = Math.max(0, Math.floor(minNx * tileCount));
    const maxTx = Math.min(tileCount - 1, Math.floor(maxNx * tileCount));
    const minTy = Math.max(0, Math.floor(minNy * tileCount));
    const maxTy = Math.min(tileCount - 1, Math.floor(maxNy * tileCount));

    const items: Array<{
      key: string;
      z: number;
      x: number;
      y: number;
      left: number;
      top: number;
      sizePx: number;
    }> = [];

    for (let tx = minTx; tx <= maxTx; tx += 1) {
      for (let ty = minTy; ty <= maxTy; ty += 1) {
        const left = size.width / 2 + (tx / tileCount - centerNorm.nx) * worldPx;
        const top = size.height / 2 + (ty / tileCount - centerNorm.ny) * worldPx;
        items.push({
          key: `${tileZoom}-${tx}-${ty}`,
          z: tileZoom,
          x: tx,
          y: ty,
          left,
          top,
          sizePx: tilePx + 0.6,
        });
      }
    }
    return items;
  }, [zoom, centerNorm.nx, centerNorm.ny, size.width, size.height, worldPx]);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>): void {
    if ((e.target as HTMLElement).closest("[data-map-interactive='true']")) {
      return;
    }
    dragRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startCenter: center,
    };
    setDragging(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>): void {
    const start = dragRef.current;
    if (!start) return;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    const sn = latLngToNorm(start.startCenter.lat, start.startCenter.lng);
    const next = normToLatLng(sn.nx - dx / worldPx, sn.ny - dy / worldPx);
    onCenterChange({
      lat: Math.max(4.5, Math.min(39.0, next.lat)),
      lng: Math.max(64.0, Math.min(99.5, next.lng)),
    });
  }

  function handlePointerUp(): void {
    dragRef.current = null;
    setDragging(false);
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>): void {
    const delta = e.deltaY < 0 ? 0.55 : -0.55;
    const nextZoom = Math.max(4.2, Math.min(18.5, Math.round((zoom + delta) * 100) / 100));
    if (nextZoom === zoom) return;

    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      const offsetX = e.clientX - rect.left - size.width / 2;
      const offsetY = e.clientY - rect.top - size.height / 2;
      const nextWorldPx = 256 * Math.pow(2, nextZoom);
      const pointerNx = centerNorm.nx + offsetX / worldPx;
      const pointerNy = centerNorm.ny + offsetY / worldPx;
      const nextCenter = normToLatLng(
        pointerNx - offsetX / nextWorldPx,
        pointerNy - offsetY / nextWorldPx,
      );
      onCenterChange({
        lat: Math.max(4.5, Math.min(39.0, nextCenter.lat)),
        lng: Math.max(64.0, Math.min(99.5, nextCenter.lng)),
      });
    }
    onZoomChange(nextZoom);
  }

  function handleDoubleClick(e: React.MouseEvent<HTMLDivElement>): void {
    if ((e.target as HTMLElement).closest("[data-map-interactive='true']")) {
      return;
    }
    const nextZoom = Math.min(18.5, Math.round((zoom + 1.4) * 100) / 100);
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) {
      const offsetX = e.clientX - rect.left - size.width / 2;
      const offsetY = e.clientY - rect.top - size.height / 2;
      const pointerNorm = normToLatLng(
        centerNorm.nx + offsetX / worldPx,
        centerNorm.ny + offsetY / worldPx,
      );
      onCenterChange(pointerNorm);
    }
    onZoomChange(nextZoom);
  }

  const isSatellite = mapMode === "hybrid";
  const showKarnatakaBorder = zoom >= 5.2 && zoom <= 9.2;
  const zoomDetailLabel =
    zoom >= 15.5 ? "Homes & Buildings" : zoom >= 12 ? "City Streets" : zoom >= 6.2 ? "State View" : "All India";

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label="Interactive India live street, home, and satellite map"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onWheel={handleWheel}
      onDoubleClick={handleDoubleClick}
      className={`relative h-[520px] min-h-[480px] w-full overflow-hidden select-none ${
        isSatellite ? "bg-slate-800" : "bg-[#f2efe9]"
      } ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
    >
      {/* Real Slippy Map Tiles (OSM Homes & Streets / Esri Satellite / Esri Terrain) */}
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        {tiles.map((t) => (
          <img
            key={`${mapMode}-${t.key}`}
            src={getTileUrl(mapMode, t.z, t.x, t.y, false)}
            alt=""
            draggable={false}
            loading="eager"
            onError={(ev) => {
              const img = ev.currentTarget;
              if (img.dataset.fallbackApplied === "true") return;
              img.dataset.fallbackApplied = "true";
              img.src = getFallbackTileUrl(mapMode, t.z, t.x, t.y);
            }}
            style={{
              position: "absolute",
              left: `${t.left}px`,
              top: `${t.top}px`,
              width: `${t.sizePx}px`,
              height: `${t.sizePx}px`,
              maxWidth: "none",
            }}
          />
        ))}
        {isSatellite &&
          tiles.map((t) => (
            <img
              key={`lbl-${t.key}`}
              src={getTileUrl(mapMode, t.z, t.x, t.y, true)}
              alt=""
              draggable={false}
              loading="eager"
              style={{
                position: "absolute",
                left: `${t.left}px`,
                top: `${t.top}px`,
                width: `${t.sizePx}px`,
                height: `${t.sizePx}px`,
                maxWidth: "none",
              }}
            />
          ))}
      </div>

      {/* Geographically Projected Vector Overlays */}
      <svg
        viewBox={`0 0 ${size.width} ${size.height}`}
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <marker
            id="in-detour-arrow"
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

        {/* Subtle Karnataka Border Highlight at State/Regional Zoom */}
        {showKarnatakaBorder && (
          <polygon
            points={toPolylinePoints(KARNATAKA_STATE_BOUNDARY)}
            fill="rgba(14, 165, 233, 0.05)"
            stroke={isSatellite ? "#38bdf8" : "#0284c7"}
            strokeOpacity="0.85"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        )}

        {/* Active City Traffic Corridors */}
        {liveTraffic &&
          zoom >= 12.5 &&
          TRAFFIC_CORRIDORS_INDIA.map((corridor, idx) => (
            <polyline
              key={`trf-${idx}`}
              points={toPolylinePoints(corridor)}
              fill="none"
              stroke="#10b981"
              strokeOpacity="0.65"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}

        {/* Weather & Flood Hazard Zones */}
        {showHazards &&
          weatherFeeds.map((feed) => {
            const mappedPoly = feed.polygon.map(mapToIndiaCoords);
            const pts = toPolylinePoints(mappedPoly);
            const first = mappedPoly[0];
            const labelPos = first ? project(first) : { x: 140, y: 140 };
            const isCritical = feed.severity === "CRITICAL";
            return (
              <g
                key={feed.id}
                data-map-interactive="true"
                onClick={() => onSelectHazard?.(feed)}
                className="cursor-pointer"
              >
                <polygon
                  points={pts}
                  fill={isCritical ? "rgba(225, 29, 72, 0.18)" : "rgba(217, 119, 6, 0.18)"}
                  stroke={isCritical ? "#e11d48" : "#d97706"}
                  strokeWidth="2"
                  strokeDasharray={feed.confidenceScore < 0.75 ? "6 4" : undefined}
                />
                {zoom >= 12 && (
                  <>
                    <rect
                      x={labelPos.x + 4}
                      y={labelPos.y + 4}
                      width="76"
                      height="16"
                      rx="4"
                      fill="rgba(255,255,255,0.94)"
                      stroke={isCritical ? "#fda4af" : "#fcd34d"}
                      strokeWidth="1"
                    />
                    <text
                      x={labelPos.x + 9}
                      y={labelPos.y + 15}
                      fill={isCritical ? "#9f1239" : "#92400e"}
                      fontSize="8.5"
                      fontWeight="700"
                    >
                      {feed.id}
                    </text>
                  </>
                )}
              </g>
            );
          })}

        {/* Drone Corridor */}
        {droneReconActive && (
          <g pointerEvents="none">
            <polyline
              points={toPolylinePoints(DRONE_CORRIDOR_INDIA)}
              fill="none"
              stroke="#7c3aed"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
            {(() => {
              const dp = project(DRONE_RECON_INDIA);
              return (
                <g transform={`translate(${dp.x}, ${dp.y})`}>
                  <circle r="8.5" fill="#7c3aed" stroke="#ffffff" strokeWidth="2" />
                  <text y="3" textAnchor="middle" fill="#ffffff" fontSize="8" fontWeight="bold">
                    D1
                  </text>
                </g>
              );
            })()}
          </g>
        )}

        {/* Dispatch Routes & Destination Pins */}
        {showRoutes &&
          requests.map((req) => {
            const isSelected = req.id === selectedRequestId;
            const direct = req.routeWaypoints?.map(mapToIndiaCoords);
            const detour = req.detourWaypoints?.map(mapToIndiaCoords);
            const dest = project(mapToIndiaCoords(req.destination));
            const matchesSearch =
              Boolean(searchLower) &&
              `${req.id} ${req.title} ${req.recipientName}`.toLowerCase().includes(searchLower);
            const hasDetour =
              detour && detour.length >= 2 && req.avoidedHazards && req.avoidedHazards.length > 0;
            const showLabel = isSelected || matchesSearch || zoom >= 16.2;

            return (
              <g
                key={`route-${req.id}`}
                data-map-interactive="true"
                onClick={() => onSelectRequest?.(req.id)}
                className="cursor-pointer"
              >
                {hasDetour && direct && direct.length >= 2 && (
                  <polyline
                    points={toPolylinePoints(direct)}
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
                      points={toPolylinePoints(detour)}
                      fill="none"
                      stroke="#0284c7"
                      strokeOpacity={isSelected ? 0.24 : 0.14}
                      strokeWidth={isSelected || matchesSearch ? 9 : 5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <polyline
                      points={toPolylinePoints(detour)}
                      fill="none"
                      stroke={isSelected || matchesSearch ? "#0284c7" : "#0ea5e9"}
                      strokeOpacity={isSelected || matchesSearch ? 1 : 0.88}
                      strokeWidth={isSelected || matchesSearch ? 3.5 : 2.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      markerEnd="url(#in-detour-arrow)"
                    />
                  </>
                )}
                <circle
                  cx={dest.x}
                  cy={dest.y}
                  r={isSelected || matchesSearch ? 9.5 : 7.5}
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

        {/* Road Closures */}
        {showHazards &&
          roadClosures.map((closure) => {
            const pt = project(mapToIndiaCoords(closure.coordinates));
            return (
              <g
                key={closure.id}
                data-map-interactive="true"
                transform={`translate(${pt.x}, ${pt.y - 12})`}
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

        {/* Supplier Hubs */}
        {showSuppliers &&
          suppliers.map((sup) => {
            const pt = project(mapToIndiaCoords(sup.coordinates));
            const matchesSearch =
              Boolean(searchLower) && `${sup.id} ${sup.name}`.toLowerCase().includes(searchLower);
            return (
              <g
                key={sup.id}
                data-map-interactive="true"
                transform={`translate(${pt.x}, ${pt.y})`}
                onClick={() => onSelectSupplier?.(sup)}
                className="cursor-pointer"
              >
                <circle r={matchesSearch ? 15 : 12} fill="rgba(5, 150, 105, 0.2)" />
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
                {zoom >= 13 && (
                  <>
                    <rect
                      x="11"
                      y="-14"
                      width="56"
                      height="14"
                      rx="4"
                      fill="rgba(255,255,255,0.95)"
                      stroke="#a7f3d0"
                      strokeWidth="0.9"
                    />
                    <text x="15" y="-4" fill="#065f46" fontSize="8" fontWeight="700">
                      {sup.id}
                    </text>
                  </>
                )}
              </g>
            );
          })}

        {/* Vehicles */}
        {showVehicles &&
          vehicles.map((veh) => {
            const pt = project(mapToIndiaCoords(veh.coordinates));
            const isLowConf = veh.confidenceScore < 0.75;
            const matchesSearch =
              Boolean(searchLower) &&
              `${veh.id} ${veh.callsign}`.toLowerCase().includes(searchLower);
            return (
              <g
                key={veh.id}
                data-map-interactive="true"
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
                {(matchesSearch || zoom >= 16.2) && (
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

        {/* Custom Searched Location Pin */}
        {customPinCoord &&
          (() => {
            const cp = project(mapToIndiaCoords(customPinCoord));
            return (
              <g transform={`translate(${cp.x}, ${cp.y})`}>
                <circle r="13" fill="rgba(2, 132, 199, 0.22)" stroke="#0284c7" strokeWidth="2" />
                <circle r="5" fill="#0284c7" stroke="#ffffff" strokeWidth="2" />
              </g>
            );
          })()}
      </svg>

      {/* Live Zoom & Coordinates Attribution Badge */}
      <div className="pointer-events-none absolute right-14 bottom-3 z-10 rounded-lg bg-white/90 px-2.5 py-1 text-[10px] font-medium text-slate-700 shadow-xs backdrop-blur-xs">
        India · {zoomDetailLabel} ({zoom.toFixed(1)}x) · © OpenStreetMap / Esri
      </div>
    </div>
  );
}
