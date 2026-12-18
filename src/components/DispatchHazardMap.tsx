"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertOctagon,
  Compass,
  Eye,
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
  resolveGoogleMapsMapId,
  type LoadedGoogleMapsLibraries,
} from "@/lib/googleMapsLoader";
import type {
  Coordinates,
  ReliefRequest,
  RoadClosure,
  SupplierWarehouse,
  VehicleTelemetry,
  WeatherHazardFeed,
} from "@/schemas/logistics";
import {
  BENGALURU_HOMES_CENTER,
  BENGALURU_HOMES_ZOOM,
  DRONE_CORRIDOR_INDIA,
  DRONE_RECON_INDIA,
  INDIA_ALL_CENTER,
  INDIA_ALL_ZOOM,
  IndiaMapCanvas,
  KARNATAKA_STATE_CENTER,
  KARNATAKA_STATE_ZOOM,
  mapToIndiaCoords,
  type MapDisplayMode,
} from "./IndiaMapCanvas";

interface DispatchHazardMapProps {
  weatherFeeds: readonly WeatherHazardFeed[];
  suppliers: readonly SupplierWarehouse[];
  vehicles: readonly VehicleTelemetry[];
  requests: readonly ReliefRequest[];
  selectedRequestId: string | null;
  droneReconActive: boolean;
  runtimeMapsKey?: string;
  runtimeMapId?: string;
  onOpenKeyModal?: () => void;
  onToggleDroneRecon?: () => void;
  onSelectRequest?: (requestId: string) => void;
}

const GOOGLE_DEFAULT_CENTER: Coordinates = { lat: 29.72, lng: -95.28 };
const GOOGLE_DEFAULT_ZOOM = 10;

const INDIA_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  lat: number;
  lng: number;
  zoom: number;
}> = [
  { id: "india", label: "All India", lat: INDIA_ALL_CENTER.lat, lng: INDIA_ALL_CENTER.lng, zoom: INDIA_ALL_ZOOM },
  { id: "karnataka", label: "Karnataka", lat: KARNATAKA_STATE_CENTER.lat, lng: KARNATAKA_STATE_CENTER.lng, zoom: KARNATAKA_STATE_ZOOM },
  { id: "bengaluru", label: "Bengaluru Homes", lat: BENGALURU_HOMES_CENTER.lat, lng: BENGALURU_HOMES_CENTER.lng, zoom: BENGALURU_HOMES_ZOOM },
  { id: "mysuru", label: "Mysuru", lat: 12.2958, lng: 76.6394, zoom: 16.0 },
  { id: "mangaluru", label: "Mangaluru", lat: 12.9141, lng: 74.856, zoom: 16.0 },
  { id: "mumbai", label: "Mumbai", lat: 19.076, lng: 72.8777, zoom: 16.0 },
  { id: "delhi", label: "New Delhi", lat: 28.6139, lng: 77.209, zoom: 16.0 },
  { id: "hyderabad", label: "Hyderabad", lat: 17.385, lng: 78.4867, zoom: 16.0 },
];

function getPolygonCentroid(coords: readonly Coordinates[]): Coordinates {
  if (coords.length === 0) return GOOGLE_DEFAULT_CENTER;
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
  accentColor: string = "#0284c7",
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.style.background = "#ffffff";
  wrapper.style.color = "#0f172a";
  wrapper.style.padding = "8px 10px";
  wrapper.style.borderRadius = "8px";
  wrapper.style.borderLeft = `3px solid ${accentColor}`;
  wrapper.style.fontFamily = "ui-sans-serif, system-ui, sans-serif";
  wrapper.style.maxWidth = "250px";

  const heading = document.createElement("p");
  heading.textContent = title;
  heading.style.margin = "0 0 4px 0";
  heading.style.fontSize = "12px";
  heading.style.fontWeight = "700";
  heading.style.color = "#0f172a";
  wrapper.appendChild(heading);

  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    p.style.margin = "2px 0";
    p.style.fontSize = "11px";
    p.style.color = "#475569";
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
 * Interactive Dispatch & Hazard Map featuring a real street/home-detail India map
 * (Streets, Satellite, Terrain, live India geocoding, zoom 4.2x–18.5x) plus
 * optional Google Maps Platform upgrade.
 */
export function DispatchHazardMap({
  weatherFeeds,
  suppliers,
  vehicles,
  requests,
  selectedRequestId,
  droneReconActive,
  runtimeMapsKey,
  runtimeMapId,
  onOpenKeyModal: _onOpenKeyModal,
  onToggleDroneRecon,
  onSelectRequest,
}: DispatchHazardMapProps): React.ReactElement {
  const mapsApiKey = resolveGoogleMapsApiKey(runtimeMapsKey);
  const googleMapsMapId = resolveGoogleMapsMapId(runtimeMapId);

  const headingId = useId();
  const mapSearchId = useId();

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
  const googleMapReady = Boolean(mapsApiKey) && loadedForKey === mapsApiKey;

  const [mapMode, setMapMode] = useState<MapDisplayMode>("roadmap");
  const [liveTraffic, setLiveTraffic] = useState(true);
  const [streetViewActive, setStreetViewActive] = useState(false);
  const [indiaCenter, setIndiaCenter] = useState<Coordinates>(BENGALURU_HOMES_CENTER);
  const [indiaZoom, setIndiaZoom] = useState<number>(BENGALURU_HOMES_ZOOM);
  const [activePresetId, setActivePresetId] = useState<string>("bengaluru");
  const [isSearchingPlace, setIsSearchingPlace] = useState(false);
  const [showHazards, setShowHazards] = useState(true);
  const [showSuppliers, setShowSuppliers] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [mapSearch, setMapSearch] = useState("");
  const [customPinCoord, setCustomPinCoord] = useState<Coordinates | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<SelectedMapEntity | null>(null);
  const [showCoordsTable, setShowCoordsTable] = useState(false);

  // Initialize persistent Light-Mode Google Map when a Google Maps API key is provided
  useEffect(() => {
    if (!mapsApiKey || !mapContainerRef.current) {
      mapInstanceRef.current = null;
      libsRef.current = null;
      trafficLayerRef.current = null;
      infoWindowRef.current = null;
      return;
    }

    let cancelled = false;

    async function initMap(): Promise<void> {
      try {
        const libs = await loadGoogleMapsLibraries(mapsApiKey, () => {
          if (!cancelled) {
            setGoogleAuthError(
              "Google Maps API key authentication failed. Showing default India map.",
            );
            setLoadedForKey(null);
          }
        });

        if (cancelled || !mapContainerRef.current) return;

        const map = new libs.mapsLib.Map(mapContainerRef.current, {
          center: GOOGLE_DEFAULT_CENTER,
          zoom: GOOGLE_DEFAULT_ZOOM,
          mapId: googleMapsMapId,
          mapTypeId: mapMode,
          colorScheme: libs.coreLib.ColorScheme.LIGHT,
          gestureHandling: "greedy",
          disableDefaultUI: true,
          zoomControl: false,
          streetViewControl: true,
          mapTypeControl: false,
          fullscreenControl: false,
          backgroundColor: "#f8fafc",
        });

        const panorama = map.getStreetView();
        panorama.addListener("visible_changed", () => {
          if (!cancelled) {
            setStreetViewActive(panorama.getVisible());
          }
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
            "Unable to load Google Maps Platform script. Showing default India map.",
          );
          setLoadedForKey(null);
        }
      }
    }

    void initMap();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapsApiKey, googleMapsMapId]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const trafficLayer = trafficLayerRef.current;
    if (!map || !googleMapReady) return;
    map.setMapTypeId(mapMode);
    trafficLayer?.setMap(liveTraffic ? map : null);
  }, [mapMode, liveTraffic, googleMapReady]);

  useEffect(() => {
    if (!selectedRequestId) return;
    const req = requests.find((r) => r.id === selectedRequestId);
    if (!req) return;
    if (googleMapReady && mapInstanceRef.current) {
      mapInstanceRef.current.panTo(req.destination);
    }
  }, [selectedRequestId, requests, googleMapReady]);

  // Sync Google Maps Overlays when Google Maps is active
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
    ): void => {
      if (!infoWindow) return;
      infoWindow.setContent(createInfoWindowDom(title, lines, accent));
      if (!anchor) infoWindow.setPosition(position);
      infoWindow.open({ map, ...(anchor ? { anchor } : {}) });
    };

    if (showHazards) {
      for (const feed of weatherFeeds) {
        const isCritical = feed.severity === "CRITICAL";
        const strokeColor = isCritical ? "#e11d48" : "#d97706";
        const freshness = evaluateFreshness(feed.timestamp, feed.confidenceScore);
        const centroid = getPolygonCentroid(feed.polygon);

        const polygon = new libs.mapsLib.Polygon({
          paths: feed.polygon,
          strokeColor,
          strokeOpacity: 0.95,
          strokeWeight: 2.2,
          fillColor: strokeColor,
          fillOpacity: isCritical ? 0.24 : 0.18,
          map,
        });

        polygon.addListener("click", (evt) => {
          const pos = evt.latLng
            ? { lat: evt.latLng.lat(), lng: evt.latLng.lng() }
            : centroid;
          openInfo(
            pos,
            `${feed.title} (${feed.severity})`,
            [
              `Type: ${feed.hazardType.toUpperCase()} · Source: ${feed.source}`,
              `Confidence: ${Math.round(feed.confidenceScore * 100)}% · Freshness: ${freshness.status}`,
            ],
            strokeColor,
          );
        });

        nextPolygons.push(polygon);

        for (const closure of feed.roadClosures) {
          const pin = document.createElement("div");
          pin.className =
            "rounded border border-white bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-md cursor-pointer";
          pin.textContent = `! ${closure.name.slice(0, 18)}`;
          nextMarkers.push(
            new libs.markerLib.AdvancedMarkerElement({
              map,
              position: closure.coordinates,
              title: `Roadblock: ${closure.name}`,
              content: pin,
            }),
          );
        }
      }
    }

    if (showSuppliers) {
      for (const supplier of suppliers) {
        const badge = document.createElement("div");
        badge.className =
          "rounded-md border border-white bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-md cursor-pointer";
        badge.textContent = supplier.id;
        nextMarkers.push(
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: supplier.coordinates,
            title: `${supplier.name} (${supplier.region})`,
            content: badge,
          }),
        );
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
          ? "rounded-md border border-white bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950 shadow-md cursor-pointer"
          : "rounded-md border border-white bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-md cursor-pointer";
        badge.textContent = vehicle.callsign;
        nextMarkers.push(
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: vehicle.coordinates,
            title: `${vehicle.callsign} (${vehicle.readiness})`,
            content: badge,
          }),
        );
      }
    }

    if (showRoutes) {
      for (const req of requests) {
        const direct = req.routeWaypoints;
        const detour = req.detourWaypoints;
        const hasDetour =
          detour && detour.length >= 2 && req.avoidedHazards && req.avoidedHazards.length > 0;

        if (hasDetour && direct && direct.length >= 2) {
          nextPolylines.push(
            new libs.mapsLib.Polyline({
              path: direct,
              geodesic: true,
              strokeColor: "#e11d48",
              strokeOpacity: 0.5,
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
              strokeColor: req.id === selectedRequestId ? "#0284c7" : "#0ea5e9",
              strokeOpacity: req.id === selectedRequestId ? 1 : 0.88,
              strokeWeight: req.id === selectedRequestId ? 4.5 : 3.2,
              map,
            }),
          );
        }

        const destPin = document.createElement("div");
        destPin.className =
          req.priorityRank === 1
            ? "rounded-full border-2 border-white bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-md cursor-pointer"
            : "rounded-full border-2 border-white bg-violet-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-md cursor-pointer";
        destPin.textContent = req.id;
        nextMarkers.push(
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: req.destination,
            title: `${req.id}: ${req.recipientName}`,
            content: destPin,
          }),
        );
      }
    }

    if (droneReconActive) {
      nextPolylines.push(
        new libs.mapsLib.Polyline({
          path: [...DRONE_CORRIDOR_INDIA],
          geodesic: true,
          strokeOpacity: 0,
          icons: [
            {
              icon: {
                path: "M 0,-1 0,1",
                strokeOpacity: 0.95,
                strokeColor: "#7c3aed",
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
        "rounded-md border border-white bg-violet-700 px-2 py-0.5 text-[10px] font-bold text-white shadow-md cursor-pointer";
      dronePin.textContent = "DRONE-01";
      nextMarkers.push(
        new libs.markerLib.AdvancedMarkerElement({
          map,
          position: DRONE_RECON_INDIA,
          title: "DRONE-01 RECON (ALT 120m / FLIR ACTIVE)",
          content: dronePin,
        }),
      );
    }

    if (customPinCoord) {
      const searchPin = document.createElement("div");
      searchPin.className =
        "rounded-full border-2 border-white bg-sky-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-md";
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
  const searchLower = mapSearch.trim().toLowerCase();

  function panDefaultMap(coord: Coordinates, targetZoom?: number): void {
    const mapped = mapToIndiaCoords(coord);
    setIndiaCenter(mapped);
    if (targetZoom !== undefined) {
      setIndiaZoom(targetZoom);
    }
    setActivePresetId("");
  }

  function applyIndiaPreset(preset: (typeof INDIA_PRESETS)[number]): void {
    setActivePresetId(preset.id);
    setCustomPinCoord(null);
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.panTo({ lat: preset.lat, lng: preset.lng });
      mapInstanceRef.current.setZoom(Math.round(preset.zoom));
    } else {
      setIndiaCenter({ lat: preset.lat, lng: preset.lng });
      setIndiaZoom(preset.zoom);
    }
  }

  function selectHazardEntity(feed: WeatherHazardFeed): void {
    const center = getPolygonCentroid(feed.polygon);
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.panTo(center);
    } else {
      panDefaultMap(center, 15.6);
    }
    const freshness = evaluateFreshness(feed.timestamp, feed.confidenceScore);
    setSelectedEntity({
      kind: "HAZARD",
      title: feed.title,
      subtitle: `${feed.hazardType.toUpperCase()} · ${feed.severity} · Confidence ${Math.round(feed.confidenceScore * 100)}%`,
      details: `Freshness: ${freshness.status} | Source: ${feed.source}`,
    });
  }

  function selectClosureEntity(closure: RoadClosure & { hazardTitle: string }): void {
    if (!usingGoogleMapsLive) {
      panDefaultMap(closure.coordinates, 16.0);
    }
    setSelectedEntity({
      kind: "HAZARD",
      title: closure.name,
      subtitle: `Road Closure · ${closure.hazardTitle}`,
      details: closure.reason,
    });
  }

  function selectSupplierEntity(sup: SupplierWarehouse): void {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.panTo(sup.coordinates);
    } else {
      panDefaultMap(sup.coordinates, 16.0);
    }
    setSelectedEntity({
      kind: "SUPPLIER",
      title: sup.name,
      subtitle: `${sup.region} · ${sup.exactCoordinatesDisplay}`,
      details: `Manager: ${sup.managerName} | Contact: ${sup.contactPhone}`,
    });
  }

  function selectVehicleEntity(veh: VehicleTelemetry): void {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.panTo(veh.coordinates);
    } else {
      panDefaultMap(veh.coordinates, 16.0);
    }
    setSelectedEntity({
      kind: "VEHICLE",
      title: veh.callsign,
      subtitle: `${veh.clearanceType} · ${veh.readiness}`,
      details: `Fuel: ${veh.fuelPct}% | Confidence: ${Math.round(veh.confidenceScore * 100)}%`,
    });
  }

  function selectRequestEntity(reqId: string): void {
    onSelectRequest?.(reqId);
    const req = requests.find((r) => r.id === reqId);
    if (!req) return;
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.panTo(req.destination);
    } else {
      panDefaultMap(req.destination, 15.8);
    }
    setSelectedEntity({
      kind: "REQUEST",
      title: `${req.id}: ${req.title}`,
      subtitle: `${req.recipientName} (${req.status})`,
      details: `Avoided Hazards: ${req.avoidedHazards?.join(", ") || "None"} | ETA: ${req.etaMinutes ?? "--"} min`,
    });
  }

  function handleZoomIn(): void {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      const curr = mapInstanceRef.current.getZoom() ?? GOOGLE_DEFAULT_ZOOM;
      mapInstanceRef.current.setZoom(Math.min(18, curr + 1));
    } else {
      setIndiaZoom((z) => Math.min(18.5, Math.round((z + 1.1) * 100) / 100));
    }
  }

  function handleZoomOut(): void {
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      const curr = mapInstanceRef.current.getZoom() ?? GOOGLE_DEFAULT_ZOOM;
      mapInstanceRef.current.setZoom(Math.max(4, curr - 1));
    } else {
      setIndiaZoom((z) => Math.max(4.2, Math.round((z - 1.1) * 100) / 100));
    }
  }

  function handleResetMapView(): void {
    setCustomPinCoord(null);
    if (usingGoogleMapsLive && mapInstanceRef.current) {
      mapInstanceRef.current.setCenter(GOOGLE_DEFAULT_CENTER);
      mapInstanceRef.current.setZoom(GOOGLE_DEFAULT_ZOOM);
      mapInstanceRef.current.getStreetView().setVisible(false);
    } else {
      setIndiaCenter(BENGALURU_HOMES_CENTER);
      setIndiaZoom(BENGALURU_HOMES_ZOOM);
      setActivePresetId("bengaluru");
    }
  }

  function handleToggleStreetView(): void {
    if (!usingGoogleMapsLive || !mapInstanceRef.current) {
      _onOpenKeyModal?.();
      return;
    }
    const panorama = mapInstanceRef.current.getStreetView();
    const nextVisible = !panorama.getVisible();
    if (nextVisible) {
      const targetReq = requests.find((r) => r.id === selectedRequestId);
      panorama.setPosition(targetReq?.destination ?? GOOGLE_DEFAULT_CENTER);
    }
    panorama.setVisible(nextVisible);
    setStreetViewActive(nextVisible);
  }

  function locateMatchingNodeOrCoords(rawValue: string, jumpZoom: boolean): boolean {
    const trimmed = rawValue.trim();
    if (!trimmed) {
      setCustomPinCoord(null);
      return false;
    }

    const parsedCoords = parseLatLngSearch(trimmed);
    if (parsedCoords) {
      setCustomPinCoord(parsedCoords);
      if (usingGoogleMapsLive && mapInstanceRef.current) {
        mapInstanceRef.current.panTo(parsedCoords);
        if (jumpZoom) mapInstanceRef.current.setZoom(16);
      } else {
        panDefaultMap(parsedCoords, jumpZoom ? 16.5 : undefined);
      }
      setSelectedEntity({
        kind: "COORDINATE",
        title: `Coordinates ${parsedCoords.lat.toFixed(4)}, ${parsedCoords.lng.toFixed(4)}`,
        subtitle: "Direct GPS Focus Target",
        details: "Centered map view on specified coordinates.",
      });
      return true;
    }

    setCustomPinCoord(null);
    const q = trimmed.toLowerCase();

    const matchedPreset = INDIA_PRESETS.find((p) => p.label.toLowerCase().includes(q));
    if (matchedPreset && !usingGoogleMapsLive) {
      applyIndiaPreset(matchedPreset);
      setCustomPinCoord({ lat: matchedPreset.lat, lng: matchedPreset.lng });
      return true;
    }

    const matchedReq = requests.find((r) =>
      `${r.id} ${r.title} ${r.recipientName} ${r.destinationLabel}`
        .toLowerCase()
        .includes(q),
    );
    if (matchedReq) {
      selectRequestEntity(matchedReq.id);
      if (usingGoogleMapsLive && mapInstanceRef.current && jumpZoom) {
        mapInstanceRef.current.setZoom(15);
      } else if (!usingGoogleMapsLive && jumpZoom) {
        setIndiaZoom(16.2);
      }
      return true;
    }

    const matchedSup = suppliers.find((s) =>
      `${s.id} ${s.name} ${s.region}`.toLowerCase().includes(q),
    );
    if (matchedSup) {
      selectSupplierEntity(matchedSup);
      if (usingGoogleMapsLive && mapInstanceRef.current && jumpZoom) {
        mapInstanceRef.current.setZoom(15);
      } else if (!usingGoogleMapsLive && jumpZoom) {
        setIndiaZoom(16.2);
      }
      return true;
    }

    const matchedVeh = vehicles.find((v) =>
      `${v.id} ${v.callsign} ${v.clearanceType}`.toLowerCase().includes(q),
    );
    if (matchedVeh) {
      selectVehicleEntity(matchedVeh);
      if (usingGoogleMapsLive && mapInstanceRef.current && jumpZoom) {
        mapInstanceRef.current.setZoom(15);
      } else if (!usingGoogleMapsLive && jumpZoom) {
        setIndiaZoom(16.2);
      }
      return true;
    }

    return false;
  }

  async function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    const matchedLocally = locateMatchingNodeOrCoords(mapSearch, true);
    const query = mapSearch.trim();
    if (matchedLocally || !query || usingGoogleMapsLive) return;

    setIsSearchingPlace(true);
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&countrycodes=in&limit=1&q=${encodeURIComponent(query)}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const results = (await res.json()) as Array<{
        lat: string;
        lon: string;
        display_name: string;
      }>;
      const first = results[0];
      if (!first) return;
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const target = { lat, lng };
      setCustomPinCoord(target);
      setIndiaCenter(target);
      setIndiaZoom(16.4);
      setActivePresetId("");
      setSelectedEntity({
        kind: "COORDINATE",
        title: first.display_name.split(",")[0] ?? query,
        subtitle: `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`,
        details: first.display_name,
      });
    } catch {
      // Ignore network errors cleanly
    } finally {
      setIsSearchingPlace(false);
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
    >
      {/* Tidy Map Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div>
          <h2 id={headingId} className="text-sm font-bold text-slate-900">
            Interactive Dispatch &amp; Hazard Map
          </h2>
          <p className="text-xs text-slate-500">
            {usingGoogleMapsLive
              ? "Google Maps Live · Drag to pan or click any pin"
              : "India Real Street & Satellite Map · Scroll or double-click to see homes"}
          </p>
        </div>

        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
            usingGoogleMapsLive && googleMapReady
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-sky-200 bg-sky-50 text-sky-800"
          }`}
        >
          {usingGoogleMapsLive && googleMapReady
            ? "Google Maps Live"
            : "India · Live Map"}
        </span>
      </div>

      {googleAuthError && (
        <p
          role="alert"
          className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-900"
        >
          {googleAuthError}
        </p>
      )}

      {/* India & City Quick-Jump Bar */}
      {!usingGoogleMapsLive && (
        <div
          className="mt-2.5 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Quick jump to India regions and cities"
        >
          {INDIA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyIndiaPreset(preset)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                activePresetId === preset.id
                  ? "border-sky-300 bg-sky-50 text-sky-800"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {/* Single Tidy Mode & Layer Toolbar */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
          role="group"
          aria-label="Map view modes"
        >
          <button
            type="button"
            aria-pressed={mapMode === "roadmap"}
            onClick={() => setMapMode("roadmap")}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              mapMode === "roadmap"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            Streets &amp; Homes
          </button>
          <button
            type="button"
            aria-pressed={mapMode === "hybrid"}
            onClick={() => setMapMode("hybrid")}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              mapMode === "hybrid"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Satellite className="h-3.5 w-3.5" aria-hidden="true" />
            Satellite
          </button>
          <button
            type="button"
            aria-pressed={mapMode === "terrain"}
            onClick={() => setMapMode("terrain")}
            className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              mapMode === "terrain"
                ? "bg-white text-sky-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            Terrain
          </button>
          <button
            type="button"
            aria-pressed={liveTraffic}
            onClick={() => setLiveTraffic((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              liveTraffic
                ? "bg-emerald-50 text-emerald-800"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Activity className="h-3.5 w-3.5" aria-hidden="true" />
            Corridors
          </button>
          {usingGoogleMapsLive && (
            <button
              type="button"
              aria-pressed={streetViewActive}
              onClick={handleToggleStreetView}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                streetViewActive
                  ? "bg-violet-50 text-violet-800"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Street View
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Map layer toggles">
          <button
            type="button"
            aria-pressed={showHazards}
            onClick={() => setShowHazards((v) => !v)}
            className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
              showHazards
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            Hazards
          </button>
          <button
            type="button"
            aria-pressed={showSuppliers}
            onClick={() => setShowSuppliers((v) => !v)}
            className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
              showSuppliers
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            Hubs
          </button>
          <button
            type="button"
            aria-pressed={showVehicles}
            onClick={() => setShowVehicles((v) => !v)}
            className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
              showVehicles
                ? "border-blue-200 bg-blue-50 text-blue-800"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            Fleet
          </button>
          <button
            type="button"
            aria-pressed={showRoutes}
            onClick={() => setShowRoutes((v) => !v)}
            className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
              showRoutes
                ? "border-sky-200 bg-sky-50 text-sky-800"
                : "border-slate-200 bg-white text-slate-500"
            }`}
          >
            Detours
          </button>
        </div>
      </div>

      {/* Map Viewport */}
      <div className="relative mt-3 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
        {/* Top-Left Search Bar */}
        <form
          role="search"
          aria-label="Search map nodes or coordinates"
          onSubmit={(e) => void handleSearchSubmit(e)}
          className="absolute top-3 left-3 z-10 flex w-64 max-w-[calc(100%-6rem)] items-center gap-1 rounded-xl border border-slate-200 bg-white/95 px-2.5 py-1 shadow-md backdrop-blur-md"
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
            placeholder="Search any street, city in India..."
            className="w-full bg-transparent px-1 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={isSearchingPlace}
            aria-label="Locate node or coordinates on map"
            className="rounded-lg bg-sky-600 p-1.5 text-white hover:bg-sky-700 disabled:opacity-60"
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </form>

        {/* Compact Top-Right Drone-01 Live Recon HUD */}
        {droneReconActive ? (
          <div
            role="region"
            aria-label="Live Drone-01 aerial recon feed"
            className="absolute top-3 right-3 z-10 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur-md"
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-rose-500" aria-hidden="true" />
                Drone-01 Feed
              </span>
              {onToggleDroneRecon && (
                <button
                  type="button"
                  aria-label="Close Drone-01 live feed overlay"
                  onClick={onToggleDroneRecon}
                  className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-800"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="relative h-14 bg-slate-900 p-1.5">
              <svg aria-hidden="true" viewBox="0 0 200 70" className="h-full w-full rounded border border-slate-700">
                <rect width="200" height="70" fill="#0e1c26" />
                <path d="M 0 42 Q 65 28 130 40 T 200 32 L 200 70 L 0 70 Z" fill="#183850" />
                <line x1="25" y1="36" x2="175" y2="36" stroke="#94a3b8" strokeWidth="3" />
                <circle cx="100" cy="36" r="16" fill="none" stroke="#38bdf8" strokeDasharray="3 2" />
                <path d="M 94 36 L 106 36 M 100 30 L 100 42" stroke="#38bdf8" strokeWidth="1.2" />
              </svg>
              <span className="absolute top-2 right-2 rounded bg-rose-600 px-1 py-0.5 font-mono text-[8px] font-bold text-white">
                FLIR
              </span>
            </div>
            <div className="flex items-center justify-between bg-slate-50 px-2.5 py-1 font-mono text-[10px] font-medium text-slate-700">
              <span>120m</span>
              <span>4K</span>
              <span>82%</span>
            </div>
          </div>
        ) : (
          onToggleDroneRecon && (
            <button
              type="button"
              aria-label="Reopen Drone-01 live recon feed"
              onClick={onToggleDroneRecon}
              className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-white/95 px-3 py-1.5 text-xs font-semibold text-violet-800 shadow-md backdrop-blur-md hover:bg-violet-50"
            >
              <Radio className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
              Reopen Drone-01 Feed
            </button>
          )
        )}

        {/* Bottom-Left Compact Legend */}
        <ul
          aria-label="Map symbol legend"
          className="absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-5rem)] flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-md backdrop-blur-md"
        >
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" aria-hidden="true" />
            Hub
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" aria-hidden="true" />
            Vehicle
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-600" aria-hidden="true" />
            Flood / Alert
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 bg-sky-600" aria-hidden="true" />
            Safe Detour
          </li>
          {droneReconActive && (
            <li className="inline-flex items-center gap-1.5 text-violet-800">
              <span className="h-0.5 w-4 border-b-2 border-dashed border-violet-600" aria-hidden="true" />
              Drone
            </li>
          )}
        </ul>

        {/* Bottom-Right Floating Zoom / Reset Controls */}
        <div
          role="group"
          aria-label="Map zoom and orientation controls"
          className="absolute right-3 bottom-3 z-10 flex flex-col gap-1 rounded-xl border border-slate-200 bg-white/95 p-1 shadow-md backdrop-blur-md"
        >
          <button
            type="button"
            aria-label="Reset compass orientation and center map"
            onClick={handleResetMapView}
            className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
          >
            <Compass className="mx-auto h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Zoom in map"
            onClick={handleZoomIn}
            className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Zoom out map"
            onClick={handleZoomOut}
            className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
          >
            <Minus className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="Reset map zoom and coordinates"
            onClick={handleResetMapView}
            className="rounded-lg p-1.5 text-slate-700 hover:bg-slate-100"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Map Canvas: Google Maps when key present, Real India Map by default */}
        {usingGoogleMapsLive ? (
          <div
            ref={mapContainerRef}
            role="region"
            className="h-[520px] min-h-[480px] w-full bg-slate-100"
            aria-label="Google Maps daylight live hazard and dispatch canvas"
          />
        ) : (
          <IndiaMapCanvas
            center={indiaCenter}
            zoom={indiaZoom}
            onCenterChange={(c) => {
              setIndiaCenter(c);
              setActivePresetId("");
            }}
            onZoomChange={(z) => {
              setIndiaZoom(z);
              setActivePresetId("");
            }}
            mapMode={mapMode}
            liveTraffic={liveTraffic}
            showHazards={showHazards}
            showSuppliers={showSuppliers}
            showVehicles={showVehicles}
            showRoutes={showRoutes}
            droneReconActive={droneReconActive}
            weatherFeeds={weatherFeeds}
            roadClosures={roadClosures}
            suppliers={suppliers}
            vehicles={vehicles}
            requests={requests}
            selectedRequestId={selectedRequestId}
            searchLower={searchLower}
            customPinCoord={customPinCoord}
            onSelectHazard={selectHazardEntity}
            onSelectClosure={selectClosureEntity}
            onSelectSupplier={selectSupplierEntity}
            onSelectVehicle={selectVehicleEntity}
            onSelectRequest={selectRequestEntity}
          />
        )}
      </div>

      {/* Quick Node Inspector Chips & Sector Table Toggle */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {weatherFeeds.map((feed) => (
            <button
              key={feed.id}
              type="button"
              onClick={() => selectHazardEntity(feed)}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
            >
              <AlertOctagon className="h-3 w-3" aria-hidden="true" />
              {feed.id}
            </button>
          ))}
          {suppliers.map((sup) => (
            <button
              key={sup.id}
              type="button"
              onClick={() => selectSupplierEntity(sup)}
              className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
            >
              <Warehouse className="h-3 w-3" aria-hidden="true" />
              {sup.id}
            </button>
          ))}
          {requests.slice(0, 3).map((req) => (
            <button
              key={req.id}
              type="button"
              onClick={() => selectRequestEntity(req.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold text-sky-800 hover:bg-sky-100"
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          {showCoordsTable ? "Hide Sector Table" : "Inspect Sector Table"}
        </button>
      </div>

      {selectedEntity && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-sky-900">
              [{selectedEntity.kind}] {selectedEntity.title}
            </span>
            <button
              type="button"
              onClick={() => setSelectedEntity(null)}
              className="font-semibold text-slate-600 underline hover:text-slate-900"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-0.5 text-slate-700">{selectedEntity.subtitle}</p>
          <p className="mt-0.5 text-slate-600">{selectedEntity.details}</p>
        </div>
      )}

      {showCoordsTable && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Accessible sector telemetry coordinates"
          className="mt-3 max-h-44 overflow-auto rounded-xl border border-slate-200 bg-white"
        >
          <table className="w-full text-left text-xs text-slate-700">
            <caption className="sr-only">
              Active Fleet and Regional Warehouse Coordinates
            </caption>
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">Unit / Hub</th>
                <th scope="col" className="px-3 py-2 font-semibold">Type</th>
                <th scope="col" className="px-3 py-2 font-semibold">Coordinates</th>
                <th scope="col" className="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.id}>
                  <th scope="row" className="px-3 py-1.5 font-semibold text-emerald-700">
                    {s.name}
                  </th>
                  <td className="px-3 py-1.5">Supplier Hub</td>
                  <td className="px-3 py-1.5 font-mono">{s.exactCoordinatesDisplay}</td>
                  <td className="px-3 py-1.5">{s.coordinatesPrecision}</td>
                </tr>
              ))}
              {vehicles.map((v) => (
                <tr key={v.id}>
                  <th scope="row" className="px-3 py-1.5 font-semibold text-sky-700">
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
