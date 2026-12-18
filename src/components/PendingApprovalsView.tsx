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
  resolveGoogleMapsMapId,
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
  runtimeMapId?: string;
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
  runtimeMapId,
  onDecision,
}: PendingApprovalsViewProps): React.ReactElement {
  const queueHeadingId = useId();
  const detailHeadingId = useId();
  const check1Id = useId();
  const check2Id = useId();
  const check3Id = useId();
  const reasonSelectId = useId();
  const previewMapRef = useRef<HTMLDivElement | null>(null);
  const [previewMapReady, setPreviewMapReady] = useState(false);

  const mapsApiKey = resolveGoogleMapsApiKey(runtimeMapsKey);
  const googleMapsMapId = resolveGoogleMapsMapId(runtimeMapId);

  const [selectedId, setSelectedId] = useState<string | null>(
    approvals.find((a) => a.status === "PENDING_APPROVAL")?.id ??
      approvals[0]?.id ??
      null,
  );
  const [checkPriority, setCheckPriority] = useState(false);
  const [checkVehicle, setCheckVehicle] = useState(false);
  const [checkScarcity, setCheckScarcity] = useState(false);
  const [rejectReason, setRejectReason] = useState(
    REJECTION_REASONS[0] ?? "Hold scarce medical reserves",
  );
  const [localWarning, setLocalWarning] = useState<string | null>(null);

  const activeItem =
    approvals.find((a) => a.id === selectedId) ??
    approvals.find((a) => a.status === "PENDING_APPROVAL") ??
    approvals[0] ??
    null;

  useEffect(() => {
    if (!mapsApiKey || !previewMapRef.current || !activeItem) {
      return;
    }

    let cancelled = false;
    const item = activeItem;

    async function renderPreviewGoogleMap(): Promise<void> {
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
          colorScheme: libs.coreLib.ColorScheme.LIGHT,
          disableDefaultUI: true,
          backgroundColor: "#f8fafc",
        });

        const primaryFlood = weatherFeeds[0];
        if (primaryFlood) {
          new libs.mapsLib.Polygon({
            paths: primaryFlood.polygon,
            strokeColor: "#e11d48",
            strokeOpacity: 0.95,
            strokeWeight: 2,
            fillColor: "#e11d48",
            fillOpacity: 0.28,
            map,
          });
        }

        if (item.routeWaypoints.length >= 2) {
          new libs.mapsLib.Polyline({
            path: item.routeWaypoints,
            strokeColor: "#e11d48",
            strokeOpacity: 0.65,
            strokeWeight: 2,
            map,
          });
        }

        if (item.detourWaypoints.length >= 2) {
          new libs.mapsLib.Polyline({
            path: item.detourWaypoints,
            strokeColor: "#0284c7",
            strokeOpacity: 1,
            strokeWeight: 4,
            map,
          });
        }

        const origin = item.routeWaypoints[0];
        if (origin) {
          const pin = document.createElement("div");
          pin.className =
            "rounded bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm";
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
            "rounded-full border border-white bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm";
          pin.textContent = "DEST";
          new libs.markerLib.AdvancedMarkerElement({
            map,
            position: dest,
            title: item.requestTitle,
            content: pin,
          });
        }

        if (!cancelled) setPreviewMapReady(true);
      } catch {
        if (!cancelled) setPreviewMapReady(false);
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
      approvals.filter((a) => a.status === "PENDING_APPROVAL" && a.riskScore >= 55)
        .length,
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
    const destCoord = direct.at(-1);
    const destPt = destCoord
      ? projectPreviewCoord(destCoord, bounds)
      : { x: 305, y: 65 };

    const closurePt = primaryFlood?.roadClosures[0]
      ? projectPreviewCoord(primaryFlood.roadClosures[0].coordinates, bounds)
      : { x: 210, y: 120 };

    return { directPts, detourPts, floodPts, originPt, destPt, closurePt };
  }, [activeItem, weatherFeeds]);

  async function handleApprove(): Promise<void> {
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

  async function handleReject(): Promise<void> {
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
    <div className="space-y-5">
      {/* Top 4 Summary KPI Pills */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs">
          <span className="flex items-center gap-2 font-medium text-slate-600">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
            Pending Approvals
          </span>
          <span className="text-base font-bold tabular-nums text-slate-900">
            {kpis.pendingApprovals}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs">
          <span className="flex items-center gap-2 font-medium text-slate-600">
            <Zap className="h-4 w-4 text-sky-600" aria-hidden="true" />
            Active Dispatches
          </span>
          <span className="text-base font-bold tabular-nums text-slate-900">
            {kpis.activeDispatches}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs">
          <span className="flex items-center gap-2 font-medium text-slate-600">
            <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
            Scarcity Alerts
          </span>
          <span className="text-base font-bold tabular-nums text-slate-900">
            {scarcityAlertsCount}
          </span>
        </div>
        <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs">
          <span className="flex items-center gap-2 font-medium text-slate-600">
            <AlertTriangle className="h-4 w-4 text-rose-600" aria-hidden="true" />
            Elevated Risk Routes
          </span>
          <span className="text-base font-bold tabular-nums text-slate-900">
            {elevatedRoutesCount}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left Queue */}
        <section
          aria-labelledby={queueHeadingId}
          className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4 xl:col-span-3"
        >
          <h2 id={queueHeadingId} className="text-sm font-bold text-slate-900">
            Pending Review Queue ({approvals.length})
          </h2>

          <div className="mt-3 space-y-2.5">
            {approvals.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                No approval items queued. Trigger a Scarce Medical Dispatch to test human-in-the-loop sign-off.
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
                        ? "border-sky-400 bg-sky-50/50 ring-1 ring-sky-300"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <p className="text-sm font-semibold text-slate-900">
                      {item.requestTitle}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      {item.suppliesSummary}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          item.badge === "CRITICAL OVERRIDE"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : item.badge === "WEATHER WARNING"
                              ? "border-amber-200 bg-amber-50 text-amber-900"
                              : "border-slate-200 bg-slate-100 text-slate-700"
                        }`}
                      >
                        {item.badge}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        Risk {item.riskScore}/100
                      </span>
                      {item.status !== "PENDING_APPROVAL" && (
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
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
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-8 xl:col-span-9"
        >
          {!activeItem ? (
            <p className="text-sm text-slate-600">
              Select an item from the review queue to inspect 6-agent consensus.
            </p>
          ) : (
            <div className="space-y-5">
              {/* Alert Header Banner */}
              <div
                role="alert"
                className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 text-rose-700">
                    <ShieldAlert className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="flex-1">
                    <h2
                      id={detailHeadingId}
                      className="text-base font-bold text-slate-900"
                    >
                      High-Impact Approval Required — {activeItem.requestTitle}
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      {activeItem.recipientCategory.replace("_", " ")} · Request {activeItem.id} · Status:{" "}
                      <span className="font-semibold text-slate-900">{activeItem.status}</span>
                    </p>

                    <div className="mt-2.5 flex flex-wrap gap-2">
                      {activeItem.scarcityAlert && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-100/80 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Scarce Resource Threshold
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Elevated Transit Risk ({activeItem.riskScore}/100)
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Middle 2-Column Split */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                {/* Left 6 cols */}
                <div className="space-y-4 xl:col-span-6">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-xs font-medium text-slate-500">Risk Score</p>
                      <p className="mt-1 flex items-center gap-2 text-lg font-bold text-rose-700">
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        {activeItem.riskScore} / 100
                      </p>
                      <div
                        role="progressbar"
                        aria-label="Dispatch composite risk score"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={activeItem.riskScore}
                        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200"
                      >
                        <div
                          className={`h-full ${
                            activeItem.riskScore >= 70 ? "bg-rose-600" : "bg-amber-500"
                          }`}
                          style={{ width: `${activeItem.riskScore}%` }}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-xs font-medium text-slate-500">
                        Supplies &amp; Scarcity
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-emerald-700">
                        <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {activeItem.suppliesSummary}
                      </p>
                      <p className="mt-1 text-xs text-slate-600">
                        {activeItem.scarcityDetails}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-xs font-medium text-slate-500">Transport Unit</p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-sky-700">
                        <Truck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {activeItem.assignedVehicleCallsign}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Origin: {activeItem.supplierName}
                      </p>
                    </div>

                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <p className="text-xs font-medium text-slate-500">
                        ETA &amp; Route Clearance
                      </p>
                      <p className="mt-1 flex items-center gap-2 text-sm font-bold text-slate-900">
                        <Clock className="h-4 w-4 shrink-0 text-sky-600" aria-hidden="true" />
                        {activeItem.etaMinutes} mins
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600">
                        Avoided {activeItem.avoidedHazards.length} active hazard(s)
                      </p>
                    </div>
                  </div>

                  {/* AI Supervisor Reasoning */}
                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
                    <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-sky-700">
                      <Bot className="h-4 w-4" aria-hidden="true" />
                      AI Supervisor Consensus (6-Agent Evaluation)
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-700">
                      {activeItem.consensusReasoning}
                    </p>

                    <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
                      {activeItem.agentRecommendations.map((rec) => (
                        <li key={rec.agent} className="flex items-start gap-2 text-slate-600">
                          <span className="min-w-[82px] font-semibold text-slate-900">
                            {rec.agent}
                          </span>
                          <span>{rec.note}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {/* Right 6 cols */}
                <div className="space-y-4 xl:col-span-6">
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-900">
                        Route Detour Preview
                      </h3>
                      <span className="font-mono text-xs text-sky-700">
                        {activeItem.detourWaypoints.length} waypoints
                      </span>
                    </div>

                    <div className="relative mt-2.5 overflow-hidden rounded-xl border border-slate-200 bg-white">
                      {mapsApiKey ? (
                        <div
                          ref={previewMapRef}
                          role="region"
                          className="h-52 w-full bg-slate-100"
                          aria-label={
                            previewMapReady
                              ? "Google Maps route detour preview"
                              : "Loading Google Maps route preview"
                          }
                        />
                      ) : (
                        <svg
                          role="img"
                          aria-label="Route detour preview showing depot origin, flood zone polygon, blocked road, safe detour polyline, and destination"
                          viewBox="0 0 360 210"
                          className="h-52 w-full"
                        >
                          <defs>
                            <pattern id="hitl-grid-light" width="24" height="24" patternUnits="userSpaceOnUse">
                              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#e2e8f0" strokeWidth="0.8" />
                            </pattern>
                          </defs>
                          <rect width="360" height="210" fill="#f8fafc" />
                          <rect width="360" height="210" fill="url(#hitl-grid-light)" />

                          {previewGeometry.floodPts && (
                            <polygon
                              points={previewGeometry.floodPts}
                              fill="rgba(225, 29, 72, 0.16)"
                              stroke="#e11d48"
                              strokeWidth="2"
                            />
                          )}
                          <text x="128" y="108" fill="#9f1239" fontSize="8.5" fontWeight="bold">
                            FLOOD ZONE — ELEVATED RISK
                          </text>

                          {previewGeometry.directPts && (
                            <polyline
                              points={previewGeometry.directPts}
                              fill="none"
                              stroke="#e11d48"
                              strokeWidth="2"
                              strokeDasharray="4 4"
                            />
                          )}

                          {previewGeometry.detourPts && (
                            <polyline
                              points={previewGeometry.detourPts}
                              fill="none"
                              stroke="#0284c7"
                              strokeWidth="3.2"
                              strokeDasharray="6 3"
                            />
                          )}

                          <g transform={`translate(${previewGeometry.closurePt.x}, ${previewGeometry.closurePt.y})`}>
                            <polygon points="0,-9 8,6 -8,6" fill="#e11d48" stroke="#fff" strokeWidth="1.2" />
                            <text x="11" y="3" fill="#9f1239" fontSize="8" fontWeight="bold">
                              Bridge Closed
                            </text>
                          </g>

                          <g transform={`translate(${previewGeometry.originPt.x}, ${previewGeometry.originPt.y})`}>
                            <rect x="-16" y="-9" width="44" height="18" rx="4" fill="#059669" />
                            <text x="6" y="3" textAnchor="middle" fill="#ffffff" fontSize="8.5" fontWeight="bold">
                              DEPOT
                            </text>
                          </g>

                          <g transform={`translate(${previewGeometry.destPt.x}, ${previewGeometry.destPt.y})`}>
                            <circle r="8" fill="#e11d48" stroke="#ffffff" strokeWidth="1.5" />
                            <path d="M -3.5 0 L 3.5 0 M 0 -3.5 L 0 3.5" stroke="#ffffff" strokeWidth="1.8" />
                            <text x="-44" y="-12" fill="#0f172a" fontSize="8" fontWeight="bold">
                              DESTINATION
                            </text>
                          </g>
                        </svg>
                      )}

                      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 bg-white px-3 py-2 text-[11px] font-medium text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-0.5 w-3 bg-sky-600" aria-hidden="true" />
                          Safe Detour
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/70" aria-hidden="true" />
                          Flood Zone
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-0.5 w-3 border-b-2 border-dashed border-rose-500" aria-hidden="true" />
                          Blocked Road
                        </span>
                      </div>
                    </div>

                    <p className="mt-2 text-xs text-slate-600">
                      Avoided Hazards:{" "}
                      <span className="font-semibold text-slate-900">
                        {activeItem.avoidedHazards.join(", ") || "None"}
                      </span>
                    </p>
                  </div>

                  {/* 3 Safety Verification Checkboxes */}
                  {activeItem.status === "PENDING_APPROVAL" && (
                    <fieldset className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-4">
                      <legend className="px-1 text-xs font-bold text-slate-900">
                        Mandatory Safety Verification
                      </legend>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check1Id}
                          type="checkbox"
                          checked={checkPriority}
                          onChange={(e) => setCheckPriority(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-sky-600"
                        />
                        <label htmlFor={check1Id} className="text-xs text-slate-700">
                          Verified emergency recipient requirement ({activeItem.recipientCategory.replace("_", " ")})
                        </label>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check2Id}
                          type="checkbox"
                          checked={checkVehicle}
                          onChange={(e) => setCheckVehicle(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-sky-600"
                        />
                        <label htmlFor={check2Id} className="text-xs text-slate-700">
                          Confirmed vehicle clearance &amp; readiness ({activeItem.assignedVehicleCallsign})
                        </label>
                      </div>
                      <div className="flex items-start gap-2.5">
                        <input
                          id={check3Id}
                          type="checkbox"
                          checked={checkScarcity}
                          onChange={(e) => setCheckScarcity(e.target.checked)}
                          className="mt-0.5 h-4 w-4 accent-sky-600"
                        />
                        <label htmlFor={check3Id} className="text-xs text-slate-700">
                          Acknowledged scarce stock allocation &amp; detour safeguards
                        </label>
                      </div>
                    </fieldset>
                  )}
                </div>
              </div>

              {localWarning && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
                >
                  {localWarning}
                </p>
              )}

              {/* Bottom Action Bar */}
              {activeItem.status === "PENDING_APPROVAL" ? (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 lg:grid-cols-12">
                  <div className="flex flex-col gap-2 rounded-xl border border-rose-200 bg-rose-50/50 p-3 sm:flex-row sm:items-end lg:col-span-6">
                    <div className="flex-1">
                      <label
                        htmlFor={reasonSelectId}
                        className="block text-xs font-semibold text-rose-900"
                      >
                        Rejection Reason
                      </label>
                      <select
                        id={reasonSelectId}
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-slate-900"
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
                      onClick={() => void handleReject()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Reject Dispatch
                    </button>
                  </div>

                  <div className="flex items-stretch lg:col-span-6">
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleApprove()}
                      className="flex w-full flex-col items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-white shadow-xs hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <span className="inline-flex items-center gap-2 text-sm font-bold">
                        <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                        Approve Dispatch &amp; Transmit Orders
                      </span>
                      <span className="mt-0.5 text-xs text-emerald-100">
                        Authorizing as {role} · Atomic inventory &amp; fleet dispatch
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  role="status"
                  className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-800"
                >
                  <p className="font-bold">Decision Recorded: {activeItem.status}</p>
                  <p className="mt-1 text-xs text-slate-600">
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
