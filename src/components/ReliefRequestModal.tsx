"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, PackagePlus, X } from "lucide-react";
import {
  type CreateReliefRequestInput,
  type DisasterType,
  type RecipientCategory,
  type RequestUrgency,
  type SupplyCategory,
  SUPPLY_UNIT_SPECS,
} from "@/schemas/logistics";

interface ReliefRequestModalProps {
  open: boolean;
  isSubmitting: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (payload: CreateReliefRequestInput) => Promise<void>;
}

interface FormErrors {
  title?: string;
  recipientName?: string;
  quantity?: string;
  idempotencyKey?: string;
  destinationLabel?: string;
}

/**
 * Accessible native <dialog> modal for submitting validated Emergency Relief Requests.
 */
export function ReliefRequestModal({
  open,
  isSubmitting,
  serverError,
  onClose,
  onSubmit,
}: ReliefRequestModalProps): React.ReactElement | null {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const titleInputId = useId();
  const recipientInputId = useId();
  const categorySelectId = useId();
  const urgencySelectId = useId();
  const supplySelectId = useId();
  const quantityInputId = useId();
  const latInputId = useId();
  const lngInputId = useId();
  const destLabelId = useId();
  const disasterSelectId = useId();
  const idempotencyInputId = useId();

  const [title, setTitle] = useState("Emergency Pediatric Trauma Pack");
  const [recipientName, setRecipientName] = useState("Galveston Regional Hospital");
  const [recipientCategory, setRecipientCategory] =
    useState<RecipientCategory>("HOSPITAL");
  const [urgency, setUrgency] = useState<RequestUrgency>("CRITICAL");
  const [supplyCategory, setSupplyCategory] = useState<SupplyCategory>("water");
  const [quantity, setQuantity] = useState("45");
  const [lat, setLat] = useState("29.69");
  const [lng, setLng] = useState("-95.21");
  const [destinationLabel, setDestinationLabel] = useState(
    "Galveston Bay Trauma Ward",
  );
  const [disasterContext, setDisasterContext] = useState<DisasterType>("flood");
  const [idempotencyKey, setIdempotencyKey] = useState("req-galveston-hosp-101");
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open]);

  function validate(): FormErrors {
    const errs: FormErrors = {};
    if (title.trim().length < 3) {
      errs.title = "Title must be at least 3 characters.";
    }
    if (recipientName.trim().length < 2) {
      errs.recipientName = "Recipient organization name is required.";
    }
    const qtyNum = Number(quantity);
    if (!Number.isInteger(qtyNum) || qtyNum < 1) {
      errs.quantity = "Quantity must be a positive whole number.";
    }
    if (idempotencyKey.trim().length < 4) {
      errs.idempotencyKey = "Idempotency key must be at least 4 characters.";
    }
    if (destinationLabel.trim().length < 2) {
      errs.destinationLabel = "Destination label is required.";
    }
    return errs;
  }

  const errors = validate();

  function showError(field: keyof FormErrors): string | undefined {
    if (!submittedOnce && !touched[field]) return undefined;
    return errors[field];
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setSubmittedOnce(true);

    if (Object.keys(errors).length > 0) {
      return;
    }

    const parsedLat = Number(lat);
    const parsedLng = Number(lng);

    await onSubmit({
      title: title.trim(),
      recipientName: recipientName.trim(),
      recipientCategory,
      urgency,
      items: [{ category: supplyCategory, quantity: Number(quantity) }],
      destination: {
        lat: Number.isFinite(parsedLat) ? parsedLat : 29.7,
        lng: Number.isFinite(parsedLng) ? parsedLng : -95.3,
      },
      destinationLabel: destinationLabel.trim(),
      disasterContext,
      idempotencyKey: idempotencyKey.trim(),
      confidenceScore: 0.95,
    });
  }

  function applyDuplicatePreset(): void {
    setTitle("Duplicate Trauma Order Probe");
    setRecipientName("Memorial Trauma Center");
    setRecipientCategory("HOSPITAL");
    setSupplyCategory("water");
    setQuantity("20");
    setIdempotencyKey("seed-hosp-memorial-001");
  }

  function applyImpossiblePreset(): void {
    setTitle("Impossible Cargo Overload Probe");
    setRecipientName("South Sector Staging Depot");
    setRecipientCategory("REGIONAL_DEPOT");
    setSupplyCategory("water");
    setQuantity("9500");
    setIdempotencyKey(`impossible-overload-${Date.now()}`);
  }

  if (!open) {
    return null;
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
      className="m-auto w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700">
            <PackagePlus className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-bold text-slate-900">
              Submit Emergency Relief Request
            </h1>
            <p className="text-xs text-slate-500">
              Evaluated in real time by all 6 logistics &amp; safety agents
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close relief request dialog"
          onClick={onClose}
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4 p-6">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <span className="text-xs font-semibold text-slate-600">
            Guardrail Presets:
          </span>
          <button
            type="button"
            onClick={applyDuplicatePreset}
            className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            Load Duplicate Key Test
          </button>
          <button
            type="button"
            onClick={applyImpossiblePreset}
            className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 hover:bg-rose-100"
          >
            Load Impossible Overload Test
          </button>
        </div>

        {serverError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={titleInputId} className="block text-xs font-semibold text-slate-700">
              Mission Title <span aria-hidden="true">*</span>
            </label>
            <input
              id={titleInputId}
              name="title"
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, title: true }))}
              aria-invalid={Boolean(showError("title"))}
              aria-describedby={showError("title") ? `${titleInputId}-err` : undefined}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
            {showError("title") && (
              <p id={`${titleInputId}-err`} className="mt-1 text-xs text-rose-700">
                {showError("title")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={recipientInputId} className="block text-xs font-semibold text-slate-700">
              Recipient Facility / Team <span aria-hidden="true">*</span>
            </label>
            <input
              id={recipientInputId}
              name="recipientName"
              type="text"
              required
              value={recipientName}
              onChange={(e) => setRecipientName(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, recipientName: true }))}
              aria-invalid={Boolean(showError("recipientName"))}
              aria-describedby={
                showError("recipientName") ? `${recipientInputId}-err` : undefined
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
            {showError("recipientName") && (
              <p id={`${recipientInputId}-err`} className="mt-1 text-xs text-rose-700">
                {showError("recipientName")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={categorySelectId} className="block text-xs font-semibold text-slate-700">
              Recipient Category
            </label>
            <select
              id={categorySelectId}
              name="recipientCategory"
              value={recipientCategory}
              onChange={(e) =>
                setRecipientCategory(e.target.value as RecipientCategory)
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="HOSPITAL">Hospital (P1 Life-Critical)</option>
              <option value="RESCUE_TEAM">Rescue Team (P1 Life-Critical)</option>
              <option value="VULNERABLE_SHELTER">
                Vulnerable Shelter (P1 Life-Critical)
              </option>
              <option value="GENERAL_CLINIC">General Clinic (P2)</option>
              <option value="REGIONAL_DEPOT">Regional Depot (P3)</option>
            </select>
          </div>

          <div>
            <label htmlFor={urgencySelectId} className="block text-xs font-semibold text-slate-700">
              Urgency Level
            </label>
            <select
              id={urgencySelectId}
              name="urgency"
              value={urgency}
              onChange={(e) => setUrgency(e.target.value as RequestUrgency)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MODERATE">MODERATE</option>
            </select>
          </div>

          <div>
            <label htmlFor={supplySelectId} className="block text-xs font-semibold text-slate-700">
              Essential Supply Item
            </label>
            <select
              id={supplySelectId}
              name="supplyCategory"
              value={supplyCategory}
              onChange={(e) => setSupplyCategory(e.target.value as SupplyCategory)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {(Object.keys(SUPPLY_UNIT_SPECS) as SupplyCategory[]).map((key) => (
                <option key={key} value={key}>
                  {SUPPLY_UNIT_SPECS[key].label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={quantityInputId} className="block text-xs font-semibold text-slate-700">
              Quantity (Units) <span aria-hidden="true">*</span>
            </label>
            <input
              id={quantityInputId}
              name="quantity"
              type="text"
              inputMode="numeric"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, quantity: true }))}
              aria-invalid={Boolean(showError("quantity"))}
              aria-describedby={
                showError("quantity") ? `${quantityInputId}-err` : undefined
              }
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
            {showError("quantity") && (
              <p id={`${quantityInputId}-err`} className="mt-1 text-xs text-rose-700">
                {showError("quantity")}
              </p>
            )}
          </div>

          <div>
            <label htmlFor={destLabelId} className="block text-xs font-semibold text-slate-700">
              Destination Label
            </label>
            <input
              id={destLabelId}
              name="destinationLabel"
              type="text"
              required
              value={destinationLabel}
              onChange={(e) => setDestinationLabel(e.target.value)}
              onBlur={() =>
                setTouched((t) => ({ ...t, destinationLabel: true }))
              }
              aria-invalid={Boolean(showError("destinationLabel"))}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor={disasterSelectId} className="block text-xs font-semibold text-slate-700">
              Active Disaster Context
            </label>
            <select
              id={disasterSelectId}
              name="disasterContext"
              value={disasterContext}
              onChange={(e) => setDisasterContext(e.target.value as DisasterType)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="flood">Flood Inundation</option>
              <option value="cyclone">Cyclone / Storm Surge</option>
              <option value="earthquake">Earthquake</option>
              <option value="wildfire">Wildfire</option>
              <option value="supply_disruption">Major Supply Disruption</option>
            </select>
          </div>

          <div>
            <label htmlFor={latInputId} className="block text-xs font-semibold text-slate-700">
              Destination Latitude
            </label>
            <input
              id={latInputId}
              name="lat"
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>

          <div>
            <label htmlFor={lngInputId} className="block text-xs font-semibold text-slate-700">
              Destination Longitude
            </label>
            <input
              id={lngInputId}
              name="lng"
              type="text"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
            />
          </div>
        </div>

        <div>
          <label htmlFor={idempotencyInputId} className="block text-xs font-semibold text-slate-700">
            Idempotency Key (Duplicate Order Guard) <span aria-hidden="true">*</span>
          </label>
          <input
            id={idempotencyInputId}
            name="idempotencyKey"
            type="text"
            required
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={idempotencyKey}
            onChange={(e) => setIdempotencyKey(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, idempotencyKey: true }))}
            aria-invalid={Boolean(showError("idempotencyKey"))}
            aria-describedby={`${idempotencyInputId}-hint`}
            className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
          />
          <p id={`${idempotencyInputId}-hint`} className="mt-1 text-xs text-slate-500">
            Reusing an existing key triggers duplicate-order rejection.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-sky-700 disabled:opacity-60"
          >
            {isSubmitting ? "Running 6-Agent Swarm..." : "Evaluate & Dispatch Order"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
