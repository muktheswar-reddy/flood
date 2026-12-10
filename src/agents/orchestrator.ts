import { createChainedAuditEntry } from "@/lib/cryptoHash";
import { sortReliefRequestsByPriority } from "@/lib/freshness";
import {
  type AgentMessage,
  type AgentStatusCard,
  type ApprovalDecisionInput,
  type AuditLogEntry,
  type CreateReliefRequestInput,
  type ReliefRequest,
  type SwarmKpis,
  type SwarmState,
  type UserRole,
  SUPPLY_UNIT_SPECS,
  getPriorityRankForRecipient,
} from "@/schemas/logistics";
import {
  getInMemorySwarmState,
  persistRecordToFirestore,
  setInMemorySwarmState,
} from "@/services/firebaseService";
import { createInitialSwarmState } from "./seedData";
import { runWeatherHazardAgent } from "./weatherHazardAgent";
import {
  releaseSupplierReservation,
  reserveSupplierStock,
  runSupplyAgent,
} from "./supplyAgent";
import { runVehicleAgent } from "./vehicleAgent";
import {
  monitorActiveDispatchesForReroute,
  runRoutingAgent,
} from "./routingAgent";
import { runDispatchAgent } from "./dispatchAgent";
import { runSupervisorAgent } from "./supervisorAgent";

function makeUid(prefix: string, nowMs: number, count: number): string {
  return `${prefix}-${nowMs.toString(36).toUpperCase()}-${count + 1}`;
}

/**
 * Retrieves or initializes the active SwarmState singleton.
 */
export function getOrInitSwarmState(): SwarmState {
  const existing = getInMemorySwarmState();
  if (existing) {
    return existing;
  }
  const initial = createInitialSwarmState();
  setInMemorySwarmState(initial);
  return initial;
}

/**
 * Resets the swarm state back to clean deterministic seed data (useful for demos and tests).
 */
export function resetSwarmState(nowMs: number = Date.now()): SwarmState {
  const fresh = createInitialSwarmState(nowMs);
  setInMemorySwarmState(fresh);
  return fresh;
}

/**
 * Computes real-time KPIs from the current SwarmState.
 */
export function computeSwarmKpis(state: SwarmState): SwarmKpis {
  const activeDispatches = state.requests.filter(
    (r) =>
      r.status === "DISPATCHED" ||
      r.status === "REROUTED" ||
      r.status === "APPROVED",
  ).length;

  const suppliesAllocated = state.requests
    .filter(
      (r) =>
        r.status === "DISPATCHED" ||
        r.status === "REROUTED" ||
        r.status === "APPROVED" ||
        r.status === "PENDING_APPROVAL",
    )
    .reduce(
      (total, r) =>
        total + r.items.reduce((itemSum, item) => itemSum + item.quantity, 0),
      0,
    );

  const pendingApprovals = state.approvals.filter(
    (a) => a.status === "PENDING_APPROVAL",
  ).length;

  return {
    activeDispatches,
    suppliesAllocated,
    hazardsAvoided: state.hazardsAvoidedCount,
    pendingApprovals,
  };
}

function prependAgentMessages(
  existing: readonly AgentMessage[],
  nextMessages: readonly AgentMessage[],
): AgentMessage[] {
  return [...nextMessages, ...existing].slice(0, 60);
}

async function appendAndPersistAudit(
  state: SwarmState,
  entry: Omit<AuditLogEntry, "id" | "sequence" | "previousHash" | "hash">,
  nowMs: number,
): Promise<AuditLogEntry[]> {
  const nextEntry = createChainedAuditEntry(
    state.auditLog,
    entry,
    makeUid("AUD", nowMs, state.auditLog.length),
  );
  await persistRecordToFirestore("audit_log", nextEntry.id, nextEntry);
  return [...state.auditLog, nextEntry];
}

export interface ProcessRequestOutcome {
  accepted: boolean;
  code:
    | "DISPATCHED"
    | "PENDING_APPROVAL"
    | "DUPLICATE_BLOCKED"
    | "IMPOSSIBLE_ORDER_REJECTED"
    | "BLOCKED";
  message: string;
  request: ReliefRequest;
  state: SwarmState;
}

/**
 * Runs the complete 6-Agent collaborative swarm on an incoming validated relief request.
 */
export async function processReliefRequestInSwarm(
  input: CreateReliefRequestInput,
  actor: string,
  actorRole: UserRole,
  existingState?: SwarmState,
  nowMs: number = Date.now(),
): Promise<ProcessRequestOutcome> {
  const state = existingState ?? getOrInitSwarmState();
  const nowIso = new Date(nowMs).toISOString();

  const requestId = makeUid("REQ", nowMs, state.requests.length);
  const items = input.items.map((i) => ({
    category: i.category,
    quantity: i.quantity,
    unitWeightKg: SUPPLY_UNIT_SPECS[i.category].unitWeightKg,
    unitVolumeM3: SUPPLY_UNIT_SPECS[i.category].unitVolumeM3,
  }));

  const draftRequest: ReliefRequest = {
    id: requestId,
    idempotencyKey: input.idempotencyKey,
    title: input.title,
    recipientName: input.recipientName,
    recipientCategory: input.recipientCategory,
    urgency: input.urgency,
    priorityRank: getPriorityRankForRecipient(input.recipientCategory),
    items,
    destination: input.destination,
    destinationLabel: input.destinationLabel,
    disasterContext: input.disasterContext,
    requestedAt: nowIso,
    confidenceScore: input.confidenceScore,
    status: "EVALUATING",
  };

  const processedKeySet = new Set(state.processedIdempotencyKeys);

  // Fast O(1) idempotency guard before allocating resources
  if (processedKeySet.has(input.idempotencyKey)) {
    const blockedReq: ReliefRequest = {
      ...draftRequest,
      status: "BLOCKED",
      statusReason: `Duplicate idempotency key "${input.idempotencyKey}" blocked`,
    };
    const msg: AgentMessage = {
      id: makeUid("MSG", nowMs, state.agentMessages.length),
      timestamp: nowIso,
      agent: "DISPATCH",
      status: "BLOCKED",
      requestId,
      summary: `Blocked duplicate order "${input.title}" (idempotencyKey=${input.idempotencyKey}).`,
      details: ["O(1) idempotency check prevented double allocation."],
      confidence: 1,
    };

    const nextAudit = await appendAndPersistAudit(
      state,
      {
        timestamp: nowIso,
        actor,
        actorRole,
        actionType: "DUPLICATE_ORDER_BLOCKED",
        rationale: `Blocked duplicate request "${input.title}" sharing idempotencyKey "${input.idempotencyKey}".`,
        freshnessStatus: "FRESH",
        outcome: "BLOCKED",
      },
      nowMs,
    );

    const nextState: SwarmState = {
      ...state,
      agentMessages: prependAgentMessages(state.agentMessages, [msg]),
      auditLog: nextAudit,
      lastUpdatedAt: nowIso,
    };
    setInMemorySwarmState(nextState);

    return {
      accepted: false,
      code: "DUPLICATE_BLOCKED",
      message: `Duplicate order blocked: idempotency key "${input.idempotencyKey}" has already been processed.`,
      request: blockedReq,
      state: nextState,
    };
  }

  // Step 1: Supply Agent
  const supplyReport = runSupplyAgent({
    items,
    destination: input.destination,
    suppliers: state.suppliers,
    nowMs,
  });

  const originCoords =
    supplyReport.selectedPlan?.supplierCoordinates ??
    state.suppliers[0]?.coordinates ?? { lat: 29.76, lng: -95.36 };

  // Step 2: Weather & Hazard Agent
  const weatherReport = await runWeatherHazardAgent({
    origin: originCoords,
    destination: input.destination,
    disasterContext: input.disasterContext,
    weatherFeeds: state.weatherFeeds,
    nowMs,
  });

  // Step 3: Vehicle Agent
  const vehicleReport = runVehicleAgent({
    items,
    supplierCoordinates: originCoords,
    requiresHighClearance: weatherReport.requiresHighClearanceVehicle,
    vehicles: state.vehicles,
    nowMs,
  });

  // Step 4: Routing Agent
  const routingReport =
    supplyReport.fulfilled && vehicleReport.feasible
      ? runRoutingAgent({
          origin: originCoords,
          destination: input.destination,
          weatherFeeds: state.weatherFeeds,
        })
      : null;

  // Step 5: Dispatch Agent
  const dispatchReport = runDispatchAgent({
    request: draftRequest,
    processedKeys: processedKeySet,
    supplyReport,
    vehicleReport,
    routingReport,
  });

  // Step 6: Supervisor Agent
  const approvalId = makeUid("APR", nowMs, state.approvals.length);
  const supervisorVerdict = await runSupervisorAgent({
    request: draftRequest,
    weatherReport,
    supplyReport,
    vehicleReport,
    routingReport,
    dispatchReport,
    approvalId,
    nowIso,
  });

  const baseMsgIdx = state.agentMessages.length;
  const newMessages: AgentMessage[] = [
    {
      id: makeUid("MSG", nowMs, baseMsgIdx + 5),
      timestamp: nowIso,
      agent: "SUPERVISOR",
      status: supervisorVerdict.status,
      requestId,
      summary: supervisorVerdict.consensusReasoning,
      details: [supervisorVerdict.conflictResolutionNote],
      confidence: supervisorVerdict.confidence,
    },
    {
      id: makeUid("MSG", nowMs, baseMsgIdx + 4),
      timestamp: nowIso,
      agent: "DISPATCH",
      status: dispatchReport.status,
      requestId,
      summary: dispatchReport.summary,
      details: dispatchReport.details,
      confidence: dispatchReport.confidence,
    },
    {
      id: makeUid("MSG", nowMs, baseMsgIdx + 3),
      timestamp: nowIso,
      agent: "ROUTING",
      status: routingReport?.status ?? "BLOCKED",
      requestId,
      summary:
        routingReport?.summary ??
        "Routing bypassed because dispatch validation blocked the request.",
      details: routingReport?.details ?? [],
      confidence: routingReport?.confidence ?? 0.9,
    },
    {
      id: makeUid("MSG", nowMs, baseMsgIdx + 2),
      timestamp: nowIso,
      agent: "VEHICLE",
      status: vehicleReport.status,
      requestId,
      summary: vehicleReport.summary,
      details: vehicleReport.details,
      confidence: vehicleReport.confidence,
    },
    {
      id: makeUid("MSG", nowMs, baseMsgIdx + 1),
      timestamp: nowIso,
      agent: "SUPPLY",
      status: supplyReport.status,
      requestId,
      summary: supplyReport.summary,
      details: supplyReport.details,
      confidence: supplyReport.confidence,
    },
    {
      id: makeUid("MSG", nowMs, baseMsgIdx),
      timestamp: nowIso,
      agent: "WEATHER",
      status: weatherReport.status,
      requestId,
      summary: weatherReport.summary,
      details: weatherReport.details,
      confidence: weatherReport.confidence,
    },
  ];

  const agentStatuses: AgentStatusCard[] = [
    {
      agent: "WEATHER",
      status: weatherReport.status,
      lastAction: weatherReport.summary.slice(0, 90),
      updatedAt: nowIso,
    },
    {
      agent: "SUPPLY",
      status: supplyReport.status,
      lastAction: supplyReport.summary.slice(0, 90),
      updatedAt: nowIso,
    },
    {
      agent: "VEHICLE",
      status: vehicleReport.status,
      lastAction: vehicleReport.summary.slice(0, 90),
      updatedAt: nowIso,
    },
    {
      agent: "ROUTING",
      status: routingReport?.status ?? "BLOCKED",
      lastAction: (routingReport?.summary ?? "Skipped").slice(0, 90),
      updatedAt: nowIso,
    },
    {
      agent: "DISPATCH",
      status: dispatchReport.status,
      lastAction: dispatchReport.summary.slice(0, 90),
      updatedAt: nowIso,
    },
    {
      agent: "SUPERVISOR",
      status: supervisorVerdict.status,
      lastAction: supervisorVerdict.conflictResolutionNote.slice(0, 90),
      updatedAt: nowIso,
    },
  ];

  // If rejected as impossible or blocked due to missing verified fleet
  if (
    supervisorVerdict.finalRequestStatus === "BLOCKED" ||
    !dispatchReport.plan ||
    !supplyReport.selectedPlan
  ) {
    const rejectedRequest: ReliefRequest = {
      ...draftRequest,
      status: "BLOCKED",
      freshnessStatus: weatherReport.freshnessStatus,
      riskScore: supervisorVerdict.riskScore,
      statusReason: dispatchReport.reason,
    };

    const auditOutcome =
      dispatchReport.outcome === "IMPOSSIBLE_ORDER_REJECTED"
        ? "IMPOSSIBLE_ORDER_REJECTED"
        : "DISPATCH_BLOCKED";

    const nextAudit = await appendAndPersistAudit(
      state,
      {
        timestamp: nowIso,
        actor,
        actorRole,
        actionType: auditOutcome,
        rationale: dispatchReport.reason,
        freshnessStatus: weatherReport.freshnessStatus,
        outcome: "BLOCKED",
      },
      nowMs,
    );

    const nextState: SwarmState = {
      ...state,
      requests: sortReliefRequestsByPriority([rejectedRequest, ...state.requests]),
      agentStatuses,
      agentMessages: prependAgentMessages(state.agentMessages, newMessages),
      auditLog: nextAudit,
      lastUpdatedAt: nowIso,
      geminiActive: state.geminiActive || supervisorVerdict.usedGemini,
    };
    await persistRecordToFirestore(
      "relief_requests",
      rejectedRequest.id,
      rejectedRequest,
    );
    setInMemorySwarmState(nextState);

    return {
      accepted: false,
      code:
        dispatchReport.outcome === "IMPOSSIBLE_ORDER_REJECTED"
          ? "IMPOSSIBLE_ORDER_REJECTED"
          : "BLOCKED",
      message: dispatchReport.reason,
      request: rejectedRequest,
      state: nextState,
    };
  }

  // Reserve atomic stock + mark vehicle EN_ROUTE if immediately dispatched
  const nextSuppliers = reserveSupplierStock(
    state.suppliers,
    supplyReport.selectedPlan,
  );
  const nextVehicles =
    supervisorVerdict.finalRequestStatus === "DISPATCHED"
      ? state.vehicles.map((v) =>
          v.id === dispatchReport.plan?.vehicleId
            ? {
                ...v,
                readiness: "EN_ROUTE" as const,
                currentPayloadKg:
                  v.currentPayloadKg + vehicleReport.totalPayloadKg,
              }
            : v,
        )
      : state.vehicles;

  const finalizedRequest: ReliefRequest = {
    ...draftRequest,
    status: supervisorVerdict.finalRequestStatus,
    assignedVehicleId: dispatchReport.plan.vehicleId,
    assignedSupplierId: dispatchReport.plan.supplierId,
    freshnessStatus: weatherReport.freshnessStatus,
    routeWaypoints: dispatchReport.plan.routeWaypoints,
    detourWaypoints: dispatchReport.plan.detourWaypoints,
    avoidedHazards: dispatchReport.plan.avoidedHazards,
    etaMinutes: dispatchReport.plan.etaMinutes,
    riskScore: supervisorVerdict.riskScore,
    statusReason: supervisorVerdict.requiresHitl
      ? supervisorVerdict.hitlReasons[0]
      : `Autonomous P${draftRequest.priorityRank} dispatch active`,
  };

  await persistRecordToFirestore(
    "relief_requests",
    finalizedRequest.id,
    finalizedRequest,
  );
  if (supervisorVerdict.approvalItem) {
    await persistRecordToFirestore(
      "approvals",
      supervisorVerdict.approvalItem.id,
      supervisorVerdict.approvalItem,
    );
  }

  const nextAudit = await appendAndPersistAudit(
    state,
    {
      timestamp: nowIso,
      actor,
      actorRole,
      actionType: supervisorVerdict.requiresHitl
        ? "HITL_APPROVAL_QUEUED"
        : "AUTONOMOUS_DISPATCH",
      rationale: supervisorVerdict.consensusReasoning,
      freshnessStatus: weatherReport.freshnessStatus,
      outcome: supervisorVerdict.requiresHitl ? "PENDING" : "SUCCESS",
    },
    nowMs,
  );

  const extraHazardsAvoided =
    dispatchReport.plan.avoidedHazards.length > 0 ? 1 : 0;

  const nextState: SwarmState = {
    ...state,
    suppliers: nextSuppliers,
    vehicles: nextVehicles,
    requests: sortReliefRequestsByPriority([finalizedRequest, ...state.requests]),
    approvals: supervisorVerdict.approvalItem
      ? [supervisorVerdict.approvalItem, ...state.approvals]
      : state.approvals,
    agentStatuses,
    agentMessages: prependAgentMessages(state.agentMessages, newMessages),
    auditLog: nextAudit,
    processedIdempotencyKeys: [
      ...state.processedIdempotencyKeys,
      input.idempotencyKey,
    ],
    hazardsAvoidedCount: state.hazardsAvoidedCount + extraHazardsAvoided,
    lastUpdatedAt: nowIso,
    geminiActive: state.geminiActive || supervisorVerdict.usedGemini,
  };
  setInMemorySwarmState(nextState);

  return {
    accepted: true,
    code: supervisorVerdict.requiresHitl ? "PENDING_APPROVAL" : "DISPATCHED",
    message: supervisorVerdict.requiresHitl
      ? `Routed to Human-in-the-Loop approval (${supervisorVerdict.approvalItem?.id})`
      : `Dispatched ${dispatchReport.plan.vehicleCallsign} (ETA ${dispatchReport.plan.etaMinutes}m)`,
    request: finalizedRequest,
    state: nextState,
  };
}

/**
 * Simulation 1: Injects a sudden flash-flood polygon / roadblock across East Corridor
 * and triggers Routing + Weather + Supervisor agents to dynamically reroute en-route trucks.
 */
export async function triggerFloodHazardSimulation(
  actor: string,
  actorRole: UserRole,
  existingState?: SwarmState,
  nowMs: number = Date.now(),
): Promise<{ state: SwarmState; message: string }> {
  const state = existingState ?? getOrInitSwarmState();
  const nowIso = new Date(nowMs).toISOString();

  const suddenFlood = {
    id: makeUid("WX-FLASH", nowMs, state.weatherFeeds.length),
    hazardType: "flood" as const,
    title: "East Corridor Sudden Flash Flood & Roadblock",
    severity: "CRITICAL" as const,
    polygon: [
      { lat: 29.66, lng: -95.09 },
      { lat: 29.72, lng: -95.09 },
      { lat: 29.72, lng: -94.99 },
      { lat: 29.66, lng: -94.99 },
    ],
    roadClosures: [
      {
        id: makeUid("RC", nowMs, state.weatherFeeds.length),
        name: "SH-146 Kemah River Roadblock",
        coordinates: { lat: 29.685, lng: -95.035 },
        reason: "Flash flood washout + downed power lines",
      },
    ],
    confidenceScore: 0.94,
    timestamp: nowIso,
    source: "NEXRAD Live Flash Flood Alert",
  };

  const nextFeeds = [suddenFlood, ...state.weatherFeeds];
  const { rerouted, updatedRequests } = monitorActiveDispatchesForReroute(
    state.requests,
    nextFeeds,
  );

  const msgWeather: AgentMessage = {
    id: makeUid("MSG", nowMs, state.agentMessages.length),
    timestamp: nowIso,
    agent: "WEATHER",
    status: "WARNING",
    summary: `NEW CRITICAL HAZARD: ${suddenFlood.title} & roadblock ${suddenFlood.roadClosures[0]?.name ?? ""}.`,
    details: [
      "Polygon intersection scan initiated across all en-route convoys.",
      "Confidence: 94% (FRESH)",
    ],
    confidence: 0.94,
  };

  const msgRouting: AgentMessage = {
    id: makeUid("MSG", nowMs, state.agentMessages.length + 1),
    timestamp: nowIso,
    agent: "ROUTING",
    status: rerouted.length > 0 ? "WARNING" : "VERIFIED",
    summary:
      rerouted.length > 0
        ? `Mid-transit hazard detected! Dynamically rerouted ${rerouted.map((r) => r.requestId).join(", ")} around East Corridor flood zone.`
        : "Hazard polygon registered; no additional active routes intersected.",
    details: rerouted.map(
      (r) =>
        `${r.requestTitle}: new safe detour ETA ${r.etaMinutes}m avoiding ${r.avoidedHazards.join(", ")}`,
    ),
    confidence: 0.95,
  };

  const nextAudit = await appendAndPersistAudit(
    state,
    {
      timestamp: nowIso,
      actor,
      actorRole,
      actionType: "DYNAMIC_MID_TRANSIT_REROUTE",
      rationale:
        rerouted.length > 0
          ? `Triggered ${suddenFlood.title}; rerouted ${rerouted.length} active convoy(s) (${rerouted.map((r) => r.requestId).join(", ")}) safely.`
          : `Triggered ${suddenFlood.title}; hazard perimeter monitored.`,
      freshnessStatus: "FRESH",
      outcome: rerouted.length > 0 ? "WARNING" : "SUCCESS",
    },
    nowMs,
  );

  const nextStatuses = state.agentStatuses.map((card) => {
    if (card.agent === "WEATHER") {
      return {
        ...card,
        status: "WARNING" as const,
        lastAction: `Detected ${suddenFlood.title}`,
        updatedAt: nowIso,
      };
    }
    if (card.agent === "ROUTING") {
      return {
        ...card,
        status: rerouted.length > 0 ? ("WARNING" as const) : ("VERIFIED" as const),
        lastAction:
          rerouted.length > 0
            ? `Rerouted ${rerouted.length} active convoy(s) safely`
            : "All active corridors clear",
        updatedAt: nowIso,
      };
    }
    return card;
  });

  const nextState: SwarmState = {
    ...state,
    weatherFeeds: nextFeeds,
    requests: sortReliefRequestsByPriority(updatedRequests),
    agentStatuses: nextStatuses,
    agentMessages: prependAgentMessages(state.agentMessages, [
      msgRouting,
      msgWeather,
    ]),
    auditLog: nextAudit,
    hazardsAvoidedCount: state.hazardsAvoidedCount + Math.max(1, rerouted.length),
    lastUpdatedAt: nowIso,
  };
  setInMemorySwarmState(nextState);

  return {
    state: nextState,
    message:
      rerouted.length > 0
        ? `Flash flood injected; ${rerouted.length} en-route convoy(s) dynamically rerouted.`
        : "Flash flood hazard polygon & roadblock added to live map.",
  };
}

/**
 * Simulation 2: Injects stale (>22m old) weather telemetry & low-confidence (<0.50) GPS faults
 * to validate freshness/uncertainty guardrails and UI/Audit STALE/UNCERTAIN flags.
 */
export async function injectStaleSensorFaultsSimulation(
  actor: string,
  actorRole: UserRole,
  existingState?: SwarmState,
  nowMs: number = Date.now(),
): Promise<{ state: SwarmState; message: string }> {
  const state = existingState ?? getOrInitSwarmState();
  const nowIso = new Date(nowMs).toISOString();
  const staleIso = new Date(nowMs - 24 * 60_000).toISOString();

  const updatedWeather = state.weatherFeeds.map((feed, idx) =>
    idx === 0
      ? {
          ...feed,
          timestamp: staleIso,
          confidenceScore: 0.61,
        }
      : feed,
  );

  const updatedVehicles = state.vehicles.map((v, idx) =>
    idx === 1
      ? {
          ...v,
          timestamp: staleIso,
          confidenceScore: 0.48,
        }
      : v,
  );

  const updatedRequests = state.requests.map((r, idx) =>
    idx === 0
      ? {
          ...r,
          freshnessStatus: "STALE_AND_UNCERTAIN" as const,
        }
      : r,
  );

  const faultMsg: AgentMessage = {
    id: makeUid("MSG", nowMs, state.agentMessages.length),
    timestamp: nowIso,
    agent: "WEATHER",
    status: "BLOCKED",
    summary:
      "SENSOR FAULT DETECTED: Weather feed age 24.0m (>15m) & confidence 61% (<75%). Autonomous high-risk routing BLOCKED.",
    details: [
      "Vehicle AMPHIB-BRAVO-1 GPS telemetry marked STALE & UNCERTAIN (48% confidence).",
      "Guardrail prevents unverified autonomous dispatch.",
    ],
    confidence: 0.48,
  };

  const supMsg: AgentMessage = {
    id: makeUid("MSG", nowMs, state.agentMessages.length + 1),
    timestamp: nowIso,
    agent: "SUPERVISOR",
    status: "WARNING",
    summary:
      "Freshness guardrail active: flagged STALE_AND_UNCERTAIN telemetry in UI & SHA-256 Audit Ledger.",
    details: [
      "Awaiting sensor recovery or Operator HITL override.",
    ],
    confidence: 0.99,
  };

  const nextAudit = await appendAndPersistAudit(
    state,
    {
      timestamp: nowIso,
      actor,
      actorRole,
      actionType: "STALE_UNCERTAIN_TELEMETRY_GUARDRAIL",
      rationale:
        "Detected STALE weather feed (24m > 15m) and UNCERTAIN vehicle GPS (0.48 < 0.75); blocked autonomous high-risk routing.",
      freshnessStatus: "STALE_AND_UNCERTAIN",
      outcome: "WARNING",
    },
    nowMs,
  );

  const nextStatuses = state.agentStatuses.map((card) => {
    if (card.agent === "WEATHER" || card.agent === "VEHICLE") {
      return {
        ...card,
        status: "BLOCKED" as const,
        lastAction: "STALE / UNCERTAIN telemetry flagged (>15m, <75%)",
        updatedAt: nowIso,
      };
    }
    if (card.agent === "SUPERVISOR") {
      return {
        ...card,
        status: "WARNING" as const,
        lastAction: "Autonomous high-risk routing gated on unverified feeds",
        updatedAt: nowIso,
      };
    }
    return card;
  });

  const nextState: SwarmState = {
    ...state,
    weatherFeeds: updatedWeather,
    vehicles: updatedVehicles,
    requests: updatedRequests,
    agentStatuses: nextStatuses,
    agentMessages: prependAgentMessages(state.agentMessages, [supMsg, faultMsg]),
    auditLog: nextAudit,
    lastUpdatedAt: nowIso,
  };
  setInMemorySwarmState(nextState);

  return {
    state: nextState,
    message:
      "Injected stale weather (24m) and low-confidence GPS (48%) faults; autonomous high-risk routing blocked.",
  };
}

/**
 * Simulation 3: Triggers a Priority 1 scarce medical dispatch that drains cold-chain
 * depot reserves below the 20% threshold, routing it into HITL Pending Approvals.
 */
export async function triggerScarceMedicalSimulation(
  actor: string,
  actorRole: UserRole,
  existingState?: SwarmState,
  nowMs: number = Date.now(),
): Promise<ProcessRequestOutcome> {
  const input: CreateReliefRequestInput = {
    idempotencyKey: `scarce-med-${nowMs}`,
    title: "Emergency Pediatric Antivenom & ICU Kits",
    recipientName: "St. Jude Gulf Emergency Hospital",
    recipientCategory: "HOSPITAL",
    urgency: "CRITICAL",
    items: [
      { category: "medicines", quantity: 14 },
      { category: "medical_kits", quantity: 12 },
    ],
    destination: { lat: 29.735, lng: -95.44 },
    destinationLabel: "Westpark Trauma Annex",
    disasterContext: "flood",
    confidenceScore: 0.96,
  };

  return processReliefRequestInSwarm(
    input,
    actor,
    actorRole,
    existingState,
    nowMs,
  );
}

/**
 * Resolves a Human-in-the-Loop (HITL) pending approval item via Approve or Reject.
 */
export async function resolveApprovalDecisionInSwarm(
  decisionInput: ApprovalDecisionInput,
  actor: string,
  actorRole: UserRole,
  existingState?: SwarmState,
  nowMs: number = Date.now(),
): Promise<{ ok: boolean; message: string; state: SwarmState }> {
  const state = existingState ?? getOrInitSwarmState();
  const nowIso = new Date(nowMs).toISOString();

  const target = state.approvals.find((a) => a.id === decisionInput.approvalId);
  if (!target) {
    return {
      ok: false,
      message: `Approval item "${decisionInput.approvalId}" not found.`,
      state,
    };
  }
  if (target.status !== "PENDING_APPROVAL") {
    return {
      ok: false,
      message: `Approval item "${target.id}" already resolved as ${target.status}.`,
      state,
    };
  }

  if (
    decisionInput.decision === "APPROVE" &&
    !decisionInput.safetyChecksConfirmed
  ) {
    return {
      ok: false,
      message:
        "All safety verification checkboxes must be confirmed before transmitting dispatch orders.",
      state,
    };
  }

  if (
    decisionInput.decision === "REJECT" &&
    (!decisionInput.reason || decisionInput.reason.trim().length < 3)
  ) {
    return {
      ok: false,
      message: "A rejection reason (at least 3 characters) is required.",
      state,
    };
  }

  const isApprove = decisionInput.decision === "APPROVE";
  const decisionText = isApprove
    ? "Approved & transmitted emergency dispatch orders"
    : `Rejected by ${actor}: ${decisionInput.reason}`;

  const updatedApprovals = state.approvals.map((a) =>
    a.id === target.id
      ? {
          ...a,
          status: isApprove ? ("APPROVED" as const) : ("REJECTED" as const),
          decidedAt: nowIso,
          decidedBy: `${actor} (${actorRole})`,
          decisionReason: decisionText,
        }
      : a,
  );

  const targetReq = state.requests.find((r) => r.id === target.requestId);
  const updatedRequests = state.requests.map((r) =>
    r.id === target.requestId
      ? {
          ...r,
          status: isApprove ? ("DISPATCHED" as const) : ("REJECTED" as const),
          statusReason: decisionText,
        }
      : r,
  );

  let updatedSuppliers = state.suppliers;
  let updatedVehicles = state.vehicles;

  if (isApprove) {
    updatedVehicles = state.vehicles.map((v) =>
      v.id === target.assignedVehicleId
        ? { ...v, readiness: "EN_ROUTE" as const }
        : v,
    );
  } else if (targetReq) {
    updatedSuppliers = releaseSupplierReservation(
      state.suppliers,
      target.supplierId,
      targetReq.items,
    );
  }

  const msg: AgentMessage = {
    id: makeUid("MSG", nowMs, state.agentMessages.length),
    timestamp: nowIso,
    agent: "SUPERVISOR",
    status: isApprove ? "VERIFIED" : "BLOCKED",
    requestId: target.requestId,
    summary: isApprove
      ? `HITL APPROVED (${target.id}): ${target.assignedVehicleCallsign} dispatched to ${target.requestTitle}.`
      : `HITL REJECTED (${target.id}): ${decisionInput.reason}. Atomic inventory reservation released.`,
    details: [`Authorized by: ${actor} [${actorRole}]`],
    confidence: 1.0,
  };

  const nextAudit = await appendAndPersistAudit(
    state,
    {
      timestamp: nowIso,
      actor,
      actorRole,
      actionType: isApprove
        ? "HITL_DISPATCH_APPROVED"
        : "HITL_DISPATCH_REJECTED",
      rationale: `${target.id} (${target.requestTitle}): ${decisionText}`,
      freshnessStatus: targetReq?.freshnessStatus ?? "FRESH",
      outcome: isApprove ? "APPROVED" : "REJECTED",
    },
    nowMs,
  );

  const nextState: SwarmState = {
    ...state,
    suppliers: updatedSuppliers,
    vehicles: updatedVehicles,
    requests: sortReliefRequestsByPriority(updatedRequests),
    approvals: updatedApprovals,
    agentMessages: prependAgentMessages(state.agentMessages, [msg]),
    auditLog: nextAudit,
    lastUpdatedAt: nowIso,
  };
  setInMemorySwarmState(nextState);

  const resolvedApproval = updatedApprovals.find((a) => a.id === target.id);
  const resolvedReq = updatedRequests.find((r) => r.id === target.requestId);
  if (resolvedApproval) {
    await persistRecordToFirestore(
      "approvals",
      resolvedApproval.id,
      resolvedApproval,
    );
  }
  if (resolvedReq) {
    await persistRecordToFirestore(
      "relief_requests",
      resolvedReq.id,
      resolvedReq,
    );
  }

  return {
    ok: true,
    message: isApprove
      ? `Approved ${target.id}; dispatch orders transmitted to ${target.assignedVehicleCallsign}.`
      : `Rejected ${target.id} and released reserved depot stock.`,
    state: nextState,
  };
}
