"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  MapPin,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";

interface GoogleMapsKeyModalProps {
  open: boolean;
  currentKey: string;
  currentMapId: string;
  services: {
    gemini: boolean;
    maps: boolean;
    firebase: boolean;
  };
  authError: string | null;
  onClose: () => void;
  onSave: (apiKey: string, mapId: string) => void;
}

/**
 * Accessible modal for configuring Google Maps API key & inspecting live backend service status.
 */
export function GoogleMapsKeyModal({
  open,
  currentKey,
  currentMapId,
  services,
  authError,
  onClose,
  onSave,
}: GoogleMapsKeyModalProps): React.ReactElement | null {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const keyInputId = useId();
  const mapIdInputId = useId();

  const [draftKey, setDraftKey] = useState(currentKey);
  const [draftMapId, setDraftMapId] = useState(currentMapId);
  const [showKey, setShowKey] = useState(false);
  const [showGuide, setShowGuide] = useState(!currentKey && !services.maps);
  const [validationMsg, setValidationMsg] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    } else if (!open && dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [open]);

  if (!open) {
    return null;
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>): void {
    e.preventDefault();
    const cleaned = draftKey.trim();
    if (cleaned.length < 10) {
      setValidationMsg(
        "Please paste a valid Google Maps JavaScript API key (usually starts with AIza).",
      );
      return;
    }
    setValidationMsg(null);
    onSave(cleaned, draftMapId.trim());
    onClose();
  }

  function handleDisconnect(): void {
    setDraftKey("");
    setDraftMapId("");
    setValidationMsg(null);
    onSave("", "");
    onClose();
  }

  const mapsConnected = Boolean(currentKey.trim() || services.maps);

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
      className="m-auto w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-200 bg-sky-50 text-sky-700">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-bold text-slate-900">
              Google Maps &amp; Backend Integrations
            </h1>
            <p className="text-xs text-slate-500">
              Connect your Google Maps API key for live satellite, traffic &amp; Street View
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close Google Maps configuration dialog"
          onClick={onClose}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4 p-6">
        {/* Live Integration Status Strip */}
        <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div className="rounded-lg bg-white p-2.5 border border-slate-200/80">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-sky-600" aria-hidden="true" />
              Maps
            </p>
            <p
              className={`mt-1 text-[11px] font-semibold ${
                mapsConnected ? "text-emerald-700" : "text-slate-500"
              }`}
            >
              {mapsConnected ? "Live Tiles Active" : "Vector Fallback"}
            </p>
          </div>
          <div className="rounded-lg bg-white p-2.5 border border-slate-200/80">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Sparkles className="h-3.5 w-3.5 text-violet-600" aria-hidden="true" />
              Gemini AI
            </p>
            <p
              className={`mt-1 text-[11px] font-semibold ${
                services.gemini ? "text-emerald-700" : "text-slate-500"
              }`}
            >
              {services.gemini ? "Live Reasoning" : "Deterministic"}
            </p>
          </div>
          <div className="rounded-lg bg-white p-2.5 border border-slate-200/80">
            <p className="flex items-center gap-1.5 font-semibold text-slate-700">
              <Database className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              Ledger
            </p>
            <p
              className={`mt-1 text-[11px] font-semibold ${
                services.firebase ? "text-emerald-700" : "text-slate-500"
              }`}
            >
              {services.firebase ? "Firestore Live" : "In-Memory Sync"}
            </p>
          </div>
        </div>

        {(authError || validationMsg) && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {validationMsg ?? authError}
          </div>
        )}

        {services.maps && !currentKey && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>
              Environment key (<code className="font-mono">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code>) is active. You can override it below for this browser.
            </span>
          </div>
        )}

        <div>
          <label
            htmlFor={keyInputId}
            className="block text-xs font-semibold text-slate-700"
          >
            Google Maps JavaScript API Key
          </label>
          <div className="relative mt-1.5">
            <input
              id={keyInputId}
              type={showKey ? "text" : "password"}
              autoFocus
              value={draftKey}
              onChange={(e) => {
                setDraftKey(e.target.value);
                setValidationMsg(null);
              }}
              placeholder="Paste your AIza... API key here"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500"
            />
            <button
              type="button"
              onClick={() => setShowKey((v) => !v)}
              aria-label={showKey ? "Hide API key" : "Show API key"}
              className="absolute inset-y-0 right-2 flex items-center rounded-md px-1.5 text-slate-500 hover:text-slate-800"
            >
              {showKey ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-slate-500">
            Stored only in this browser&apos;s local storage so live map tiles stay active across refreshes.
          </p>
        </div>

        <div>
          <label
            htmlFor={mapIdInputId}
            className="block text-xs font-semibold text-slate-700"
          >
            Custom Map ID <span className="font-normal text-slate-500">(optional)</span>
          </label>
          <div className="relative mt-1.5">
            <MapPin
              className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              id={mapIdInputId}
              type="text"
              value={draftMapId}
              onChange={(e) => setDraftMapId(e.target.value)}
              placeholder="DEMO_MAP_ID"
              spellCheck={false}
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3.5 pl-9 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-500"
            />
          </div>
        </div>

        {/* Collapsible 30-second guide */}
        <div className="rounded-xl border border-slate-200 bg-slate-50">
          <button
            type="button"
            aria-expanded={showGuide}
            onClick={() => setShowGuide((v) => !v)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800"
          >
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-sky-600" aria-hidden="true" />
              How to get &amp; configure your Google Maps API key
            </span>
            {showGuide ? (
              <ChevronUp className="h-4 w-4 text-slate-500" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden="true" />
            )}
          </button>
          {showGuide && (
            <div className="space-y-1.5 border-t border-slate-200 px-3.5 py-3 text-xs text-slate-600">
              <p>
                1. Open{" "}
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-sky-700 underline hover:text-sky-800"
                >
                  Google Cloud Credentials
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>{" "}
                and enable <strong>Maps JavaScript API</strong>.
              </p>
              <p>
                2. If adding HTTP referrer restrictions, allow{" "}
                <code className="font-mono text-slate-800">https://emergency-dusky-nu.vercel.app/*</code> and{" "}
                <code className="font-mono text-slate-800">http://localhost:3000/*</code>.
              </p>
              <p>
                3. Paste your key above for instant browser activation, or set{" "}
                <code className="font-mono text-slate-800">NEXT_PUBLIC_GOOGLE_MAPS_API_KEY</code> in{" "}
                <code className="font-mono text-slate-800">.env.local</code> / Vercel settings (never commit keys to{" "}
                <code className="font-mono text-slate-800">.env.example</code>).
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
          {currentKey ? (
            <button
              type="button"
              onClick={handleDisconnect}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Remove Saved Key
            </button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-sky-700"
            >
              Save &amp; Activate Map
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
