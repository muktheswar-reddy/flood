"use client";

import React from "react";
import { Activity, AlertCircle, PackageCheck, ShieldCheck } from "lucide-react";
import type { SwarmKpis } from "@/schemas/logistics";

interface KpiOverviewStripProps {
  kpis: SwarmKpis;
  onOpenApprovals: () => void;
}

/**
 * Top executive KPI strip on clean white surfaces with clear helper captions.
 */
export function KpiOverviewStrip({
  kpis,
  onOpenApprovals,
}: KpiOverviewStripProps): React.ReactElement {
  return (
    <section
      aria-label="Operational key metrics"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-sky-300">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-600">Active Dispatches</p>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50 text-sky-600">
            <Activity className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900">
              {kpis.activeDispatches}
            </span>
            <p className="mt-0.5 text-[11px] text-slate-500">Missions routed &amp; active</p>
          </div>
          <svg aria-hidden="true" viewBox="0 0 56 20" className="h-5 w-14">
            <polyline
              points="2,16 14,11 26,13 40,6 54,3"
              fill="none"
              stroke="#0284c7"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-emerald-300">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-600">Supplies Allocated</p>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
            <PackageCheck className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900">
              {kpis.suppliesAllocated.toLocaleString()}
            </span>
            <p className="mt-0.5 text-[11px] text-slate-500">Units reserved across hubs</p>
          </div>
          <svg aria-hidden="true" viewBox="0 0 56 20" className="h-5 w-14">
            <polyline
              points="2,17 16,13 28,9 42,10 54,2"
              fill="none"
              stroke="#059669"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-amber-300">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-600">Hazards Avoided</p>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900">
              {kpis.hazardsAvoided}
            </span>
            <p className="mt-0.5 text-[11px] text-slate-500">Flood &amp; closure detours</p>
          </div>
          <svg aria-hidden="true" viewBox="0 0 56 20" className="h-5 w-14">
            <polyline
              points="2,14 14,15 26,7 40,10 54,4"
              fill="none"
              stroke="#d97706"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenApprovals}
        className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-rose-300 hover:bg-rose-50/20"
      >
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-600">Pending Approvals</p>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-2 flex items-end justify-between gap-3">
          <div>
            <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900">
              {kpis.pendingApprovals}
            </span>
            <p className="mt-0.5 text-[11px] text-slate-500">Awaiting human sign-off</p>
          </div>
          <span className="text-xs font-semibold text-rose-700 group-hover:underline">
            Review queue →
          </span>
        </div>
      </button>
    </section>
  );
}
