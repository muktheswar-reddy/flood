import { z } from "zod";

export const CoordinatesSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type Coordinates = z.infer<typeof CoordinatesSchema>;

export const SupplyCategorySchema = z.enum([
  "food",
  "water",
  "medicines",
  "fuel",
  "blankets",
  "medical_kits",
]);
export type SupplyCategory = z.infer<typeof SupplyCategorySchema>;

export const DisasterTypeSchema = z.enum([
  "flood",
  "cyclone",
  "earthquake",
  "wildfire",
  "supply_disruption",
]);
export type DisasterType = z.infer<typeof DisasterTypeSchema>;

export const SeverityLevelSchema = z.enum([
  "LOW",
  "MODERATE",
  "ELEVATED",
  "CRITICAL",
]);
export type SeverityLevel = z.infer<typeof SeverityLevelSchema>;

export const FreshnessStatusSchema = z.enum([
  "FRESH",
  "STALE",
  "UNCERTAIN",
  "STALE_AND_UNCERTAIN",
]);
export type FreshnessStatus = z.infer<typeof FreshnessStatusSchema>;

export const UserRoleSchema = z.enum(["Admin", "Operator", "Viewer"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

/** Stream 1: Real-time Weather & Hazard Feed */
export const RoadClosureSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(160),
  coordinates: CoordinatesSchema,
  reason: z.string().min(1).max(200),
});
export type RoadClosure = z.infer<typeof RoadClosureSchema>;

export const WeatherHazardFeedSchema = z.object({
  id: z.string().min(1).max(64),
  hazardType: DisasterTypeSchema,
  title: z.string().min(1).max(160),
  severity: SeverityLevelSchema,
  polygon: z.array(CoordinatesSchema).min(3),
  roadClosures: z.array(RoadClosureSchema),
  confidenceScore: z.number().min(0).max(1),
  timestamp: z.string().datetime(),
  source: z.string().min(1).max(120),
});
export type WeatherHazardFeed = z.infer<typeof WeatherHazardFeedSchema>;

/** Stream 2: Regional Supplier & Warehouse Inventory */
export const InventoryItemStockSchema = z.object({
  available: z.number().int().min(0),
  reserved: z.number().int().min(0),
  capacity: z.number().int().min(1),
  scarcityThresholdPct: z.number().min(1).max(100).default(20),
});
export type InventoryItemStock = z.infer<typeof InventoryItemStockSchema>;

export const SupplierWarehouseSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(140),
  region: z.string().min(1).max(80),
  coordinates: CoordinatesSchema,
  exactCoordinatesDisplay: z.string().min(1).max(80),
  contactPhone: z.string().min(1).max(40),
  managerName: z.string().min(1).max(100),
  coordinatesPrecision: z.enum(["EXACT", "MASKED"]).default("EXACT"),
  timestamp: z.string().datetime(),
  confidenceScore: z.number().min(0).max(1),
  inventory: z.record(SupplyCategorySchema, InventoryItemStockSchema),
});
export type SupplierWarehouse = z.infer<typeof SupplierWarehouseSchema>;

/** Stream 3: Vehicle Fleet Telemetry */
export const VehicleClearanceSchema = z.enum([
  "HIGH_CLEARANCE_4WD",
  "AMPHIBIOUS_RESCUE",
  "STANDARD_TRUCK",
  "REFRIGERATED_VAN",
]);
export type VehicleClearance = z.infer<typeof VehicleClearanceSchema>;

export const VehicleReadinessSchema = z.enum([
  "READY",
  "EN_ROUTE",
  "DELAYED",
  "MAINTENANCE",
]);
export type VehicleReadiness = z.infer<typeof VehicleReadinessSchema>;

export const VehicleTelemetrySchema = z.object({
  id: z.string().min(1).max(64),
  callsign: z.string().min(1).max(40),
  driverName: z.string().min(1).max(100),
  driverPhone: z.string().min(1).max(40),
  coordinates: CoordinatesSchema,
  heading: z.number().min(0).max(360),
  payloadCapacityKg: z.number().positive(),
  currentPayloadKg: z.number().min(0),
  volumeCapacityM3: z.number().positive(),
  clearanceType: VehicleClearanceSchema,
  fuelPct: z.number().min(0).max(100),
  readiness: VehicleReadinessSchema,
  delayMinutes: z.number().int().min(0),
  timestamp: z.string().datetime(),
  confidenceScore: z.number().min(0).max(1),
});
export type VehicleTelemetry = z.infer<typeof VehicleTelemetrySchema>;

/** Stream 4: Emergency Relief Requests */
export const RecipientCategorySchema = z.enum([
  "HOSPITAL",
  "RESCUE_TEAM",
  "VULNERABLE_SHELTER",
  "GENERAL_CLINIC",
  "REGIONAL_DEPOT",
]);
export type RecipientCategory = z.infer<typeof RecipientCategorySchema>;

export const RequestUrgencySchema = z.enum(["CRITICAL", "HIGH", "MODERATE"]);
export type RequestUrgency = z.infer<typeof RequestUrgencySchema>;

export const RequestStatusSchema = z.enum([
  "NEW",
  "EVALUATING",
  "DISPATCHED",
  "REROUTED",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "BLOCKED",
]);
export type RequestStatus = z.infer<typeof RequestStatusSchema>;

export const RequestedSupplyItemSchema = z.object({
  category: SupplyCategorySchema,
  quantity: z.number().int().min(1).max(100000),
  unitWeightKg: z.number().positive(),
  unitVolumeM3: z.number().positive(),
});
export type RequestedSupplyItem = z.infer<typeof RequestedSupplyItemSchema>;

export const ReliefRequestSchema = z.object({
  id: z.string().min(1).max(64),
  idempotencyKey: z.string().min(4).max(128),
  title: z.string().min(3).max(160),
  recipientName: z.string().min(2).max(140),
  recipientCategory: RecipientCategorySchema,
  urgency: RequestUrgencySchema,
  priorityRank: z.number().int().min(1).max(3),
  items: z.array(RequestedSupplyItemSchema).min(1).max(6),
  destination: CoordinatesSchema,
  destinationLabel: z.string().min(2).max(140),
  disasterContext: DisasterTypeSchema,
  requestedAt: z.string().datetime(),
  confidenceScore: z.number().min(0).max(1),
  status: RequestStatusSchema,
  assignedVehicleId: z.string().optional(),
  assignedSupplierId: z.string().optional(),
  freshnessStatus: FreshnessStatusSchema.optional(),
  routeWaypoints: z.array(CoordinatesSchema).optional(),
  detourWaypoints: z.array(CoordinatesSchema).optional(),
  avoidedHazards: z.array(z.string()).optional(),
  etaMinutes: z.number().nonnegative().optional(),
  riskScore: z.number().min(0).max(100).optional(),
  statusReason: z.string().optional(),
});
export type ReliefRequest = z.infer<typeof ReliefRequestSchema>;

export const CreateReliefRequestItemInputSchema = z.object({
  category: SupplyCategorySchema,
  quantity: z.number().int().min(1).max(100000),
});

export const CreateReliefRequestInputSchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(4, "Idempotency key must be at least 4 characters")
    .max(128),
  title: z
    .string()
    .trim()
    .min(3, "Request title must be at least 3 characters")
    .max(160),
  recipientName: z
    .string()
    .trim()
    .min(2, "Recipient name is required")
    .max(140),
  recipientCategory: RecipientCategorySchema,
  urgency: RequestUrgencySchema,
  items: z.array(CreateReliefRequestItemInputSchema).min(1).max(6),
  destination: CoordinatesSchema,
  destinationLabel: z
    .string()
    .trim()
    .min(2, "Destination label is required")
    .max(140),
  disasterContext: DisasterTypeSchema,
  confidenceScore: z.number().min(0).max(1).default(0.94),
});
export type CreateReliefRequestInput = z.infer<
  typeof CreateReliefRequestInputSchema
>;

/** Swarm Agent Telemetry & Messages */
export const AgentNameSchema = z.enum([
  "WEATHER",
  "SUPPLY",
  "VEHICLE",
  "ROUTING",
  "DISPATCH",
  "SUPERVISOR",
]);
export type AgentName = z.infer<typeof AgentNameSchema>;

export const AgentStatusSchema = z.enum([
  "IDLE",
  "ANALYZING",
  "VERIFIED",
  "WARNING",
  "BLOCKED",
]);
export type AgentStatus = z.infer<typeof AgentStatusSchema>;

export const AgentStatusCardSchema = z.object({
  agent: AgentNameSchema,
  status: AgentStatusSchema,
  lastAction: z.string(),
  updatedAt: z.string().datetime(),
});
export type AgentStatusCard = z.infer<typeof AgentStatusCardSchema>;

export const AgentMessageSchema = z.object({
  id: z.string().min(1),
  timestamp: z.string().datetime(),
  agent: AgentNameSchema,
  status: AgentStatusSchema,
  requestId: z.string().optional(),
  summary: z.string(),
  details: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type AgentMessage = z.infer<typeof AgentMessageSchema>;

/** Human-in-the-Loop (HITL) Approval Queue */
export const ApprovalBadgeSchema = z.enum([
  "CRITICAL OVERRIDE",
  "WEATHER WARNING",
  "ROUTING RE-CHECK",
]);
export type ApprovalBadge = z.infer<typeof ApprovalBadgeSchema>;

export const AgentRecommendationSummarySchema = z.object({
  agent: AgentNameSchema,
  verdict: z.string(),
  note: z.string(),
});
export type AgentRecommendationSummary = z.infer<
  typeof AgentRecommendationSummarySchema
>;

export const ApprovalItemSchema = z.object({
  id: z.string().min(1),
  requestId: z.string().min(1),
  requestTitle: z.string().min(1),
  recipientCategory: RecipientCategorySchema,
  badge: ApprovalBadgeSchema,
  riskScore: z.number().min(0).max(100),
  triggerReasons: z.array(z.string()),
  suppliesSummary: z.string(),
  scarcityAlert: z.boolean(),
  scarcityDetails: z.string(),
  assignedVehicleId: z.string(),
  assignedVehicleCallsign: z.string(),
  supplierId: z.string(),
  supplierName: z.string(),
  etaMinutes: z.number().nonnegative(),
  consensusReasoning: z.string(),
  agentRecommendations: z.array(AgentRecommendationSummarySchema),
  routeWaypoints: z.array(CoordinatesSchema),
  detourWaypoints: z.array(CoordinatesSchema),
  avoidedHazards: z.array(z.string()),
  status: z.enum(["PENDING_APPROVAL", "APPROVED", "REJECTED"]),
  createdAt: z.string().datetime(),
  decidedAt: z.string().datetime().optional(),
  decidedBy: z.string().optional(),
  decisionReason: z.string().optional(),
});
export type ApprovalItem = z.infer<typeof ApprovalItemSchema>;

export const ApprovalDecisionInputSchema = z.object({
  approvalId: z.string().trim().min(1, "Approval ID is required"),
  decision: z.enum(["APPROVE", "REJECT"]),
  reason: z.string().trim().max(300).optional(),
  safetyChecksConfirmed: z.boolean().default(false),
});
export type ApprovalDecisionInput = z.infer<typeof ApprovalDecisionInputSchema>;

/** Immutable SHA-256 Audit Ledger */
export const AuditOutcomeSchema = z.enum([
  "SUCCESS",
  "WARNING",
  "BLOCKED",
  "PENDING",
  "APPROVED",
  "REJECTED",
]);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

export const AuditLogEntrySchema = z.object({
  id: z.string().min(1),
  sequence: z.number().int().min(1),
  timestamp: z.string().datetime(),
  actor: z.string().min(1),
  actorRole: UserRoleSchema,
  actionType: z.string().min(1),
  rationale: z.string().min(1),
  freshnessStatus: FreshnessStatusSchema,
  outcome: AuditOutcomeSchema,
  previousHash: z.string().min(16),
  hash: z.string().min(64),
});
export type AuditLogEntry = z.infer<typeof AuditLogEntrySchema>;

/** API Simulation & Audit Query Schemas */
export const SimulationActionSchema = z.object({
  action: z.enum([
    "TRIGGER_FLOOD_HAZARD",
    "INJECT_STALE_FAULTS",
    "TRIGGER_SCARCE_MEDICAL",
    "RESET_DEMO",
  ]),
});
export type SimulationAction = z.infer<typeof SimulationActionSchema>;

export const AuditQuerySchema = z.object({
  search: z.string().max(120).optional(),
  actor: z.string().max(64).optional(),
  actionType: z.string().max(64).optional(),
  outcome: z.string().max(32).optional(),
  freshness: z.string().max(32).optional(),
});
export type AuditQuery = z.infer<typeof AuditQuerySchema>;

/**KPI Summary */
export interface SwarmKpis {
  activeDispatches: number;
  suppliesAllocated: number;
  hazardsAvoided: number;
  pendingApprovals: number;
}

/** Complete Swarm World State */
export const SwarmStateSchema = z.object({
  crisisBanner: z.string(),
  weatherFeeds: z.array(WeatherHazardFeedSchema),
  suppliers: z.array(SupplierWarehouseSchema),
  vehicles: z.array(VehicleTelemetrySchema),
  requests: z.array(ReliefRequestSchema),
  approvals: z.array(ApprovalItemSchema),
  agentStatuses: z.array(AgentStatusCardSchema),
  agentMessages: z.array(AgentMessageSchema),
  auditLog: z.array(AuditLogEntrySchema),
  processedIdempotencyKeys: z.array(z.string()),
  hazardsAvoidedCount: z.number().int().min(0),
  lastUpdatedAt: z.string().datetime(),
  geminiActive: z.boolean(),
});
export type SwarmState = z.infer<typeof SwarmStateSchema>;

/** Standard unit weights & volumes per supply category */
export const SUPPLY_UNIT_SPECS: Record<
  SupplyCategory,
  { label: string; unitWeightKg: number; unitVolumeM3: number }
> = {
  food: { label: "Food Rations (Cases)", unitWeightKg: 12, unitVolumeM3: 0.04 },
  water: { label: "Potable Water (20L Jerrycans)", unitWeightKg: 20, unitVolumeM3: 0.03 },
  medicines: { label: "Critical Medicines (Cold-Chain Packs)", unitWeightKg: 4, unitVolumeM3: 0.015 },
  fuel: { label: "Emergency Diesel/Fuel (25L Drums)", unitWeightKg: 22, unitVolumeM3: 0.035 },
  blankets: { label: "Thermal Relief Blankets (Bales)", unitWeightKg: 8, unitVolumeM3: 0.05 },
  medical_kits: { label: "Trauma Medical Kits (Units)", unitWeightKg: 6, unitVolumeM3: 0.025 },
};

/** Maps recipient category to strict Priority Rank (1 = Life-Critical). */
export function getPriorityRankForRecipient(
  category: RecipientCategory,
): 1 | 2 | 3 {
  if (
    category === "HOSPITAL" ||
    category === "RESCUE_TEAM" ||
    category === "VULNERABLE_SHELTER"
  ) {
    return 1;
  }
  if (category === "GENERAL_CLINIC") {
    return 2;
  }
  return 3;
}
