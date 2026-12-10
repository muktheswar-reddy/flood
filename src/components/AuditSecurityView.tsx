"use client";

import React, { useId, useMemo, useState } from "react";
import { AlertTriangle, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import type {
  AuditLogEntry,
  SupplierWarehouse,
  UserRole,
  VehicleTelemetry,
} from "@/schemas/logistics";

interface AuditSecurityViewProps {
  auditLog: readonly AuditLogEntry[];
  chainValid: boolean;
  chainReason: string;
  role: UserRole;
  suppliers: readonly SupplierWarehouse[];
  vehicles: readonly VehicleTelemetry[];
}

/**
 * View 3: Immutable Audit Log & System Security Inspector matching reference layout.
 */
export function AuditSecurityView({
  auditLog,
  chainValid,
  chainReason,
  role,
  suppliers,
  vehicles,
}: AuditSecurityViewProps) {
  const searchId = useId();
  const actorFilterId = useId();
  const actionFilterId = useId();
  const outcomeFilterId = useId();
  const freshnessFilterId = useId();
  const ledgerHeadingId = useId();
  const tableCaptionId = useId();
  const rbacHeadingId = useId();

  const [searchTerm, setSearchTerm] = useState("");
  const [actorFilter, setActorFilter] = useState("ALL");
  const [actionFilter, setActionFilter] = useState("ALL");
  const [outcomeFilter, setOutcomeFilter] = useState("ALL");
  const [freshnessFilter, setFreshnessFilter] = useState("ALL");

  const uniqueActors = useMemo(
    () => Array.from(new Set(auditLog.map((e) => e.actor))),
    [auditLog],
  );
  const uniqueActions = useMemo(
    () => Array.from(new Set(auditLog.map((e) => e.actionType))),
    [auditLog],
  );

  const staleCount = useMemo(
    () => auditLog.filter((e) => e.freshnessStatus !== "FRESH").length,
    [auditLog],
  );

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return [...auditLog]
      .reverse()
      .filter((entry) => {
        if (actorFilter !== "ALL" && entry.actor !== actorFilter) return false;
        if (actionFilter !== "ALL" && entry.actionType !== actionFilter)
          return false;
        if (outcomeFilter !== "ALL" && entry.outcome !== outcomeFilter)
          return false;
        if (
          freshnessFilter !== "ALL" &&
          entry.freshnessStatus !== freshnessFilter
        )
          return false;
        if (q) {
          const hay =
            `${entry.actor} ${entry.actionType} ${entry.rationale} ${entry.hash}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [
    auditLog,
    searchTerm,
    actorFilter,
    actionFilter,
    outcomeFilter,
    freshnessFilter,
  ]);

  const sampleSupplier = suppliers[0];
  const sampleVehicle = vehicles[0];
  const latestHash = auditLog.at(-1)?.hash ?? "";
  const isAdmin = role === "Admin";

  return (
    <div className="space-y-4">
      <h2 className="text-xl font-bold tracking-tight text-slate-50">
        Immutable Audit Log &amp; System Security
      </h2>

      {/* Top Full-Width Summary + Security Notice Banner matching Image 3 */}
      <div className="rounded-xl border border-slate-700/80 bg-[#0b1220] p-4 shadow-lg">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Immutable Event Ledger (SHA-256 Chained)
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-2xl font-extrabold text-slate-50">
                  {auditLog.length}
                </p>
                <p className="text-xs text-slate-300">Logged Events</p>
              </div>
              <div>
                <p className="text-2xl font-extrabold text-amber-300">
                  {staleCount}
                </p>
                <p className="text-xs text-slate-300">Stale Feeds Flagged</p>
              </div>
              <div>
                <p
                  className={`flex items-center gap-1.5 text-lg font-extrabold ${
                    chainValid ? "text-emerald-300" : "text-red-300"
                  }`}
                >
                  <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {chainValid ? "SHA-256 Verified" : "Tamper Alert"}
                </p>
                <p className="text-xs text-slate-300">
                  Chain Integrity ({auditLog.length} blocks)
                </p>
              </div>
            </div>
          </div>

          <div
            role="status"
            className="rounded-xl border border-amber-500/60 bg-amber-950/35 p-3.5 text-xs lg:col-span-5"
          >
            <p className="flex items-center gap-2 font-bold text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              SECURITY NOTICE:
            </p>
            <p className="mt-1 leading-relaxed text-amber-100">
              {isAdmin
                ? "Admin clearance active: full supplier contacts, exact coordinates, and driver PII are visible."
                : `Supplier phone numbers, exact warehouse coordinates, and driver identity records are masked ([REDACTED]) under ${role}-level access.`}
            </p>
          </div>
        </div>
      </div>

      {/* Main 2-Column Content: Table + Security Sidebar */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          aria-labelledby={ledgerHeadingId}
          className="rounded-xl border border-slate-700/80 bg-[#0b1220] p-4 lg:col-span-9"
        >
          <h3
            id={ledgerHeadingId}
            className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-200"
          >
            Cryptographic Event Stream &amp; Filters
          </h3>

          <div role="search" aria-label="Filter audit records">
            <div className="grid grid-cols-1 gap-2.5 border-b border-slate-800 pb-3.5 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label
                  htmlFor={searchId}
                  className="block text-[11px] font-semibold text-slate-200"
                >
                  Search
                </label>
                <input
                  id={searchId}
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Actor, action, rationale..."
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-50 placeholder:text-slate-400"
                />
              </div>

              <div>
                <label
                  htmlFor={actorFilterId}
                  className="block text-[11px] font-semibold text-slate-200"
                >
                  All Actors
                </label>
                <select
                  id={actorFilterId}
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-50"
                >
                  <option value="ALL">All Actors</option>
                  {uniqueActors.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={actionFilterId}
                  className="block text-[11px] font-semibold text-slate-200"
                >
                  All Actions
                </label>
                <select
                  id={actionFilterId}
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-50"
                >
                  <option value="ALL">All Actions</option>
                  {uniqueActions.map((act) => (
                    <option key={act} value={act}>
                      {act}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor={outcomeFilterId}
                  className="block text-[11px] font-semibold text-slate-200"
                >
                  Outcomes
                </label>
                <select
                  id={outcomeFilterId}
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-50"
                >
                  <option value="ALL">All Outcomes</option>
                  <option value="SUCCESS">SUCCESS</option>
                  <option value="WARNING">WARNING</option>
                  <option value="BLOCKED">BLOCKED</option>
                  <option value="PENDING">PENDING</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="REJECTED">REJECTED</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor={freshnessFilterId}
                  className="block text-[11px] font-semibold text-slate-200"
                >
                  Freshness
                </label>
                <select
                  id={freshnessFilterId}
                  value={freshnessFilter}
                  onChange={(e) => setFreshnessFilter(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-50"
                >
                  <option value="ALL">All Freshness</option>
                  <option value="FRESH">FRESH</option>
                  <option value="STALE">STALE</option>
                  <option value="UNCERTAIN">UNCERTAIN</option>
                  <option value="STALE_AND_UNCERTAIN">
                    STALE_AND_UNCERTAIN
                  </option>
                </select>
              </div>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="mt-3.5 max-h-[460px] overflow-auto rounded-lg border border-slate-800 bg-slate-950"
          >
            <table className="w-full border-collapse text-left text-xs text-slate-200">
              <caption
                id={tableCaptionId}
                className="bg-slate-900 px-3 py-2 text-left text-xs font-bold text-slate-100"
              >
                Immutable SHA-256 Chained Audit Log ({filteredEntries.length} records)
              </caption>
              <thead className="sticky top-0 bg-slate-900 text-[11px] uppercase tracking-wide text-slate-200">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Timestamp</th>
                  <th scope="col" className="px-3 py-2.5">Actor / AI Agent</th>
                  <th scope="col" className="px-3 py-2.5">Action Type</th>
                  <th scope="col" className="px-3 py-2.5">
                    Decision Rationale / Event Detail
                  </th>
                  <th scope="col" className="px-3 py-2.5">Data Freshness</th>
                  <th scope="col" className="px-3 py-2.5">Outcome</th>
                  <th scope="col" className="px-3 py-2.5">Integrity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/90">
                {filteredEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-900/70">
                    <th
                      scope="row"
                      className="px-3 py-2.5 font-mono text-[11px] font-semibold whitespace-nowrap text-slate-100"
                    >
                      #{entry.sequence} {entry.timestamp.slice(11, 19)}Z
                    </th>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex rounded border border-indigo-400/50 bg-indigo-950 px-2 py-0.5 text-[11px] font-bold text-indigo-100">
                        {entry.actor}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold ${
                          entry.outcome === "BLOCKED" ||
                          entry.outcome === "REJECTED"
                            ? "border border-red-400/60 bg-red-950 text-red-100"
                            : entry.outcome === "WARNING" ||
                                entry.outcome === "PENDING"
                              ? "border border-amber-400/60 bg-amber-950 text-amber-100"
                              : "border border-cyan-400/60 bg-cyan-950 text-cyan-100"
                        }`}
                      >
                        {entry.actionType}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 min-w-[220px] text-slate-200">
                      {entry.rationale}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold ${
                          entry.freshnessStatus === "FRESH"
                            ? "border border-emerald-500/60 bg-emerald-950 text-emerald-100"
                            : "border border-amber-400/70 bg-amber-950 text-amber-100"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            entry.freshnessStatus === "FRESH"
                              ? "bg-emerald-300"
                              : "bg-amber-300"
                          }`}
                          aria-hidden="true"
                        />
                        {entry.freshnessStatus}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded px-2 py-0.5 text-[11px] font-bold ${
                          entry.outcome === "APPROVED" ||
                          entry.outcome === "SUCCESS"
                            ? "border border-emerald-500/60 bg-emerald-950 text-emerald-100"
                            : entry.outcome === "BLOCKED" ||
                                entry.outcome === "REJECTED"
                              ? "border border-red-500/60 bg-red-950 text-red-100"
                              : "border border-amber-500/60 bg-amber-950 text-amber-100"
                        }`}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[10px] text-slate-200">
                        <Lock className="h-3 w-3 text-cyan-300" aria-hidden="true" />
                        SHA-256: {entry.hash.slice(0, 6)}…{entry.hash.slice(-4)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-2.5 text-xs text-slate-300">
            Showing {filteredEntries.length} of {auditLog.length} cryptographic ledger entries
          </p>
        </section>

        {/* Right Security & RBAC Controls Sidebar matching Image 3 */}
        <aside
          aria-labelledby={rbacHeadingId}
          className="rounded-xl border border-slate-700/80 bg-[#0b1220] p-4 lg:col-span-3"
        >
          <h3
            id={rbacHeadingId}
            className="text-xs font-extrabold uppercase tracking-wider text-slate-200"
          >
            Security &amp; RBAC Controls
          </h3>

          <div className="mt-3 space-y-3 border-b border-slate-800 pb-4 text-xs">
            <div>
              <p className="font-semibold text-slate-300">
                Active Security Policy
              </p>
              <p className="mt-1 flex items-center gap-1.5 font-mono text-emerald-300">
                <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
                SHA-256: {latestHash ? `${latestHash.slice(0, 6)}…${latestHash.slice(-4)}` : "GENESIS"}
              </p>
            </div>

            <div>
              <p className="font-semibold text-slate-300">
                Cryptographic Audit Validation
              </p>
              <p className="mt-1 text-slate-100 font-semibold">
                {chainValid
                  ? `Chain Verified (${auditLog.length} blocks)`
                  : "Tamper Alert Detected"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-300">{chainReason}</p>
            </div>

            <div className="rounded-lg border border-slate-700 bg-slate-950 p-2.5">
              <p className="flex items-center gap-1.5 font-bold text-cyan-300">
                {isAdmin ? (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                )}
                Role: {role}
              </p>
              <p className="mt-1 text-[11px] text-slate-300">
                {role === "Admin"
                  ? "Unrestricted command & unmasked PII clearance."
                  : role === "Operator"
                    ? "RBAC Level 2: Dispatch/HITL enabled; PII masked."
                    : "Read-only observer; write endpoints return HTTP 403."}
              </p>
            </div>
          </div>

          <h4 className="mt-4 text-xs font-bold text-slate-100">
            Masking Settings
          </h4>
          <dl className="mt-2.5 space-y-2.5 text-xs">
            <div>
              <dt className="font-semibold text-slate-300">
                Supplier Contact ({sampleSupplier?.id ?? "SUP-NORTH"}):
              </dt>
              <dd className="mt-0.5 font-mono text-amber-200">
                {sampleSupplier?.contactPhone ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-300">
                Warehouse Manager:
              </dt>
              <dd className="mt-0.5 font-mono text-amber-200">
                {sampleSupplier?.managerName ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-300">
                Warehouse Coordinates:
              </dt>
              <dd className="mt-0.5 font-mono text-amber-200">
                {sampleSupplier?.exactCoordinatesDisplay ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold text-slate-300">
                Driver PII ({sampleVehicle?.callsign ?? "VEH-101"}):
              </dt>
              <dd className="mt-0.5 font-mono text-amber-200">
                {sampleVehicle?.driverName ?? "[REDACTED]"} •{" "}
                {sampleVehicle?.driverPhone ?? "[REDACTED]"}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
