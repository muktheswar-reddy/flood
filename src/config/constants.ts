/**
 * Centralized configuration constants for the Emergency Response & Supply Chain Swarm.
 * All magic numbers, domain literals, and threshold values are defined here as `as const`
 * for maximum type safety and single-source-of-truth maintenance.
 */

import type { SupplyCategory, RecipientCategory, RequestUrgency } from "@/schemas/logistics";

/**
 * Freshness & Confidence Guardrails
 * Used by evaluateFreshness() and freshness.ts
 */
export const FRESHNESS = {
  DEFAULT_THRESHOLD_MINUTES: 15,
  DEFAULT_CONFIDENCE_THRESHOLD: 0.75,
  ENV_FRESHNESS_KEY: "FRESHNESS_THRESHOLD_MINUTES",
  ENV_CONFIDENCE_KEY: "CONFIDENCE_THRESHOLD",
} as const;

/**
 * Scarcity & Allocation Thresholds
 * Used by supplyAgent.ts for reserve/release logic
 */
export const SCARCITY = {
  DEFAULT_THRESHOLD_PCT: 20,
  DEFAULT_RESERVATION_TIMEOUT_MS: 5 * 60_000, // 5 minutes
} as const;

/**
 * Priority Weights & Ranking
 * Used by freshness.ts sortReliefRequestsByPriority()
 */
export const PRIORITY = {
  URGENCY_WEIGHT: {
    CRITICAL: 1,
    HIGH: 2,
    MODERATE: 3,
  } as const satisfies Record<RequestUrgency, number>,

  RECIPIENT_PRIORITY_RANK: {
    HOSPITAL: 1,
    RESCUE_TEAM: 1,
    VULNERABLE_SHELTER: 1,
    GENERAL_CLINIC: 2,
    REGIONAL_DEPOT: 3,
  } as const satisfies Record<RecipientCategory, 1 | 2 | 3>,

  MAX_PRIORITY_RANK: 3,
  MIN_PRIORITY_RANK: 1,
} as const;

/**
 * HTTP & API Configuration
 * Used by security.ts and all route handlers
 */
export const HTTP = {
  STATUS: {
    OK: 200,
    CREATED: 201,
    BAD_REQUEST: 400,
    UNAUTHORIZED: 401,
    FORBIDDEN: 403,
    NOT_FOUND: 404,
    TOO_MANY_REQUESTS: 429,
    INTERNAL_SERVER_ERROR: 500,
  } as const,

  RATE_LIMIT: {
    STATE_WINDOW_MS: 60_000,
    STATE_MAX_REQUESTS: 180,
    SIMULATE_WINDOW_MS: 60_000,
    SIMULATE_MAX_REQUESTS: 60,
    REQUESTS_WINDOW_MS: 60_000,
    REQUESTS_MAX_REQUESTS: 90,
    APPROVALS_WINDOW_MS: 60_000,
    APPROVALS_MAX_REQUESTS: 60,
    AUDIT_WINDOW_MS: 60_000,
    AUDIT_MAX_REQUESTS: 90,
  } as const,

  CACHE: {
    NO_STORE: "no-store",
  } as const,
} as const;

/**
 * Audit & Crypto Configuration
 * Used by cryptoHash.ts and audit logging
 */
export const AUDIT = {
  HASH_ALGORITHM: "SHA-256",
  HASH_ENCODING: "hex" as const,
  PREVIOUS_HASH_FALLBACK: "0".repeat(64),
  MAX_AUDIT_MESSAGES: 1000,
} as const;

/**
 * Google Maps Configuration
 * Used by DispatchHazardMap.tsx and googleMapsLoader.ts
 */
export const MAPS = {
  DEFAULT_CENTER: { lat: 29.72, lng: -95.28 } as const,
  DEFAULT_ZOOM: 10,
  MIN_ZOOM: 7,
  MAX_ZOOM: 17,
  MAP_ID_FALLBACK: "DEMO_MAP_ID",
  MAP_SCRIPT_URL: "https://maps.googleapis.com/maps/api/js",
  MAP_SCRIPT_PARAMS: {
    v: "weekly",
    loading: "async",
  } as const,

  BOUNDS: {
    minLat: 29.32,
    maxLat: 29.98,
    minLng: -95.68,
    maxLng: -94.78,
  } as const,

  SVG: {
    WIDTH: 780,
    HEIGHT: 500,
    MARGIN: 32,
  } as const,

  DRONE: {
    RECON_POSITION: { lat: 29.738, lng: -95.295 } as const,
    CORRIDOR_PATH: [
      { lat: 29.83, lng: -95.46 },
      { lat: 29.738, lng: -95.295 },
      { lat: 29.77, lng: -95.13 },
      { lat: 29.66, lng: -95.32 },
    ] as const,
  } as const,

  STYLE: {
    DARK: {
      bg: "#0c141d",
      block: "#13202a",
      road: "#293948",
      river: "#17324b",
    },
    TERRAIN: {
      bg: "#0f1713",
      block: "#16241d",
      road: "#2c3d34",
      river: "#183649",
    },
    ROADMAP: {
      bg: "#090f1c",
      block: "#111b2e",
      road: "#24344d",
      river: "#152b44",
    },
  } as const,

  MODE: ["hybrid", "roadmap", "terrain"] as const,

  MARKER: {
    HAZARD_CRITICAL: { stroke: "#ef4444", fill: "#ef4444", opacity: 0.3 },
    HAZARD_WARNING: { stroke: "#f59e0b", fill: "#f59e0b", opacity: 0.24 },
    ROADBLOCK: { bg: "#b91c1c", stroke: "#fef2f2" },
    SUPPLIER: { bg: "#10b981", stroke: "#ecfdf5", label: "H" },
    VEHICLE_ALERT: { bg: "#d97706", stroke: "#eff6ff", label: "T" },
    VEHICLE_NORMAL: { bg: "#2563eb", stroke: "#eff6ff", label: "T" },
    REQUEST_P1: { bg: "#ef4444", stroke: "#ffffff" },
    REQUEST_OTHER: { bg: "#a855f7", stroke: "#ffffff" },
    DRONE: { bg: "#7e22ce", stroke: "#f3e8ff", label: "D1" },
    CUSTOM: { bg: "#22d3ee", stroke: "#22d3ee" },
  } as const,
} as const;

/**
 * Debounce & Timing Configuration
 * Used by CommandCenter.tsx and UI components
 */
export const TIMING = {
  DEBOUNCE_MS: 150,
  POLLING_INTERVAL_MS: 30_000,
  AUTO_REFRESH_MS: 10_000,
  ANIMATION_DURATION_MS: 200,
} as const;

/**
 * Simulation Action Types
 * Used by orchestrator.ts and route handlers
 */
export const SIMULATION_ACTIONS = [
  "TRIGGER_FLOOD_HAZARD",
  "INJECT_STALE_FAULTS",
  "TRIGGER_SCARCE_MEDICAL",
  "RESET_DEMO",
] as const;

/**
 * Supply Unit Specifications
 * Used by orchestrator.ts for weight/volume calculations
 */
export const SUPPLY_SPECS: Record<
  SupplyCategory,
  { label: string; unitWeightKg: number; unitVolumeM3: number }
> = {
  food: { label: "Food Rations (Cases)", unitWeightKg: 12, unitVolumeM3: 0.04 },
  water: { label: "Potable Water (20L Jerrycans)", unitWeightKg: 20, unitVolumeM3: 0.03 },
  medicines: { label: "Critical Medicines (Cold-Chain Packs)", unitWeightKg: 4, unitVolumeM3: 0.015 },
  fuel: { label: "Emergency Diesel/Fuel (25L Drums)", unitWeightKg: 22, unitVolumeM3: 0.035 },
  blankets: { label: "Thermal Relief Blankets (Bales)", unitWeightKg: 8, unitVolumeM3: 0.05 },
  medical_kits: { label: "Trauma Medical Kits (Units)", unitWeightKg: 6, unitVolumeM3: 0.025 },
} as const;

/**
 * Agent Status Colors & Labels
 * Used by CommandCenter.tsx agent status grid
 */
export const AGENT_STATUS_STYLE = {
  VERIFIED: { dot: "bg-emerald-400", badge: "ACTIVE", label: "ACTIVE" },
  WARNING: { dot: "bg-amber-400", badge: "WARNING", label: "WARNING" },
  BLOCKED: { dot: "bg-red-500", badge: "BLOCKED", label: "BLOCKED" },
  ANALYZING: { dot: "bg-slate-400", badge: "ANALYZING", label: "ANALYZING" },
  IDLE: { dot: "bg-slate-400", badge: "IDLE", label: "IDLE" },
} as const;

/**
 * Request Status Colors
 * Used by CommandCenter.tsx request cards
 */
export const REQUEST_STATUS_STYLE = {
  PENDING_APPROVAL: { border: "border-l-red-500", text: "text-amber-300" },
  BLOCKED: { border: "border-l-red-500", text: "text-red-300" },
  REROUTED: { border: "border-l-cyan-400", text: "text-cyan-300" },
  DISPATCHED: { border: "border-l-emerald-400", text: "text-emerald-300" },
  APPROVED: { border: "border-l-emerald-400", text: "text-emerald-300" },
  DEFAULT: { border: "border-l-amber-400", text: "text-red-300" },
} as const;

/**
 * Priority Badge Styles
 * Used by CommandCenter.tsx request cards
 */
export const PRIORITY_BADGE_STYLE = {
  1: "bg-red-700 text-white",
  2: "bg-amber-900 text-amber-100 border border-amber-500/60",
  3: "bg-slate-800 text-slate-200",
} as const;

/**
 * Redaction Token
 * Used by security.ts for PII masking
 */
export const REDACTION = {
  TOKEN: "[REDACTED]",
} as const;

/**
 * UUID Prefix Mappings
 * Used by orchestrator.ts makeUid()
 */
export const UID_PREFIX = {
  REQUEST: "REQ",
  APPROVAL: "APR",
  MESSAGE: "MSG",
  AUDIT: "AUD",
  WEATHER: "WX-FLASH",
  ROAD_CLOSURE: "RC",
  VEHICLE: "VEH",
  SUPPLIER: "SUP",
} as const;

/**
 * All configuration merged into a single frozen object for convenient imports.
 * Use individual namespaces above for tree-shaking friendly imports.
 */
export const CONFIG = {
  FRESHNESS,
  SCARCITY,
  PRIORITY,
  HTTP,
  AUDIT,
  MAPS,
  TIMING,
  SIMULATION_ACTIONS,
  SUPPLY_SPECS,
  AGENT_STATUS_STYLE,
  REQUEST_STATUS_STYLE,
  PRIORITY_BADGE_STYLE,
  REDACTION,
  UID_PREFIX,
} as const;