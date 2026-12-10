"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  Package,
  ShieldAlert,
  Truck,
  XCircle,
  Zap,
} from "lucide-react";
import {
  loadGoogleMapsLibraries,
  resolveGoogleMapsApiKey,
} from "@/lib/googleMapsLoader";
import type {
  ApprovalItem,
  Coordinates,
  SwarmKpis,
  UserRole,
  WeatherHazardFeed,
} from "@/schemas/logistics";

interface PendingApprovalsViewProps {
  approvals: readonly ApprovalItem[];
  kpis: SwarmKpis;
  weatherFeeds: readonly WeatherHazardFeed[];
  role: UserRole;
  isSubmitting: boolean;
  runtimeMapsKey?: string;
  onDecision: (payload: {
    approvalId: string;
    decision: "APPROVE" | "REJECT";
    reason?: string;
    safetyChecksConfirmed: boolean;
  }) => Promise<void>;
}

const REJECTION_REASONS = [
  "Hold scarce medical reserves for higher-acuity trauma event",
  "Route corridor awaiting field engineer bridge verification",
  "Vehicle clearance mismatch for submerged roadway",
  "Telemetry sensor stale — require fresh GPS confirmation",
];

function projectPreviewCoord(
  coord: Coordinates,
  bounds: { minLat: number; maxLat: number; minLng: number; maxLng: number },
): { x: number; y: number } {
  const w = 360;
  const h = 210;
  const xRatio =
    (coord.lng - bounds.minLng) / Math.max(0.01, bounds.maxLng - bounds.minLng);
  const yRatio =
    (bounds.maxLat - coord.lat) / Math.max(0.01, bounds.maxLat - bounds.minLat);

  return {
    x: Math.round((28 + xRatio * (w - 56)) * 10) / 10,
    y: Math.round((24 + yRatio * (h - 48)) * 10) / 10,
  };
}

/**
 * View 2: Human-in-the-Loop (HITL) Approval Review Queue & Route Preview Inspector.
 */
export function PendingApprovalsView({
  approvals,
  kpis,
  weatherFeeds,
  role,
  isSubmitting,
  runtimeMapsKey,
  onDecision,
}: PendingApprovalsViewProps) {
  const queueHeadingId = useId();
  const detailHeadingId = useId();
  const check1Id = useId();
  const check2Id = useId();
  const check3Id = useId();
  const reasonSelectId = useId();
  const previewMapRef = useRef<HTMLDivElement | null>(null);
  const [previewMapReady, setPreviewMapReady] = useState(false);

  const mapsApiKey = resolveGoogleMapsApiKey(runtimeMapsKey);
  const googleMapsMapId =
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_MAP_ID?.trim() || "DEMO_MAP_ID";

  const [selectedId, setSelectedId] = useState<string | null>(
    approvals[0]?.id ?? null,
  );
  const [checkPriority, setCheckPriority] = useState(false);
  const [checkVehicle, setCheckVehicle] = useState(false);
  const [checkScarcity, setCheckScarcity] = useState(false);
  const [rejectReason, setRejectReason] = useState(
    REJECTION_REASONS[0] ?? "Hold scarce medical reserves",
  );
  const [localWarning, setLocalWarning] = useState<string | null>(null);

  const activeItem =
    approvals.find((a) => a.id === selectedId) ?? approvals[0] ?? null;

  useEffect(() => {
    if (!mapsApiKey || !previewMapRef.current || !activeItem) {
      return;
    }

    let cancelled = false;
    const item = activeItem;

    async function renderPreviewGoogleMap() {
      try {
        const libs = await loadGoogleMapsLibraries(mapsApiKey);
        if (cancelled || !previewMapRef.current) return;

        const centerCoord = item.detourWaypoints[1] ??
          item.routeWaypoints[0] ?? { lat: 29.74, lng: -95.44 };

        const map = new libs.mapsLib.Map(previewMapRef.current, {
          center: centerCoord,
          zoom: 11,
          mapId: googleMapsMapId,
          mapTypeId: "hybrid",
          colorScheme: libs.coreLib.ColorScheme.DARK,
          disableDefaultUI: true,
          backgroundColor: "#0b1420",
        });

        const primaryFlood = weatherFeeds[0];
        if (primaryFlood) {
          new libs.mapsLib.Polygon({
            paths: primaryFlood.polygon,
            strokeColor: "#f87171",
            strokeOpacity: 0.95,
            strokeWeight: 2,
            fillColor: "#dc2626",
            fillOpacity: 0.35,
            map,
          });
        }

        if (item.routeWaypoints.length >= 2) {
          new libs.mapsLib.Polyline({
            path: item.routeWaypoints,
            strokeColor: "#ef4444",
            strokeOpacity: 0.65,
            strokeWeight: 2,
            map,
          });
        }

        if (item.detourWaypoints.length >= 2) {
          new libs.mapsLib.Polyline({
            path: item.detourWaypoints,
            strokeColor: "#38bdf8",
            strokeOpacity: 1,
            strokeWeight: 4,
            map,
          });
        }

        const origin = item.routeWaypoints[0];
        if (origin) {
          const pin = document.createElement("div");
          pin.className =
            "rounded bg-emerald-500 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-950";
          pin.textContent = "DEPOT";
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: origin,
            title: item.supplierName,
            content: pin,
          });
        }

        const dest = item.routeWaypoints.at(-1);
        if (dest) {
          const pin = document.createElement("div");
          pin.className =
            "rounded-full border border-white bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white";
          pin.textContent = "+ DEST";
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: dest,
            title: item.requestTitle,
            content: pin,
          });
        }

        if (!cancelled) {
          setPreviewMapReady(true);
        }
      } catch {
        if (!cancelled) {
          setPreviewMapReady(false);
        }
      }
    }

    void renderPreviewGoogleMap();
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey, googleMapsMapId, activeItem, weatherFeeds]);

  const isViewer = role === "Viewer";
  const allChecksConfirmed = checkPriority && checkVehicle && checkScarcity;

  const scarcityAlertsCount = useMemo(
    () =>
      approvals.filter((a) => a.status === "PENDING_APPROVAL" && a.scarcityAlert)
        .length,
    [approvals],
  );
  const elevatedRoutesCount = useMemo(
    () =>
      approvals.filter(
        (a) => a.status === "PENDING_APPROVAL" && a.riskScore >= 55,
      ).length,
    [approvals],
  );

  const previewGeometry = useMemo(() => {
    const bounds = {
      minLat: 29.62,
      maxLat: 29.85,
      minLng: -95.66,
      maxLng: -95.22,
    };

    const direct = activeItem?.routeWaypoints ?? [];
    const detour = activeItem?.detourWaypoints ?? [];
    const primaryFlood = weatherFeeds[0];

    const directPts = direct
      .map((c) => {
        const p = projectPreviewCoord(c, bounds);
        return `${p.x},${p.y}`;
      })
      .join(" ");

    const detourPts = detour
      .map((c) => {
        const p = projectPreviewCoord(c, bounds);
        return `${p.x},${p.y}`;
      })
      .join(" ");

    const floodPts = (primaryFlood?.polygon ?? [])
      .map((c) => {
        const p = projectPreviewCoord(c, bounds);
        return `${p.x},${p.y}`;
      })
      .join(" ");

    const originPt = direct[0]
      ? projectPreviewCoord(direct[0], bounds)
      : { x: 46, y: 125 };
    const destPt = direct.at(-1)
      ? projectPreviewCoord(direct.at(-1) as Coordinates, bounds)
      : { x: 305, y: 65 };

    const closurePt = primaryFlood?.roadClosures[0]
      ? projectPreviewCoord(primaryFlood.roadClosures[0].coordinates, bounds)
      : { x: 210, y: 120 };

    return { directPts, detourPts, floodPts, originPt, destPt, closurePt };
  }, [activeItem, weatherFeeds]);

  async function handleApprove() {
    if (!activeItem) return;
    if (isViewer) {
      setLocalWarning(
        "Viewer role is read-only. Switch to Operator or Admin to approve dispatches.",
      );
      return;
    }
    if (!allChecksConfirmed) {
      setLocalWarning(
        "Confirm all three safety verification checkboxes before transmitting dispatch orders.",
      );
      return;
    }
    setLocalWarning(null);
    await onDecision({
      approvalId: activeItem.id,
      decision: "APPROVE",
      safetyChecksConfirmed: true,
    });
    setCheckPriority(false);
    setCheckVehicle(false);
    setCheckScarcity(false);
  }

  async function handleReject() {
    if (!activeItem) return;
    if (isViewer) {
      setLocalWarning(
        "Viewer role is read-only. Switch to Operator or Admin to reject dispatches.",
      );
      return;
    }
    setLocalWarning(null);
    await onDecision({
      approvalId: activeItem.id,
      decision: "REJECT",
      reason: rejectReason,
      safetyChecksConfirmed: false,
    });
    setCheckPriority(false);
    setCheckVehicle(false);
    setCheckScarcity(false);
  }

  return (
    <div className="space-y-4">
      {/* Top 4 Summary KPI Pills matching Image 2 */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-700 bg-[#0b1220] px-4 py-2.5 text-xs">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span className="text-slate-300">Pending Approvals:</span>
          <span className="font-bold text-slate-50">{kpis.pendingApprovals}</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-700 bg-[#0b1220] px-4 py-2.5 text-xs">
          <Zap className="h-4 w-4 text-cyan-300" aria-hidden="true" />
          <span className="text-slate-300">Active Dispatches:</span>
          <span className="font-bold text-slate-50">{kpis.activeDispatches}</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-700 bg-[#0b1220] px-4 py-2.5 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-300" aria-hidden="true" />
          <span className="text-slate-300">Critical Scarcity Alerts:</span>
          <span className="font-bold text-slate-50">{scarcityAlertsCount}</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg border border-slate-700 bg-[#0b1220] px-4 py-2.5 text-xs">
          <AlertTriangle className="h-4 w-4 text-amber-300" aria-hidden="true" />
          <span className="text-slate-300">Elevated Risk Routes:</span>
          <span className="font-bold text-slate-50">{elevatedRoutesCount}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Queue */}
        <section
          aria-labelledby={queueHeadingId}
          className="rounded-xl border border-slate-700/80 bg-[#0b1220] p-4 lg:col-span-3"
        >
          <h2
            id={queueHeadingId}
            className="text-xs font-extrabold uppercase tracking-wider text-slate-200"
          >
            Pending Review Queue ({approvals.length})
          </h2>

          <div className="mt-3 space-y-2.5">
            {approvals.length === 0 ? (
              <p className="rounded-lg border border-slate-700 bg-slate-950 p-4 text-xs text-slate-300">
                No approval items queued. Trigger a Scarce Medical Dispatch to test HITL sign-off.
              </p>
            ) : (
              approvals.map((item) => {
                const isSelected = activeItem?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedId(item.id);
                      setLocalWarning(null);
                    }}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      isSelected
                        ? "border-sky-400 bg-slate-900 shadow-[0_0_0_1px_rgba(56,189,248,0.4)]"
                        : "border-slate-700/80 bg-slate-950/90 hover:border-slate-500"
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-50">
                      {item.requestTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-300">
                      {item.suppliesSummary}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          item.badge === "CRITICAL OVERRIDE"
                            ? "border border-red-500/80 bg-red-950 text-red-100"
                            : item.badge === "WEATHER WARNING"
                              ? "border border-amber-500/80 bg-amber-950 text-amber-100"
                              : "border border-slate-600 bg-slate-800 text-slate-200"
                        }`}
                      >
                        {item.badge}
                      </span>
                      <span className="rounded border border-red-500/70 bg-red-950/80 px-2 py-0.5 font-mono text-[10px] font-bold text-red-100">
                        RISK: {item.riskScore}/100
                      </span>
                      {item.status !== "PENDING_APPROVAL" && (
                        <span className="rounded border border-emerald-500/70 bg-emerald-950 px-2 py-0.5 text-[10px] font-bold text-emerald-100">
                          {item.status}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right Detail Review Panel */}
        <section
          aria-labelledby={detailHeadingId}
          className="rounded-xl border border-slate-700/80 bg-[#0b1220] p-4 lg:col-span-9"
        >
          {!activeItem ? (
            <p className="text-sm text-slate-300">
              Select an item from the HITL queue to inspect 6-agent consensus.
            </p>
          ) : (
            <div className="space-y-4">
              {/* Red-Tinted High-Impact Alert Header Banner */}
              <div
                role="alert"
                className="rounded-xl border border-red-500/60 bg-gradient-to-r from-red-950/80 via-red-950/50 to-slate-900 p-4"
              >
                <div className="flex items-start gap-3">
                  <ShieldAlert
                    className="mt-0.5 h-6 w-6 shrink-0 text-red-300"
                    aria-hidden="true"
                  />
                  <div className="flex-1">
                    <h2
                      id={detailHeadingId}
                      className="text-base font-extrabold uppercase tracking-wide text-slate-50"
                    >
                      High-Impact Approval Required — {activeItem.requestTitle}
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-200">
                      Destination: {activeItem.recipientCategory} {"//"} ID:{" "}
                      {activeItem.id} {"//"} Status: {activeItem.status}
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {activeItem.scarcityAlert && (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-400/70 bg-amber-950/90 px-2.5 py-0.5 text-[11px] font-bold text-amber-100">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          RESOURCE: SCARCE THRESHOLD TRIGGERED
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded border border-red-400/70 bg-red-950/90 px-2.5 py-0.5 text-[11px] font-bold text-red-100">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        TRANSIT: ELEVATED RISK ({activeItem.riskScore}/100)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Middle 2-Column Split: Metrics + AI Consensus | Route Preview Map + Safety Checkboxes */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
                {/* Left 6 cols */}
                <div className="space-y-4 xl:col-span-6">
                  {/* 2x2 Metric Cards */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3.5">
                      <p className="text-[11px] font-semibold text-slate-300">
                        Risk Score
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-lg font-extrabold text-red-300">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        {activeItem.riskScore} / 100 —{" "}
                        {activeItem.riskScore >= 70 ? "High Risk" : "Elevated"}
                      </p>
                      <div
                        role="progressbar"
                        aria-label="Dispatch composite risk score"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={activeItem.riskScore}
                        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800"
                      >
                        <div
                          className={`h-full ${
                            activeItem.riskScore >= 70
                              ? "bg-red-500"
                              : "bg-amber-400"
                          }`}
                          style={{ width: `${activeItem.riskScore}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3.5">
                      <p className="text-[11px] font-semibold text-slate-300">
                        Supplies &amp; Scarcity
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-emerald-300">
                        <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {activeItem.suppliesSummary}
                      </p>
                      <p className="mt-1 text-[11px] text-slate-300">
                        {activeItem.scarcityDetails}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3.5">
                      <p className="text-[11px] font-semibold text-slate-300">
                        Transport Unit
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-sky-300">
                        <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {activeItem.assignedVehicleCallsign}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-300">
                        Origin: {activeItem.supplierName}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-700 bg-slate-950/90 p-3.5">
                      <p className="text-[11px] font-semibold text-slate-300">
                        ETA / Route Clearance
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-cyan-300">
                        <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {activeItem.etaMinutes} mins
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-300">
                        Avoided {activeItem.avoidedHazards.length} active hazard(s)
                      </p>
                    </div>
                  </div>

                  {/* AI Supervisor Reasoning (6-Agent Consensus) */}
                  <div className="rounded-xl border border-cyan-500/40 bg-slate-950/95 p-4">
                    <h3 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                      AI Supervisor Reasoning (6-Agent Consensus)
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-100">
                      {activeItem.consensusReasoning}
                    </p>

                    <ul className="mt-3 space-y-1.5 border-t border-slate-800 pt-2.5 text-xs">
                      {activeItem.agentRecommendations.map((rec) => (
                        <li
                          key={rec.agent}
                          className="flex items-start gap-2 text-slate-200"
                        >
                          <span className="min-w-[84px] font-bold text-cyan-300">
                            {rec.agent}:
                          </span>
                          <span>{rec.note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Right 6 cols: Route Preview Mini-Map + Safety Checkboxes */}
                <div className="space-y-4 xl:col-span-6">
                  <div className="rounded-xl border border-slate-700 bg-slate-950/95 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-100">
                        Route Preview: Elevated Risk Flood Zone
                      </h3>
                      <span className="font-mono text-[11px] text-cyan-300">
                        {activeItem.detourWaypoints.length} Waypoints
                      </span>
                    </div>

                    <div className="relative mt-2.5 overflow-hidden rounded-lg border border-slate-700 bg-[#0b1420]">
                      {mapsApiKey ? (
                        <div
                          ref={previewMapRef}
                          role="region"
                          className="h-52 w-full bg-[#0b1420]"
                          aria-label={
                            previewMapReady
                              ? "Google Maps route detour preview"
                              : "Loading Google Maps route preview"
                          }
                        />
                      ) : (
                        <svg
                          role="img"
                          aria-label="Route detour preview showing depot origin, red flood zone polygon, blocked road, safe blue-cyan detour polyline, and hospital destination"
                          viewBox="0 0 360 210"
                          className="h-52 w-full"
                        >
                        <defs>
                          <pattern
                            id="hitl-grid"
                            width="24"
                            height="24"
                            patternUnits="userSpaceOnUse"
                          >
                            <path
                              d="M 24 0 L 0 0 0 24"
                              fill="none"
                              stroke="#172536"
                              strokeWidth="0.8"
                            />
                          </pattern>
                        </defs>
                        <rect width="360" height="210" fill="#0d1824" />
                        <rect width="360" height="210" fill="url(#hitl-grid)" />

                        {/* Flood Polygon */}
                        {previewGeometry.floodPts && (
                          <polygon
                            points={previewGeometry.floodPts}
                            fill="rgba(220, 38, 38, 0.35)"
                            stroke="#f87171"
                            strokeWidth="2"
                          />
                        )}
                        <text
                          x="130"
                          y="108"
                          fill="#fecaca"
                          fontSize="8.5"
                          fontWeight="bold"
                        >
                          FLOOD ZONE — ELEVATED RISK
                        </text>

                        {/* Direct Blocked Road */}
                        {previewGeometry.directPts && (
                          <polyline
                            points={previewGeometry.directPts}
                            fill="none"
                            stroke="#ef4444"
                            strokeWidth="2"
                            strokeDasharray="4 4"
                          />
                        )}

                        {/* Safe Detour Polyline */}
                        {previewGeometry.detourPts && (
                          <polyline
                            points={previewGeometry.detourPts}
                            fill="none"
                            stroke="#38bdf8"
                            strokeWidth="3.2"
                            strokeDasharray="6 3"
                          />
                        )}

                        {/* Roadblock */}
                        <g
                          transform={`translate(${previewGeometry.closurePt.x}, ${previewGeometry.closurePt.y})`}
                        >
                          <polygon
                            points="0,-9 8,6 -8,6"
                            fill="#dc2626"
                            stroke="#fff"
                            strokeWidth="1.2"
                          />
                          <text
                            x="11"
                            y="3"
                            fill="#fca5a5"
                            fontSize="8"
                            fontWeight="bold"
                          >
                            Bridge Out (Impassable)
                          </text>
                        </g>

                        {/* Depot Origin */}
                        <g
                          transform={`translate(${previewGeometry.originPt.x}, ${previewGeometry.originPt.y})`}
                        >
                          <rect
                            x="-16"
                            y="-9"
                            width="44"
                            height="18"
                            rx="4"
                            fill="#10b981"
                          />
                          <text
                            x="6"
                            y="3"
                            textAnchor="middle"
                            fill="#022c22"
                            fontSize="8.5"
                            fontWeight="bold"
                          >
                            DEPOT
                          </text>
                        </g>

                        {/* Hospital / Recipient Destination */}
                        <g
                          transform={`translate(${previewGeometry.destPt.x}, ${previewGeometry.destPt.y})`}
                        >
                          <circle r="8" fill="#ef4444" stroke="#ffffff" strokeWidth="1.5" />
                          <path
                            d="M -3.5 0 L 3.5 0 M 0 -3.5 L 0 3.5"
                            stroke="#ffffff"
                            strokeWidth="1.8"
                          />
                          <text
                            x="-42"
                            y="-12"
                            fill="#f8fafc"
                            fontSize="8"
                            fontWeight="bold"
                          >
                            DESTINATION
                          </text>
                        </g>
                        </svg>
                      )}

                      {/* Floating Legend */}
                      <div className="flex flex-wrap items-center gap-3 border-t border-slate-800 bg-slate-950/90 px-3 py-1.5 text-[10px] text-slate-200">
                        <span className="inline-flex items-center gap-1">
                          <span className="h-0.5 w-3 bg-sky-400" aria-hidden="true" />
                          Detour Route (Passable)
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-sm bg-red-500/70" aria-hidden="true" />
                          Flood Zone
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <span className="h-0.5 w-3 border-b-2 border-dashed border-red-400" aria-hidden="true" />
                          Blocked Road
                        </span>
                      </div>
                    </div>

                    <p className="mt-2 text-xs text-slate-300">
                      Avoided Hazards:{" "}
                      <span className="font-semibold text-amber-200">
                        {activeItem.avoidedHazards.join(", ") || "None"}
                      </span>
                    </p>
                  </div>

                  {/* 3 Safety Verification Checkboxes */}
                  {activeItem.status === "PENDING_APPROVAL" && (
                    <fieldset className="space-y-2.5 rounded-xl border border-slate-700 bg-slate-950/95 p-3.5">
                      <legend className="px-1 text-xs font-bold text-slate-100">
                        Mandatory Safety Verification Checkboxes
                      </legend>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check1Id}
                          type="checkbox"
                          checked={checkPriority}
                          onChange={(e) => setCheckPriority(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-cyan-400"
                        />
                        <label
                          htmlFor={check1Id}
                          className="text-xs text-slate-200"
                        >
                          Verified emergency recipient requirement ({activeItem.recipientCategory})
                        </label>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check2Id}
                          type="checkbox"
                          checked={checkVehicle}
                          onChange={(e) => setCheckVehicle(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-cyan-400"
                        />
                        <label
                          htmlFor={check2Id}
                          className="text-xs text-slate-200"
                        >
                          Confirmed vehicle clearance &amp; driver readiness ({activeItem.assignedVehicleCallsign})
                        </label>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check3Id}
                          type="checkbox"
                          checked={checkScarcity}
                          onChange={(e) => setCheckScarcity(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-cyan-400"
                        />
                        <label
                          htmlFor={check3Id}
                          className="text-xs text-slate-200"
                        >
                          Acknowledged remaining scarce stock &amp; detour hazard safeguards
                        </label>
                      </div>
                    </fieldset>
                  )}
                </div>
              </div>

              {localWarning && (
                <p
                  role="alert"
                  className="rounded-lg border border-red-500 bg-red-950 p-3 text-xs font-semibold text-red-100"
                >
                  {localWarning}
                </p>
              )}

              {/* Bottom Action Bar matching Image 2 */}
              {activeItem.status === "PENDING_APPROVAL" ? (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 lg:grid-cols-12">
                  <div className="flex flex-col gap-2 rounded-xl border border-red-500/50 bg-red-950/35 p-3 sm:flex-row sm:items-end lg:col-span-6">
                    <div className="flex-1">
                      <label
                        htmlFor={reasonSelectId}
                        className="block text-[11px] font-bold uppercase tracking-wide text-red-200"
                      >
                        Rejection Reason
                      </label>
                      <select
                        id={reasonSelectId}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-red-500/50 bg-slate-950 px-3 py-2 text-xs text-slate-100"
                      >
                        {REJECTION_REASONS.map((reason) => (
                          <option key={reason} value={reason}>
                            {reason}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleReject}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-red-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-60"
                    >
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Reject Dispatch with Reason
                    </button>
                  </div>

                  <div className="flex items-stretch lg:col-span-6">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleApprove}
                      className="flex w-full flex-col items-center justify-center rounded-xl bg-emerald-500 px-5 py-3 text-slate-950 shadow-lg hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-extrabold uppercase tracking-wide">
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        Approve Dispatch &amp; Transmit Orders
                      </span>
                      <span className="mt-0.5 text-[11px] font-semibold text-slate-900">
                        Authorized by {role} {"//"} Instant vehicle &amp; inventory reservation
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-xl border border-slate-600 bg-slate-950 p-4 text-sm text-slate-100"
                >
                  <p className="font-bold">
                    Decision Recorded: {activeItem.status}
                  </p>
                  <p className="mt-1 text-xs text-slate-300">
                    {activeItem.decisionReason} — {activeItem.decidedBy}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
