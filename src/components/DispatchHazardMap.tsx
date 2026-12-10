"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  Compass,
  KeyRound,
  Layers,
  MapPin,
  Minus,
  Navigation,
  Plus,
  Radio,
  RotateCcw,
  Satellite,
  Search,
  Truck,
  Warehouse,
  X,
} from "lucide-react";
import { evaluateFreshness } from "@/lib/freshness";
import {
  loadGoogleMapsLibraries,
  resolveGoogleMapsApiKey,
  type LoadedGoogleMapsLibraries,
} from "@/lib/googleMapsLoader";
import type {
  Coordinates,
  ReliefRequest,
  SupplierWarehouse,
  VehicleTelemetry,
  WeatherHazardFeed,
} from "@/schemas/logistics";

type MapDisplayMode = "hybrid" | "roadmap" | "terrain";

interface DispatchHazardMapProps {
  weatherFeeds: readonly WeatherHazardFeed[];
  suppliers: readonly SupplierWarehouse[];
  vehicles: readonly VehicleTelemetry[];
  requests: readonly ReliefRequest[];
  selectedRequestId: string | null;
  droneReconActive: boolean;
  runtimeMapsKey?: string;
  onUpdateRuntimeMapsKey?: (nextKey: string) => void;
  onToggleDroneRecon?: () => void;
  onSelectRequest?: (requestId: string) => void;
}

const MAP_BOUNDS = {
  minLat: 29.32,
  maxLat: 29.98,
  minLng: -95.68,
  maxLng: -94.78,
};

const SVG_WIDTH = 780;
const SVG_HEIGHT = 500;
const DEFAULT_CENTER: Coordinates = { lat: 29.72, lng: -95.28 };
const DEFAULT_GOOGLE_ZOOM = 10;

const DRONE_RECON_POSITION: Coordinates = { lat: 29.738, lng: -95.295 };
const DRONE_CORRIDOR_PATH: Coordinates[] = [
  { lat: 29.83, lng: -95.46 },
  DRONE_RECON_POSITION,
  { lat: 29.77, lng: -95.13 },
  { lat: 29.66, lng: -95.32 },
];

function projectCoord(coord: Coordinates): { x: number; y: number } {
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

function getPolygonCentroid(coords: readonly Coordinates[]): Coordinates {
  if (coords.length === 0) return DEFAULT_CENTER;
  let latSum = 0;
  let lngSum = 0;
  for (const c of coords) {
    latSum += c.lat;
    lngSum += c.lng;
  }
  return {
    lat: latSum / coords.length,
    lng: lngSum / coords.length,
  };
}

/**
 * Parses explicit "lat, lng" or "lat lng" coordinate search strings safely.
 */
export function parseLatLngSearch(input: string): Coordinates | null {
  const match = input
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

function createInfoWindowDom(
  title: string,
  lines: readonly string[],
  accentColor: string = "#38bdf8",
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.style.background = "#090f1d";
  wrapper.style.color = "#f8fafc";
  wrapper.style.padding = "8px 10px";
  wrapper.style.borderRadius = "8px";
  wrapper.style.border = `1px solid ${accentColor}`;
  wrapper.style.fontFamily = "ui-sans-serif, system-ui, sans-serif";
  wrapper.style.maxWidth = "250px";

  const heading = document.createElement("p");
  heading.textContent = title;
  heading.style.margin = "0 0 4px 0";
  heading.style.fontSize = "12px";
  heading.style.fontWeight = "700";
  heading.style.color = accentColor;
  wrapper.appendChild(heading);

  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    p.style.margin = "2px 0";
    p.style.fontSize = "11px";
    p.style.color = "#e2e8f0";
    wrapper.appendChild(p);
  }

  return wrapper;
}

interface SelectedMapEntity {
  kind: "HAZARD" | "SUPPLIER" | "VEHICLE" | "REQUEST" | "COORDINATE";
  title: string;
  subtitle: string;
  details: string;
}

/**
 * Interactive Live Dispatch & Hazard Map integrating modern Google Maps Platform
 * (importLibrary("maps", "marker", "geometry", "core"), ColorScheme.DARK,
 * AdvancedMarkerElement, TrafficLayer, InfoWindow, Polygon, Polyline, and
 * geometry.poly.containsLocation) with a rich SVG Tactical Map fallback.
 */
export function DispatchHazardMap({
  weatherFeeds,
  suppliers,
  vehicles,
  requests,
  selectedRequestId,
  droneReconActive,
  runtimeMapsKey,
  onUpdateRuntimeMapsKey,
  onToggleDroneRecon,
  onSelectRequest,
}: DispatchHazardMapProps) {
  const mapsApiKey = resolveGoogleMapsApiKey(runtimeMapsKey);
  const googleMapsMapId =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";

  const headingId = useId();
  const mapSearchId = useId();
  const keyInputId = useId();

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<GoogleMapsMap | null>(null);
  const libsRef = useRef<LoadedGoogleMapsLibraries | null>(null);
  const trafficLayerRef = useRef<GoogleMapsTrafficLayer | null>(null);
  const infoWindowRef = useRef<GoogleMapsInfoWindow | null>(null);
  const overlaysRef = useRef<{
    polygons: GoogleMapsPolygon[];
    polylines: GoogleMapsPolyline[];
    markers: GoogleMapsAdvancedMarkerElement[];
  }>({ polygons: [], polylines: [], markers: [] });

  const [loadedForKey, setLoadedForKey] = useState<string | null>(null);
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);
  const [showKeyConnector, setShowKeyConnector] = useState(false);
  const [draftKey, setDraftKey] = useState("");
  const googleMapReady = Boolean(mapsApiKey) && loadedForKey === mapsApiKey;

  const [mapMode, setMapMode] = useState<MapDisplayMode>("hybrid");
  const [liveTraffic, setLiveTraffic] = useState(true);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [showHazards, setShowHazards] = useState(true);
  const [showSuppliers, setShowSuppliers] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [mapSearch, setMapSearch] = useState("");
  const [customPinCoord, setCustomPinCoord] = useState<Coordinates | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<SelectedMapEntity | null>(
    null,
  );
  const [showCoordsTable, setShowCoordsTable] = useState(false);

  // Initialize persistent Dark-Mode Google Map instance once per API key
  useEffect(() => {
    if (!mapsApiKey || !mapContainerRef.current) {
      mapInstanceRef.current = null;
      libsRef.current = null;
      trafficLayerRef.current = null;
      infoWindowRef.current = null;
      return;
    }

    let cancelled = false;

    async function initMap() {
      try {
        const libs = await loadGoogleMapsLibraries(mapsApiKey, () => {
          if (!cancelled) {
            setGoogleAuthError(
              "Google Maps API key authentication failed or Maps JavaScript API is disabled. Switched to Tactical Vector Fallback.",
            );
            setLoadedForKey(null);
          }
        });

        if (cancelled || !mapContainerRef.current) return;

        const map = new libs.mapsLib.Map(mapContainerRef.current, {
          center: DEFAULT_CENTER,
          zoom: DEFAULT_GOOGLE_ZOOM,
          mapId: googleMapsMapId,
          mapTypeId: mapMode,
          colorScheme: libs.coreLib.ColorScheme.DARK,
          gestureHandling: "greedy",
          disableDefaultUI: true,
          zoomControl: false,
          streetViewControl: false,
          mapTypeControl: false,
          fullscreenControl: false,
          backgroundColor: "#050912",
        });

        const trafficLayer = new libs.mapsLib.TrafficLayer();
        if (liveTraffic) {
          trafficLayer.setMap(map);
        }

        const infoWindow = new libs.mapsLib.InfoWindow();

        libsRef.current = libs;
        mapInstanceRef.current = map;
        trafficLayerRef.current = trafficLayer;
        infoWindowRef.current = infoWindow;
        setGoogleAuthError(null);
        setLoadedForKey(mapsApiKey);
      } catch {
        if (!cancelled) {
          setGoogleAuthError(
            "Unable to initialize Google Maps Platform script. Using Tactical Vector Fallback.",
          );
          setLoadedForKey(null);
        }
      }
    }

    void initMap();

    return () => {
      cancelled = true;
    };
    // Initialize once per key/mapId; mode, traffic, and overlays sync in dedicated effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapsApiKey, googleMapsMapId]);

  // Sync mapTypeId and TrafficLayer cleanly without recreating the map
  useEffect(() => {
    const map = mapInstanceRef.current;
    const trafficLayer = trafficLayerRef.current;
    if (!map || !googleMapReady) return;
    map.setMapTypeId(mapMode);
    trafficLayer?.setMap(liveTraffic ? map : null);
  }, [mapMode, liveTraffic, googleMapReady]);

  // Pan smoothly when Focus Route selects a request
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !googleMapReady || !selectedRequestId) return;
    const req = requests.find((r) => r.id === selectedRequestId);
    if (req) {
      map.panTo(req.destination);
    }
  }, [selectedRequestId, requests, googleMapReady]);

  // Sync Polygons, Polylines, InfoWindows, and Custom AdvancedMarkerElement Pins
  useEffect(() => {
    const map = mapInstanceRef.current;
    const libs = libsRef.current;
    const infoWindow = infoWindowRef.current;
    if (!map || !libs || !googleMapReady) return;

    for (const p of overlaysRef.current.polygons) p.setMap(null);
    for (const l of overlaysRef.current.polylines) l.setMap(null);
    for (const m of overlaysRef.current.markers) m.map = null;

    const nextPolygons: GoogleMapsPolygon[] = [];
    const nextPolylines: GoogleMapsPolyline[] = [];
    const nextMarkers: GoogleMapsAdvancedMarkerElement[] = [];

    const openInfo = (
      position: Coordinates,
      title: string,
      lines: readonly string[],
      accent: string,
      anchor?: GoogleMapsAdvancedMarkerElement,
    ) => {
      if (!infoWindow) return;
      infoWindow.setContent(createInfoWindowDom(title, lines, accent));
      if (!anchor) {
        infoWindow.setPosition(position);
      }
      infoWindow.open({ map, ...(anchor ? { anchor } : {}) });
    };

    if (showHazards) {
      for (const feed of weatherFeeds) {
        const isCritical = feed.severity === "CRITICAL";
        const strokeColor = isCritical ? "#ef4444" : "#f59e0b";
        const fillColor = isCritical ? "#ef4444" : "#f59e0b";
        const freshness = evaluateFreshness(
          feed.timestamp,
          feed.confidenceScore,
        );
        const centroid = getPolygonCentroid(feed.polygon);

        const polygon = new libs.mapsLib.Polygon({
          paths: feed.polygon,
          strokeColor,
          strokeOpacity: 0.95,
          strokeWeight: 2.2,
          fillColor,
          fillOpacity: isCritical ? 0.3 : 0.24,
          map,
        });

        const showHazardInfo = (pos: Coordinates) => {
          openInfo(
            pos,
            `${feed.title} (${feed.severity})`,
            [
              `Type: ${feed.hazardType.toUpperCase()} • Source: ${feed.source}`,
              `Confidence: ${Math.round(feed.confidenceScore * 100)}% • Freshness: ${freshness.status}`,
              `Road Closures: ${feed.roadClosures.map((c) => c.name).join(", ") || "None"}`,
            ],
            strokeColor,
          );
        };

        polygon.addListener("click", (evt) => {
          const pos = evt.latLng
            ? { lat: evt.latLng.lat(), lng: evt.latLng.lng() }
            : centroid;
          showHazardInfo(pos);
          setSelectedEntity({
            kind: "HAZARD",
            title: feed.title,
            subtitle: `${feed.hazardType.toUpperCase()} • ${feed.severity} • Confidence ${Math.round(feed.confidenceScore * 100)}%`,
            details: `Freshness: ${freshness.status} | Closures: ${feed.roadClosures.map((c) => c.name).join(", ") || "None"}`,
          });
        });
        polygon.addListener("mouseover", (evt) => {
          const pos = evt.latLng
            ? { lat: evt.latLng.lat(), lng: evt.latLng.lng() }
            : centroid;
          showHazardInfo(pos);
        });

        nextPolygons.push(polygon);

        for (const closure of feed.roadClosures) {
          const pin = document.createElement("div");
          pin.className =
            "rounded border border-red-200 bg-red-700 px-1.5 py-0.5 text-[10px] font-extrabold text-white shadow-md cursor-pointer";
          pin.textContent = `! ${closure.name.slice(0, 18)}`;
          const marker = new libs.markerLib.AdvancedMarkerElement({
            map,
            position: closure.coordinates,
            title: `Roadblock: ${closure.name}`,
            content: pin,
          });
          marker.addListener("click", () => {
            map.panTo(closure.coordinates);
            openInfo(
              closure.coordinates,
              `ROADBLOCK: ${closure.name}`,
              [closure.reason, `Hazard: ${feed.title}`],
              "#ef4444",
              marker,
            );
            setSelectedEntity({
              kind: "HAZARD",
              title: closure.name,
              subtitle: `Road Closure • ${feed.title}`,
              details: closure.reason,
            });
          });
          nextMarkers.push(marker);
        }
      }
    }

    if (showSuppliers) {
      for (const supplier of suppliers) {
        const badge = document.createElement("div");
        badge.className =
          "rounded-md border border-emerald-200 bg-emerald-500 px-2 py-0.5 text-[11px] font-extrabold text-slate-950 shadow-md cursor-pointer";
        badge.textContent = supplier.id;
        const marker = new libs.markerLib.AdvancedMarkerElement({
          map,
          position: supplier.coordinates,
          title: `${supplier.name} (${supplier.region})`,
          content: badge,
        });
        marker.addListener("click", () => {
          map.panTo(supplier.coordinates);
          openInfo(
            supplier.coordinates,
            supplier.name,
            [
              `${supplier.region} • ${supplier.exactCoordinatesDisplay}`,
              `Manager: ${supplier.managerName} | Contact: ${supplier.contactPhone}`,
            ],
            "#10b981",
            marker,
          );
          setSelectedEntity({
            kind: "SUPPLIER",
            title: supplier.name,
            subtitle: `${supplier.region} • ${supplier.exactCoordinatesDisplay}`,
            details: `Manager: ${supplier.managerName} | Phone: ${supplier.contactPhone}`,
          });
        });
        nextMarkers.push(marker);
      }
    }

    if (showVehicles) {
      for (const vehicle of vehicles) {
        const insideHazard = nextPolygons.some((poly) =>
          libs.geometryLib.poly.containsLocation(vehicle.coordinates, poly),
        );
        const isAlert = insideHazard || vehicle.confidenceScore < 0.75;
        const badge = document.createElement("div");
        badge.className = isAlert
          ? "rounded-md border border-white bg-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 shadow-md cursor-pointer"
          : "rounded-md border border-white bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md cursor-pointer";
        badge.textContent = vehicle.callsign;
        const marker = new libs.markerLib.AdvancedMarkerElement({
          map,
          position: vehicle.coordinates,
          title: `${vehicle.callsign} (${vehicle.readiness})`,
          content: badge,
        });
        marker.addListener("click", () => {
          map.panTo(vehicle.coordinates);
          openInfo(
            vehicle.coordinates,
            vehicle.callsign,
            [
              `${vehicle.clearanceType} • ${vehicle.readiness}`,
              `Fuel: ${vehicle.fuelPct}% • Confidence: ${Math.round(vehicle.confidenceScore * 100)}%`,
              insideHazard
                ? "ALERT: Vehicle inside hazard perimeter!"
                : `Driver: ${vehicle.driverName}`,
            ],
            isAlert ? "#f59e0b" : "#3b82f6",
            marker,
          );
          setSelectedEntity({
            kind: "VEHICLE",
            title: vehicle.callsign,
            subtitle: `${vehicle.clearanceType} • ${vehicle.readiness}`,
            details: `Fuel: ${vehicle.fuelPct}% | Confidence: ${Math.round(vehicle.confidenceScore * 100)}% | Driver: ${vehicle.driverName}`,
          });
        });
        nextMarkers.push(marker);
      }
    }

    if (showRoutes) {
      for (const req of requests) {
        const direct = req.routeWaypoints;
        const detour = req.detourWaypoints;
        const hasDetour =
          detour &&
          detour.length >= 2 &&
          req.avoidedHazards &&
          req.avoidedHazards.length > 0;

        if (hasDetour && direct && direct.length >= 2) {
          nextPolylines.push(
            new libs.mapsLib.Polyline({
              path: direct,
              geodesic: true,
              strokeColor: "#f87171",
              strokeOpacity: 0.45,
              strokeWeight: 2,
              map,
            }),
          );
        }

        if (detour && detour.length >= 2) {
          nextPolylines.push(
            new libs.mapsLib.Polyline({
              path: detour,
              geodesic: true,
              strokeColor:
                req.id === selectedRequestId ? "#38bdf8" : "#22d3ee",
              strokeOpacity: req.id === selectedRequestId ? 1 : 0.88,
              strokeWeight: req.id === selectedRequestId ? 4.5 : 3.2,
              map,
            }),
          );
        }

        const destPin = document.createElement("div");
        destPin.className =
          req.priorityRank === 1
            ? "rounded-full border-2 border-white bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md cursor-pointer"
            : "rounded-full border-2 border-white bg-purple-600 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md cursor-pointer";
        destPin.textContent = req.id;
        const destMarker = new libs.markerLib.AdvancedMarkerElement({
          map,
          position: req.destination,
          title: `${req.id}: ${req.recipientName}`,
          content: destPin,
        });
        destMarker.addListener("click", () => {
          map.panTo(req.destination);
          onSelectRequest?.(req.id);
          openInfo(
            req.destination,
            `${req.id}: ${req.title}`,
            [
              `${req.recipientName} (${req.recipientCategory})`,
              `Status: ${req.status} • ETA: ${req.etaMinutes ?? "--"}m`,
              `Avoided: ${req.avoidedHazards?.join(", ") || "None"}`,
            ],
            "#22d3ee",
            destMarker,
          );
          setSelectedEntity({
            kind: "REQUEST",
            title: `${req.id}: ${req.title}`,
            subtitle: `${req.recipientName} (${req.status})`,
            details: `Avoided Hazards: ${req.avoidedHazards?.join(", ") || "None"} | ETA: ${req.etaMinutes ?? "--"}m`,
          });
        });
        nextMarkers.push(destMarker);
      }
    }

    // Dashed purple Drone Recon corridor + DRONE-01 RECON marker
    if (droneReconActive) {
      nextPolylines.push(
        new libs.mapsLib.Polyline({
          path: DRONE_CORRIDOR_PATH,
          geodesic: true,
          strokeOpacity: 0,
          icons: [
            {
              icon: {
                path: "M 0,-1 0,1",
                strokeOpacity: 0.95,
                strokeColor: "#a855f7",
                strokeWeight: 2.5,
                scale: 3,
              },
              offset: "0",
              repeat: "14px",
            },
          ],
          map,
        }),
      );

      const dronePin = document.createElement("div");
      dronePin.className =
        "rounded-md border border-purple-200 bg-purple-700 px-2 py-0.5 text-[10px] font-extrabold text-white shadow-md cursor-pointer";
      dronePin.textContent = "DRONE-01 RECON";
      const droneMarker = new libs.markerLib.AdvancedMarkerElement({
        map,
        position: DRONE_RECON_POSITION,
        title: "DRONE-01 RECON (ALT 120m / FLIR ACTIVE)",
        content: dronePin,
      });
      droneMarker.addListener("click", () => {
        map.panTo(DRONE_RECON_POSITION);
        openInfo(
          DRONE_RECON_POSITION,
          "DRONE-01 RECON",
          ["ALT: 120m • HD 4K • BAT: 82%", "Status: FLIR Thermal Scan Active"],
          "#a855f7",
          droneMarker,
        );
        setSelectedEntity({
          kind: "COORDINATE",
          title: "DRONE-01 RECON",
          subtitle: "Aerial Optical & FLIR Telemetry",
          details: "ALT: 120m | HD 4K | BAT: 82% | Scanning Bayou Flood Sector",
        });
      });
      nextMarkers.push(droneMarker);
    }

    if (customPinCoord) {
      const searchPin = document.createElement("div");
      searchPin.className =
        "rounded-full border-2 border-white bg-cyan-400 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 shadow-md";
      searchPin.textContent = "TARGET";
      nextMarkers.push(
        new libs.markerLib.AdvancedMarkerElement({
          map,
          position: customPinCoord,
          title: `Target Coordinates (${customPinCoord.lat.toFixed(4)}, ${customPinCoord.lng.toFixed(4)})`,
          content: searchPin,
        }),
      );
    }

    overlaysRef.current = {
      polygons: nextPolygons,
      polylines: nextPolylines,
      markers: nextMarkers,
    };
  }, [
    googleMapReady,
    weatherFeeds,
    suppliers,
    vehicles,
    requests,
    selectedRequestId,
    droneReconActive,
    customPinCoord,
    showHazards,
    showSuppliers,
    showVehicles,
    showRoutes,
    onSelectRequest,
  ]);

  const roadClosures = useMemo(
    () =>
      weatherFeeds.flatMap((feed) =>
        feed.roadClosures.map((closure) => ({
          ...closure,
          hazardTitle: feed.title,
        })),
      ),
    [weatherFeeds],
  );

  const usingGoogleMapsLive = Boolean(mapsApiKey) && !googleAuthError;

  const viewBox = useMemo(() => {
    const w = SVG_WIDTH / zoomLevel;
    const h = SVG_HEIGHT / zoomLevel;
    const x = (SVG_WIDTH - w) / 2;
    const y = (SVG_HEIGHT - h) / 2;
    return `${x} ${y} ${w} ${h}`;
  }, [zoomLevel]);

  const mapSurfacePalette =
    mapMode === "hybrid"
      ? { bg: "#0c141d", block: "#13202a", road: "#293948", river: "#17324b" }
      : mapMode === "terrain"
        ? { bg: "#0f1713", block: "#16241d", road: "#2c3d34", river: "#183649" }
        : { bg: "#090f1c", block: "#111b2e", road: "#24344d", river: "#152b44" };

  const searchLower = mapSearch.trim().toLowerCase();

  function handleZoomIn() {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      const curr = mapInstanceRef.current.getZoom() ?? DEFAULT_GOOGLE_ZOOM;
      mapInstanceRef.current.setZoom(Math.min(17, curr + 1));
    } else {
      setZoomLevel((z) => Math.min(2, Math.round((z + 0.25) * 100) / 100));
    }
  }

  function handleZoomOut() {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      const curr = mapInstanceRef.current.getZoom() ?? DEFAULT_GOOGLE_ZOOM;
      mapInstanceRef.current.setZoom(Math.max(7, curr - 1));
    } else {
      setZoomLevel((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100));
    }
  }

  function handleResetMapView() {
    setCustomPinCoord(null);
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.setCenter(DEFAULT_CENTER);
      mapInstanceRef.current.setZoom(DEFAULT_GOOGLE_ZOOM);
    } else {
      setZoomLevel(1);
    }
  }

  function locateMatchingNodeOrCoords(rawValue: string, jumpZoom: boolean) {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      setCustomPinCoord(null);
      return;
    }

    const parsedCoords = parseLatLngSearch(trimmed);
    if (parsedCoords) {
      setCustomPinCoord(parsedCoords);
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(parsedCoords);
        if (jumpZoom) mapInstanceRef.current.setZoom(13);
      }
      setSelectedEntity({
        kind: "COORDINATE",
        title: `Coordinates ${parsedCoords.lat.toFixed(4)}, ${parsedCoords.lng.toFixed(4)}`,
        subtitle: "Direct GPS Focus Target",
        details: "Centered tactical map view on specified coordinates.",
      });
      return;
    }

    setCustomPinCoord(null);
    const q = trimmed.toLowerCase();

    const matchedReq = requests.find((r) =>
      `${r.id} ${r.title} ${r.recipientName} ${r.destinationLabel}`
        .toLowerCase()
        .includes(q),
    );
    if (matchedReq) {
      onSelectRequest?.(matchedReq.id);
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(matchedReq.destination);
        if (jumpZoom) mapInstanceRef.current.setZoom(13);
      }
      setSelectedEntity({
        kind: "REQUEST",
        title: `${matchedReq.id}: ${matchedReq.title}`,
        subtitle: `${matchedReq.recipientName} (${matchedReq.status})`,
        details: `Avoided Hazards: ${matchedReq.avoidedHazards?.join(", ") || "None"} | ETA: ${matchedReq.etaMinutes ?? "--"}m`,
      });
      return;
    }

    const matchedSup = suppliers.find((s) =>
      `${s.id} ${s.name} ${s.region}`.toLowerCase().includes(q),
    );
    if (matchedSup) {
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(matchedSup.coordinates);
        if (jumpZoom) mapInstanceRef.current.setZoom(13);
      }
      setSelectedEntity({
        kind: "SUPPLIER",
        title: matchedSup.name,
        subtitle: `${matchedSup.region} • ${matchedSup.exactCoordinatesDisplay}`,
        details: `Manager: ${matchedSup.managerName} | Contact: ${matchedSup.contactPhone}`,
      });
      return;
    }

    const matchedVeh = vehicles.find((v) =>
      `${v.id} ${v.callsign} ${v.clearanceType}`.toLowerCase().includes(q),
    );
    if (matchedVeh) {
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(matchedVeh.coordinates);
        if (jumpZoom) mapInstanceRef.current.setZoom(13);
      }
      setSelectedEntity({
        kind: "VEHICLE",
        title: matchedVeh.callsign,
        subtitle: `${matchedVeh.clearanceType} • ${matchedVeh.readiness}`,
        details: `Fuel: ${matchedVeh.fuelPct}% | Confidence: ${Math.round(matchedVeh.confidenceScore * 100)}%`,
      });
      return;
    }

    const matchedHazard = weatherFeeds.find((w) =>
      `${w.id} ${w.title} ${w.hazardType}`.toLowerCase().includes(q),
    );
    if (matchedHazard) {
      const center = getPolygonCentroid(matchedHazard.polygon);
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(center);
        if (jumpZoom) mapInstanceRef.current.setZoom(12);
      }
      setSelectedEntity({
        kind: "HAZARD",
        title: matchedHazard.title,
        subtitle: `${matchedHazard.hazardType.toUpperCase()} • ${matchedHazard.severity}`,
        details: `Source: ${matchedHazard.source}`,
      });
    }
  }

  function handleApplyRuntimeKey(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmed = draftKey.trim();
    if (!trimmed) return;
    setGoogleAuthError(null);
    onUpdateRuntimeMapsKey?.(trimmed);
    setShowKeyConnector(false);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex h-full flex-col rounded-xl border border-slate-700/80 bg-[#0b1220] p-3.5 shadow-xl"
    >
      {/* Top Map Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <h2
          id={headingId}
          className="text-xs font-extrabold uppercase tracking-wider text-slate-100"
        >
          Live Interactive Dispatch &amp; Hazard Map {"//"} Region B - Sector 4
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
              usingGoogleMapsLive && googleMapReady
                ? "border-emerald-400/60 bg-emerald-950 text-emerald-100"
                : "border-cyan-500/40 bg-cyan-950/70 text-cyan-200"
            }`}
          >
            {usingGoogleMapsLive && googleMapReady
              ? "Google Maps Dark Mode Active"
              : "Tactical Vector Fallback"}
          </span>
          {onUpdateRuntimeMapsKey && (
            <button
              type="button"
              aria-expanded={showKeyConnector}
              onClick={() => setShowKeyConnector((v) => !v)}
              className="inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800"
            >
              <KeyRound className="h-3 w-3 text-cyan-300" aria-hidden="true" />
              {usingGoogleMapsLive ? "Change Maps Key" : "Connect Google Maps Key"}
            </button>
          )}
        </div>
      </div>

      {/* Optional Runtime Google Maps Key Connector */}
      {showKeyConnector && (
        <form
          onSubmit={handleApplyRuntimeKey}
          className="mt-2.5 flex flex-wrap items-end gap-2 rounded-lg border border-cyan-500/40 bg-slate-950 p-2.5 text-xs"
        >
          <div className="min-w-[220px] flex-1">
            <label
              htmlFor={keyInputId}
              className="block text-[11px] font-semibold text-slate-200"
            >
              Google Maps JavaScript API Key (in-memory session only, or set{" "}
              <code className="text-cyan-300">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code>{" "}
              in <code className="text-cyan-300">.env.local</code>)
            </label>
            <input
              id={keyInputId}
              type="password"
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="AIza..."
              className="mt-1 w-full rounded border border-slate-600 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-50"
            />
          </div>
          <button
            type="submit"
            className="rounded-md bg-cyan-400 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-300"
          >
            Activate Live Tiles
          </button>
          {runtimeMapsKey && (
            <button
              type="button"
              onClick={() => {
                onUpdateRuntimeMapsKey?.("");
                setDraftKey("");
                setShowKeyConnector(false);
              }}
              className="rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              Disconnect
            </button>
          )}
        </form>
      )}

      {googleAuthError && (
        <p
          role="alert"
          className="mt-2 rounded-lg border border-amber-500/60 bg-amber-950/80 px-3 py-2 text-xs text-amber-100"
        >
          {googleAuthError}
        </p>
      )}

      {/* Mode Switcher Toolbar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Map view modes"
        >
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-slate-100">
            <MapPin className="h-3 w-3 text-cyan-300" aria-hidden="true" />
            Google Maps
          </span>
          <button
            type="button"
            aria-pressed={mapMode === "hybrid"}
            onClick={() => setMapMode("hybrid")}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              mapMode === "hybrid"
                ? "border-cyan-400 bg-cyan-950 text-cyan-100"
                : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            }`}
          >
            <Satellite className="h-3 w-3" aria-hidden="true" />
            Satellite Hybrid
          </button>
          <button
            type="button"
            aria-pressed={mapMode === "roadmap"}
            onClick={() => setMapMode("roadmap")}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              mapMode === "roadmap"
                ? "border-cyan-400 bg-cyan-950 text-cyan-100"
                : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            }`}
          >
            Default Map
          </button>
          <button
            type="button"
            aria-pressed={mapMode === "terrain"}
            onClick={() => setMapMode("terrain")}
            className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              mapMode === "terrain"
                ? "border-cyan-400 bg-cyan-950 text-cyan-100"
                : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            }`}
          >
            Terrain
          </button>
          <button
            type="button"
            aria-pressed={liveTraffic}
            onClick={() => setLiveTraffic((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
              liveTraffic
                ? "border-emerald-400 bg-emerald-950 text-emerald-100"
                : "border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800"
            }`}
          >
            <Activity className="h-3 w-3" aria-hidden="true" />
            Live Traffic
          </button>
        </div>

        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label="Map layer toggles"
        >
          <button
            type="button"
            aria-pressed={showHazards}
            onClick={() => setShowHazards((v) => !v)}
            className={`rounded border px-2 py-1 text-[11px] font-semibold ${
              showHazards
                ? "border-red-400 bg-red-950 text-red-100"
                : "border-slate-700 bg-slate-900 text-slate-300"
            }`}
          >
            Hazards
          </button>
          <button
            type="button"
            aria-pressed={showSuppliers}
            onClick={() => setShowSuppliers((v) => !v)}
            className={`rounded border px-2 py-1 text-[11px] font-semibold ${
              showSuppliers
                ? "border-emerald-400 bg-emerald-950 text-emerald-100"
                : "border-slate-700 bg-slate-900 text-slate-300"
            }`}
          >
            Hubs
          </button>
          <button
            type="button"
            aria-pressed={showVehicles}
            onClick={() => setShowVehicles((v) => !v)}
            className={`rounded border px-2 py-1 text-[11px] font-semibold ${
              showVehicles
                ? "border-sky-400 bg-sky-950 text-sky-100"
                : "border-slate-700 bg-slate-900 text-slate-300"
            }`}
          >
            Fleet
          </button>
          <button
            type="button"
            aria-pressed={showRoutes}
            onClick={() => setShowRoutes((v) => !v)}
            className={`rounded border px-2 py-1 text-[11px] font-semibold ${
              showRoutes
                ? "border-cyan-400 bg-cyan-950 text-cyan-100"
                : "border-slate-700 bg-slate-900 text-slate-300"
            }`}
          >
            Detours
          </button>
        </div>
      </div>

      {/* Full-Bleed Map Viewport with Floating HUD Layering (z-10) */}
      <div className="relative mt-2.5 flex-1 overflow-hidden rounded-lg border border-slate-700 bg-[#050912]">
        {/* Top-Left Floating Search Bar (z-10) */}
        <form
          role="search"
          aria-label="Search map nodes or coordinates"
          onSubmit={(e) => {
            e.preventDefault();
            locateMatchingNodeOrCoords(mapSearch, true);
          }}
          className="absolute top-3 left-3 z-10 flex w-64 max-w-[calc(100%-6rem)] items-center gap-1 rounded-lg border border-slate-600 bg-slate-950/90 px-2 py-1 shadow-xl backdrop-blur"
        >
          <label htmlFor={mapSearchId} className="sr-only">
            Search node or coordinates
          </label>
          <input
            id={mapSearchId}
            type="search"
            value={mapSearch}
            onChange={(e) => {
              setMapSearch(e.target.value);
              locateMatchingNodeOrCoords(e.target.value, false);
            }}
            placeholder="Search node / coordinates..."
            className="w-full bg-transparent px-1.5 py-1 text-xs text-slate-50 placeholder:text-slate-300 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Locate node or coordinates on map"
            className="rounded bg-cyan-400 p-1 text-slate-950 hover:bg-cyan-300"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>

        {/* Top-Right Floating Drone-01 Live Recon HUD + Close/Reopen Toggle (z-10) */}
        {droneReconActive ? (
          <div
            role="region"
            aria-label="Live Drone-01 aerial recon feed"
            className="absolute top-3 right-3 z-10 w-56 overflow-hidden rounded-lg border border-red-500/70 bg-slate-950/95 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-800 bg-slate-900 px-2.5 py-1 text-[10px] font-bold">
              <span className="flex items-center gap-1.5 text-red-200">
                <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden="true" />
                LIVE DRONE-01 FEED {"//"} RECON
              </span>
              {onToggleDroneRecon && (
                <button
                  type="button"
                  aria-label="Close Drone-01 live feed overlay"
                  onClick={onToggleDroneRecon}
                  className="rounded p-0.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="relative h-20 bg-gradient-to-br from-slate-800 via-slate-900 to-cyan-950 p-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 200 70"
                className="h-full w-full rounded border border-slate-700/80"
              >
                <rect width="200" height="70" fill="#0e1c26" />
                <path
                  d="M 0 42 Q 65 28 130 40 T 200 32 L 200 70 L 0 70 Z"
                  fill="#183850"
                />
                <line x1="25" y1="36" x2="175" y2="36" stroke="#94a3b8" strokeWidth="3" />
                <circle
                  cx="100"
                  cy="36"
                  r="16"
                  fill="none"
                  stroke="#38bdf8"
                  strokeDasharray="3 2"
                />
                <path
                  d="M 94 36 L 106 36 M 100 30 L 100 42"
                  stroke="#38bdf8"
                  strokeWidth="1.2"
                />
              </svg>
              <span className="absolute top-3 right-3 rounded bg-red-700/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                FLIR ACTIVE
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-900 px-2.5 py-1 font-mono text-[10px] text-cyan-200">
              <span>ALT: 120m</span>
              <span>HD 4K</span>
              <span>BAT: 82%</span>
            </div>
          </div>
        ) : (
          onToggleDroneRecon && (
            <button
              type="button"
              aria-label="Reopen Drone-01 live recon feed"
              onClick={onToggleDroneRecon}
              className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-lg border border-purple-400/70 bg-slate-950/90 px-2.5 py-1.5 text-[11px] font-bold text-purple-100 shadow-lg hover:bg-purple-950"
            >
              <Radio className="h-3.5 w-3.5 text-purple-300" aria-hidden="true" />
              Reopen Drone-01 Feed
            </button>
          )
        )}

        {/* Bottom-Left Floating Legend Bar (z-10) */}
        <ul
          aria-label="Map symbol legend"
          className="absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-3 rounded-lg border border-slate-700 bg-slate-950/90 px-3 py-1.5 text-[11px] text-slate-100 shadow-lg backdrop-blur"
        >
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" aria-hidden="true" />
            Supplier Hub
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-500" aria-hidden="true" />
            En-Route Vehicle
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden="true" />
            Flood Polygon
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-cyan-400" aria-hidden="true" />
            Safe Detour
          </li>
          {droneReconActive && (
            <li className="inline-flex items-center gap-1.5 text-purple-200">
              <span className="h-0.5 w-4 border-b-2 border-dashed border-purple-400" aria-hidden="true" />
              Drone Corridor
            </li>
          )}
        </ul>

        {/* Bottom-Right Floating Compass / Zoom / Reset Controls (z-10) */}
        <div
          role="group"
          aria-label="Map zoom and orientation controls"
          className="absolute right-3 bottom-3 z-10 flex flex-col gap-1 rounded-lg border border-slate-700 bg-slate-950/95 p-1 shadow-xl"
        >
          <button
            type="button"
            aria-label="Reset compass orientation and center map"
            onClick={handleResetMapView}
            className="rounded p-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Compass className="mx-auto h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Zoom in map"
            onClick={handleZoomIn}
            className="rounded p-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Zoom out map"
            onClick={handleZoomOut}
            className="rounded p-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Reset map zoom and coordinates"
            onClick={handleResetMapView}
            className="rounded p-1.5 text-slate-200 hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Live Full-Bleed Dark-Mode Google Map OR Tactical Vector Fallback */}
        {usingGoogleMapsLive ? (
          <div
            ref={mapContainerRef}
            role="region"
            className="h-[500px] min-h-[470px] w-full bg-[#050912]"
            aria-label="Google Maps dark-mode live hazard and dispatch canvas"
          />
        ) : (
          <svg
            role="img"
            aria-label="Satellite tactical disaster logistics map displaying red flood inundation polygons, roadblocks, green supplier hubs, blue fleet vehicles, and cyan detour corridors"
            viewBox={viewBox}
            className="h-[500px] min-h-[470px] w-full select-none"
          >
            <defs>
              <pattern
                id="sector-grid"
                width="44"
                height="44"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 44 0 L 0 0 0 44"
                  fill="none"
                  stroke="#1c2a3a"
                  strokeWidth="0.7"
                />
              </pattern>
              <marker
                id="detour-arrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="5"
                markerHeight="5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#22d3ee" />
              </marker>
            </defs>

            <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill={mapSurfacePalette.bg} />
            <rect width={SVG_WIDTH} height={SVG_HEIGHT} fill="url(#sector-grid)" />

            <g fill={mapSurfacePalette.block} opacity="0.82">
              <rect x="45" y="55" width="130" height="82" rx="6" />
              <rect x="200" y="48" width="150" height="70" rx="6" />
              <rect x="405" y="65" width="160" height="90" rx="6" />
              <rect x="595" y="85" width="130" height="100" rx="6" />
              <rect x="65" y="295" width="145" height="95" rx="6" />
              <rect x="520" y="305" width="175" height="95" rx="6" />
            </g>

            <path
              d="M 10 215 Q 160 165 280 235 T 510 225 T 770 285"
              fill="none"
              stroke={mapSurfacePalette.river}
              strokeWidth="26"
              strokeLinecap="round"
            />
            <path
              d="M 10 215 Q 160 165 280 235 T 510 225 T 770 285"
              fill="none"
              stroke="#24537a"
              strokeWidth="2"
              strokeDasharray="8 6"
            />

            <g stroke={mapSurfacePalette.road} strokeWidth="2.5">
              <line x1="20" y1="120" x2="760" y2="140" />
              <line x1="40" y1="360" x2="740" y2="330" />
              <line x1="220" y1="20" x2="255" y2="480" />
              <line x1="510" y1="20" x2="480" y2="480" />
            </g>
            {liveTraffic && (
              <g stroke="#10b981" strokeOpacity="0.45" strokeWidth="2">
                <line x1="20" y1="120" x2="290" y2="127" />
                <line x1="510" y1="133" x2="760" y2="140" />
                <line x1="40" y1="360" x2="310" y2="348" />
              </g>
            )}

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
                      fill={
                        isCritical
                          ? "rgba(239, 68, 68, 0.3)"
                          : "rgba(245, 158, 11, 0.24)"
                      }
                      stroke={isCritical ? "#ef4444" : "#f59e0b"}
                      strokeWidth="2.2"
                      strokeDasharray={
                        feed.confidenceScore < 0.75 ? "6 4" : undefined
                      }
                    />
                    <rect
                      x={labelPos.x + 4}
                      y={labelPos.y - 20}
                      width={Math.min(205, feed.title.length * 6.5 + 14)}
                      height="17"
                      rx="4"
                      fill="rgba(69, 10, 10, 0.9)"
                      stroke="#f87171"
                      strokeWidth="0.8"
                    />
                    <text
                      x={labelPos.x + 10}
                      y={labelPos.y - 8}
                      fill="#fecaca"
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      {feed.title.slice(0, 30)}
                    </text>
                  </g>
                );
              })}

            {showHazards &&
              roadClosures.map((closure) => {
                const pt = projectCoord(closure.coordinates);
                return (
                  <g key={closure.id} transform={`translate(${pt.x}, ${pt.y})`}>
                    <polygon
                      points="0,-11 10,8 -10,8"
                      fill="#b91c1c"
                      stroke="#fef2f2"
                      strokeWidth="1.6"
                    />
                    <text
                      x="0"
                      y="5"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      !
                    </text>
                    <rect
                      x="13"
                      y="-9"
                      width="118"
                      height="17"
                      rx="3"
                      fill="rgba(15, 23, 42, 0.9)"
                      stroke="#ef4444"
                      strokeWidth="0.8"
                    />
                    <text x="17" y="3" fill="#fecaca" fontSize="9" fontWeight="bold">
                      {closure.name.slice(0, 20)}
                    </text>
                  </g>
                );
              })}

            {droneReconActive && (
              <g>
                <polyline
                  points={buildPoints(DRONE_CORRIDOR_PATH)}
                  fill="none"
                  stroke="#a855f7"
                  strokeWidth="2.2"
                  strokeDasharray="6 4"
                />
                {(() => {
                  const dp = projectCoord(DRONE_RECON_POSITION);
                  return (
                    <g transform={`translate(${dp.x}, ${dp.y})`}>
                      <polygon
                        points="0,0 42,48 -38,56"
                        fill="rgba(168, 85, 247, 0.24)"
                        stroke="#d8b4fe"
                        strokeWidth="1"
                      />
                      <circle
                        r="9"
                        fill="#7e22ce"
                        stroke="#f3e8ff"
                        strokeWidth="2"
                      />
                      <text
                        y="3"
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="8.5"
                        fontWeight="bold"
                      >
                        D1
                      </text>
                      <rect
                        x="12"
                        y="-10"
                        width="110"
                        height="18"
                        rx="4"
                        fill="rgba(15, 23, 42, 0.92)"
                        stroke="#a855f7"
                        strokeWidth="0.8"
                      />
                      <text
                        x="18"
                        y="2"
                        fill="#e9d5ff"
                        fontSize="9"
                        fontWeight="bold"
                      >
                        DRONE-01 RECON
                      </text>
                    </g>
                  );
                })()}
              </g>
            )}

            {showRoutes &&
              requests.map((req) => {
                const isSelected = req.id === selectedRequestId;
                const direct = req.routeWaypoints;
                const detour = req.detourWaypoints;
                const dest = projectCoord(req.destination);
                const matchesSearch =
                  searchLower &&
                  `${req.id} ${req.title} ${req.recipientName}`
                    .toLowerCase()
                    .includes(searchLower);
                const hasDetour =
                  detour &&
                  detour.length >= 2 &&
                  req.avoidedHazards &&
                  req.avoidedHazards.length > 0;

                return (
                  <g key={`route-${req.id}`}>
                    {hasDetour && direct && direct.length >= 2 && (
                      <polyline
                        points={buildPoints(direct)}
                        fill="none"
                        stroke="#f87171"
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
                          stroke="#0ea5e9"
                          strokeOpacity="0.28"
                          strokeWidth={isSelected || matchesSearch ? 9 : 6}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        <polyline
                          points={buildPoints(detour)}
                          fill="none"
                          stroke={
                            isSelected || matchesSearch ? "#38bdf8" : "#22d3ee"
                          }
                          strokeOpacity={isSelected || matchesSearch ? 1 : 0.85}
                          strokeWidth={isSelected || matchesSearch ? 3.5 : 2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          markerEnd="url(#detour-arrow)"
                        />
                      </>
                    )}
                    <circle
                      cx={dest.x}
                      cy={dest.y}
                      r={isSelected || matchesSearch ? 7.5 : 5.5}
                      fill={req.priorityRank === 1 ? "#ef4444" : "#a855f7"}
                      stroke="#ffffff"
                      strokeWidth="1.8"
                    />
                    <text
                      x={dest.x + 10}
                      y={dest.y + 4}
                      fill="#f8fafc"
                      fontSize="10"
                      fontWeight={isSelected ? "bold" : "600"}
                    >
                      {req.id}: {req.recipientName.slice(0, 18)}
                    </text>
                  </g>
                );
              })}

            {showSuppliers &&
              suppliers.map((sup) => {
                const pt = projectCoord(sup.coordinates);
                const matchesSearch =
                  searchLower &&
                  `${sup.id} ${sup.name}`.toLowerCase().includes(searchLower);
                return (
                  <g key={sup.id} transform={`translate(${pt.x}, ${pt.y})`}>
                    <circle
                      r={matchesSearch ? 15 : 12}
                      fill="rgba(16, 185, 129, 0.28)"
                    />
                    <rect
                      x="-9"
                      y="-9"
                      width="18"
                      height="18"
                      rx="5"
                      fill="#10b981"
                      stroke="#ecfdf5"
                      strokeWidth="1.8"
                    />
                    <text
                      x="0"
                      y="3.5"
                      textAnchor="middle"
                      fill="#022c22"
                      fontSize="9.5"
                      fontWeight="bold"
                    >
                      H
                    </text>
                    <rect
                      x="12"
                      y="-8"
                      width="72"
                      height="15"
                      rx="3"
                      fill="rgba(2, 44, 34, 0.9)"
                      stroke="#34d399"
                      strokeWidth="0.7"
                    />
                    <text x="16" y="3" fill="#a7f3d0" fontSize="9" fontWeight="bold">
                      {sup.id}
                    </text>
                  </g>
                );
              })}

            {showVehicles &&
              vehicles.map((veh) => {
                const pt = projectCoord(veh.coordinates);
                const isLowConf = veh.confidenceScore < 0.75;
                return (
                  <g key={veh.id} transform={`translate(${pt.x}, ${pt.y})`}>
                    <circle
                      r="9"
                      fill={isLowConf ? "#d97706" : "#2563eb"}
                      stroke="#eff6ff"
                      strokeWidth="1.8"
                    />
                    <text
                      x="0"
                      y="3"
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize="8.5"
                      fontWeight="bold"
                    >
                      T
                    </text>
                    <rect
                      x="11"
                      y="-14"
                      width={Math.min(115, veh.callsign.length * 5.8 + 10)}
                      height="14"
                      rx="3"
                      fill="rgba(15, 23, 42, 0.9)"
                      stroke={isLowConf ? "#fbbf24" : "#60a5fa"}
                      strokeWidth="0.7"
                    />
                    <text
                      x="15"
                      y="-4"
                      fill={isLowConf ? "#fde68a" : "#bfdbfe"}
                      fontSize="8.5"
                      fontWeight="bold"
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
                    <circle
                      r="11"
                      fill="rgba(34, 211, 238, 0.25)"
                      stroke="#22d3ee"
                      strokeWidth="2"
                    />
                    <circle r="4" fill="#22d3ee" />
                  </g>
                );
              })()}
          </svg>
        )}
      </div>

      {/* Quick node inspector & coordinates table toggle */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {weatherFeeds.map((feed) => (
            <button
              key={feed.id}
              type="button"
              onClick={() => {
                const center = getPolygonCentroid(feed.polygon);
                if (usingGoogleMapsLive && mapInstanceRef.current) {
                  mapInstanceRef.current.panTo(center);
                }
                const freshness = evaluateFreshness(
                  feed.timestamp,
                  feed.confidenceScore,
                );
                setSelectedEntity({
                  kind: "HAZARD",
                  title: feed.title,
                  subtitle: `${feed.hazardType.toUpperCase()} • ${feed.severity} • Confidence ${Math.round(feed.confidenceScore * 100)}%`,
                  details: `Freshness: ${freshness.status} | Source: ${feed.source}`,
                });
              }}
              className="inline-flex items-center gap-1 rounded border border-red-500/50 bg-red-950/60 px-2 py-0.5 text-[11px] font-semibold text-red-100 hover:bg-red-900/70"
            >
              <AlertOctagon className="h-3 w-3" aria-hidden="true" />
              {feed.id}
            </button>
          ))}
          {suppliers.map((sup) => (
            <button
              key={sup.id}
              type="button"
              onClick={() => {
                if (usingGoogleMapsLive && mapInstanceRef.current) {
                  mapInstanceRef.current.panTo(sup.coordinates);
                }
                setSelectedEntity({
                  kind: "SUPPLIER",
                  title: sup.name,
                  subtitle: `${sup.region} • ${sup.exactCoordinatesDisplay}`,
                  details: `Manager: ${sup.managerName} | Contact: ${sup.contactPhone}`,
                });
              }}
              className="inline-flex items-center gap-1 rounded border border-emerald-500/50 bg-emerald-950/60 px-2 py-0.5 text-[11px] font-semibold text-emerald-100 hover:bg-emerald-900/70"
            >
              <Warehouse className="h-3 w-3" aria-hidden="true" />
              {sup.id}
            </button>
          ))}
          {requests.slice(0, 3).map((req) => (
            <button
              key={req.id}
              type="button"
              onClick={() => {
                onSelectRequest?.(req.id);
                if (usingGoogleMapsLive && mapInstanceRef.current) {
                  mapInstanceRef.current.panTo(req.destination);
                }
                setSelectedEntity({
                  kind: "REQUEST",
                  title: `${req.id}: ${req.title}`,
                  subtitle: `${req.recipientName} (${req.status})`,
                  details: `Avoided Hazards: ${req.avoidedHazards?.join(", ") || "None"} | ETA: ${req.etaMinutes ?? "--"}m`,
                });
              }}
              className="inline-flex items-center gap-1 rounded border border-cyan-500/50 bg-cyan-950/60 px-2 py-0.5 text-[11px] font-semibold text-cyan-100 hover:bg-cyan-900/70"
            >
              <Navigation className="h-3 w-3" aria-hidden="true" />
              {req.id}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-expanded={showCoordsTable}
          onClick={() => setShowCoordsTable((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-100 hover:bg-slate-700"
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          {showCoordsTable ? "Hide Sector Table" : "Inspect Sector Table"}
        </button>
      </div>

      {selectedEntity && (
        <div
          role="status"
          className="mt-2 rounded-lg border border-cyan-500/40 bg-slate-950/90 p-2.5 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-cyan-300">
              [{selectedEntity.kind}] {selectedEntity.title}
            </span>
            <button
              type="button"
              onClick={() => setSelectedEntity(null)}
              className="text-slate-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-0.5 text-slate-200">{selectedEntity.subtitle}</p>
          <p className="mt-0.5 text-slate-300">{selectedEntity.details}</p>
        </div>
      )}

      {showCoordsTable && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Accessible sector telemetry coordinates"
          className="mt-2.5 max-h-44 overflow-auto rounded-lg border border-slate-700 bg-slate-950"
        >
          <table className="w-full text-left text-xs text-slate-200">
            <caption className="sr-only">
              Active Fleet and Regional Warehouse Coordinates
            </caption>
            <thead className="bg-slate-800 text-slate-100">
              <tr>
                <th scope="col" className="px-3 py-2">Unit / Hub</th>
                <th scope="col" className="px-3 py-2">Type</th>
                <th scope="col" className="px-3 py-2">Coordinates</th>
                <th scope="col" className="px-3 py-2">Status / Precision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="px-3 py-1.5 font-medium text-emerald-300">
                    {s.name}
                  </th>
                  <td className="px-3 py-1.5">Supplier Hub</td>
                  <td className="px-3 py-1.5 font-mono">{s.exactCoordinatesDisplay}</td>
                  <td className="px-3 py-1.5">{s.coordinatesPrecision}</td>
                </tr>
              ))}
              {vehicles.map((v) => (
                <tr key={v.id}>
                  <th scope="row" className="px-3 py-1.5 font-medium text-sky-300">
                    <span className="inline-flex items-center gap-1">
                      <Truck className="h-3 w-3" aria-hidden="true" />
                      {v.callsign}
                    </span>
                  </th>
                  <td className="px-3 py-1.5">{v.clearanceType}</td>
                  <td className="px-3 py-1.5 font-mono">
                    {v.coordinates.lat.toFixed(4)}, {v.coordinates.lng.toFixed(4)}
                  </td>
                  <td className="px-3 py-1.5">
                    {v.readiness} ({Math.round(v.confidenceScore * 100)}%)
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
