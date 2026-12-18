"use client";

import React, { useId, useMemo, useState } from "react";
import { AlertTriangle, Download, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { verifyAuditChain } from "@/lib/cryptoHash";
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
 * View 3: Immutable SHA-256 Audit Log & System Security Inspector on white surfaces.
 */
export function AuditSecurityView({
  auditLog,
  chainValid,
  chainReason,
  role,
  suppliers,
  vehicles,
}: AuditSecurityViewProps): React.ReactElement {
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
        if (actionFilter !== "ALL" && entry.actionType !== actionFilter) return false;
        if (outcomeFilter !== "ALL" && entry.outcome !== outcomeFilter) return false;
        if (freshnessFilter !== "ALL" && entry.freshnessStatus !== freshnessFilter) {
          return false;
        }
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
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);

  function handleVerifyNow(): void {
    const check = verifyAuditChain(auditLog);
    setVerifyNotice(
      check.valid
        ? `Verified ${check.checkedCount} SHA-256 ledger blocks with zero tampering.`
        : `Integrity alert: ${check.reason}`,
    );
  }

  function handleExportJson(): void {
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), role, entries: filteredEntries }, null, 2)],
      { type: "application/json" },
    );
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ares-audit-ledger-${role.toLowerCase()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Immutable Audit Log &amp; System Security
          </h2>
          <p className="text-xs text-slate-500">
            Cryptographically chained event ledger and role-based PII masking status
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleVerifyNow}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Verify Chain Integrity
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export JSON
          </button>
        </div>
      </div>

      {verifyNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
        >
          <span>{verifyNotice}</span>
          <button
            type="button"
            onClick={() => setVerifyNotice(null)}
            className="font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Top Full-Width Summary + Security Notice Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Immutable Event Ledger (SHA-256 Chained)
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <p className="text-2xl font-bold tabular-nums text-slate-900">
                  {auditLog.length}
                </p>
                <p className="text-xs text-slate-500">Logged Events</p>
              </div>
              <div>
                <p className="text-2xl font-bold tabular-nums text-amber-600">
                  {staleCount}
                </p>
                <p className="text-xs text-slate-500">Stale Feeds Flagged</p>
              </div>
              <div>
                <p
                  className={`flex items-center gap-1.5 text-lg font-bold ${
                    chainValid ? "text-emerald-700" : "text-rose-700"
                  }`}
                >
                  <ShieldCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                  {chainValid ? "SHA-256 Verified" : "Tamper Alert"}
                </p>
                <p className="text-xs text-slate-500">
                  Chain Integrity ({auditLog.length} blocks)
                </p>
              </div>
            </div>
          </div>

          <div
            role="status"
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs lg:col-span-5"
          >
            <p className="flex items-center gap-2 font-bold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              Security Notice
            </p>
            <p className="mt-1 leading-relaxed text-amber-800">
              {isAdmin
                ? "Admin clearance active: full supplier contacts, exact coordinates, and driver PII are visible."
                : `Supplier phone numbers, exact warehouse coordinates, and driver identity records are masked ([REDACTED]) under ${role} access.`}
            </p>
          </div>
        </div>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section
          aria-labelledby={ledgerHeadingId}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-9"
        >
          <h3 id={ledgerHeadingId} className="mb-3 text-sm font-bold text-slate-900">
            Cryptographic Event Stream
          </h3>

          <div role="search" aria-label="Filter audit records">
            <div className="grid grid-cols-1 gap-3 border-b border-slate-100 pb-4 sm:grid-cols-2 lg:grid-cols-5">
              <div>
                <label htmlFor={searchId} className="block text-xs font-medium text-slate-600">
                  Search
                </label>
                <input
                  id={searchId}
                  type="search"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Actor, action, rationale..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white"
                />
              </div>

              <div>
                <label htmlFor={actorFilterId} className="block text-xs font-medium text-slate-600">
                  Actor
                </label>
                <select
                  id={actorFilterId}
                  value={actorFilter}
                  onChange={(e) => setActorFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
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
                <label htmlFor={actionFilterId} className="block text-xs font-medium text-slate-600">
                  Action
                </label>
                <select
                  id={actionFilterId}
                  value={actionFilter}
                  onChange={(e) => setActionFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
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
                <label htmlFor={outcomeFilterId} className="block text-xs font-medium text-slate-600">
                  Outcome
                </label>
                <select
                  id={outcomeFilterId}
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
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
                <label htmlFor={freshnessFilterId} className="block text-xs font-medium text-slate-600">
                  Freshness
                </label>
                <select
                  id={freshnessFilterId}
                  value={freshnessFilter}
                  onChange={(e) => setFreshnessFilter(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900"
                >
                  <option value="ALL">All Freshness</option>
                  <option value="FRESH">FRESH</option>
                  <option value="STALE">STALE</option>
                  <option value="UNCERTAIN">UNCERTAIN</option>
                  <option value="STALE_AND_UNCERTAIN">STALE_AND_UNCERTAIN</option>
                </select>
              </div>
            </div>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="mt-4 max-h-[460px] overflow-auto rounded-xl border border-slate-200 bg-white"
          >
            <table className="w-full border-collapse text-left text-xs text-slate-700">
              <caption
                id={tableCaptionId}
                className="border-b border-slate-100 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-700"
              >
                Immutable SHA-256 Chained Audit Log ({filteredEntries.length} records)
              </caption>
              <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Timestamp</th>
                  <th scope="col" className="px-3 py-2.5">Actor</th>
                  <th scope="col" className="px-3 py-2.5">Action</th>
                  <th scope="col" className="px-3 py-2.5">Rationale</th>
                  <th scope="col" className="px-3 py-2.5">Freshness</th>
                  <th scope="col" className="px-3 py-2.5">Outcome</th>
                  <th scope="col" className="px-3 py-2.5">Integrity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80">
                    <th
                      scope="row"
                      className="px-3 py-2.5 font-mono text-[11px] font-semibold whitespace-nowrap text-slate-900"
                    >
                      #{entry.sequence} {entry.timestamp.slice(11, 19)}Z
                    </th>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">
                        {entry.actor}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          entry.outcome === "BLOCKED" || entry.outcome === "REJECTED"
                            ? "border-rose-200 bg-rose-50 text-rose-800"
                            : entry.outcome === "WARNING" || entry.outcome === "PENDING"
                              ? "border-amber-200 bg-amber-50 text-amber-900"
                              : "border-sky-200 bg-sky-50 text-sky-800"
                        }`}
                      >
                        {entry.actionType}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 min-w-[220px] text-slate-700 leading-relaxed">
                      {entry.rationale}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          entry.freshnessStatus === "FRESH"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            entry.freshnessStatus === "FRESH"
                              ? "bg-emerald-500"
                              : "bg-amber-500"
                          }`}
                          aria-hidden="true"
                        />
                        {entry.freshnessStatus}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          entry.outcome === "APPROVED" || entry.outcome === "SUCCESS"
                            ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                            : entry.outcome === "BLOCKED" || entry.outcome === "REJECTED"
                              ? "border-rose-200 bg-rose-50 text-rose-800"
                              : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        {entry.outcome}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-700">
                        <Lock className="h-3 w-3 text-sky-600" aria-hidden="true" />
                        {entry.hash.slice(0, 6)}…{entry.hash.slice(-4)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs text-slate-500">
            Showing {filteredEntries.length} of {auditLog.length} cryptographic ledger entries
          </p>
        </section>

        {/* Right Security & RBAC Controls Sidebar */}
        <aside
          aria-labelledby={rbacHeadingId}
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-3"
        >
          <h3 id={rbacHeadingId} className="text-sm font-bold text-slate-900">
            Security &amp; RBAC Controls
          </h3>

          <div className="mt-3 space-y-3 border-b border-slate-100 pb-4 text-xs">
            <div>
              <p className="font-medium text-slate-500">Latest Block Hash</p>
              <p className="mt-1 flex items-center gap-1.5 font-mono font-semibold text-emerald-700">
                <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                {latestHash ? `${latestHash.slice(0, 6)}…${latestHash.slice(-4)}` : "GENESIS"}
              </p>
            </div>

            <div>
              <p className="font-medium text-slate-500">Audit Chain Validation</p>
              <p className="mt-1 font-semibold text-slate-900">
                {chainValid ? `Chain Verified (${auditLog.length} blocks)` : "Tamper Alert"}
              </p>
              <p className="mt-0.5 text-xs text-slate-500">{chainReason}</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="flex items-center gap-1.5 font-bold text-slate-900">
                {isAdmin ? (
                  <Eye className="h-4 w-4 text-sky-600" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-4 w-4 text-amber-600" aria-hidden="true" />
                )}
                Role: {role}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {role === "Admin"
                  ? "Unrestricted command & unmasked PII clearance."
                  : role === "Operator"
                    ? "Dispatch & HITL approvals enabled; PII masked."
                    : "Read-only observer; write endpoints return HTTP 403."}
              </p>
            </div>
          </div>

          <h4 className="mt-4 text-xs font-bold uppercase tracking-wide text-slate-500">
            Masking Preview
          </h4>
          <dl className="mt-3 space-y-2.5 text-xs">
            <div>
              <dt className="font-medium text-slate-500">
                Supplier Contact ({sampleSupplier?.id ?? "SUP-NORTH"})
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                {sampleSupplier?.contactPhone ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">Warehouse Manager</dt>
              <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                {sampleSupplier?.managerName ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">Warehouse Coordinates</dt>
              <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                {sampleSupplier?.exactCoordinatesDisplay ?? "[REDACTED]"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-slate-500">
                Driver PII ({sampleVehicle?.callsign ?? "VEH-101"})
              </dt>
              <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                {sampleVehicle?.driverName ?? "[REDACTED]"} ·{" "}
                {sampleVehicle?.driverPhone ?? "[REDACTED]"}
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </div>
  );
}
