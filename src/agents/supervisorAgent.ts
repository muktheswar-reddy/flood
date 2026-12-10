import {
  generateSupervisorConsensusWithGemini,
  type SupervisorConsensusOutput,
} from "@/services/geminiService";
import type {
  AgentRecommendationSummary,
  AgentStatus,
  ApprovalBadge,
  ApprovalItem,
  ReliefRequest,
} from "@/schemas/logistics";
import type { WeatherHazardReport } from "./weatherHazardAgent";
import type { SupplyAgentReport } from "./supplyAgent";
import type { VehicleAgentReport } from "./vehicleAgent";
import type { RoutingAgentReport } from "./routingAgent";
import type { DispatchAgentReport } from "./dispatchAgent";

export interface SupervisorVerdict {
  status: AgentStatus;
  finalRequestStatus: "DISPATCHED" | "PENDING_APPROVAL" | "BLOCKED";
  riskScore: number;
  requiresHitl: boolean;
  hitlReasons: string[];
  approvalItem: ApprovalItem | null;
  consensusReasoning: string;
  conflictResolutionNote: string;
  usedGemini: boolean;
  confidence: number;
}

/**
 * Supervisor Agent: synthesizes outputs from all 5 specialist agents, enforces
 * Priority 1 Life-Critical triage, resolves conflicts, calls Gemini API (with
 * deterministic fallback), and routes high-impact dispatches to HITL approval.
 */
export async function runSupervisorAgent(params: {
  request: ReliefRequest;
  weatherReport: WeatherHazardReport;
  supplyReport: SupplyAgentReport;
  vehicleReport: VehicleAgentReport;
  routingReport: RoutingAgentReport | null;
  dispatchReport: DispatchAgentReport;
  approvalId: string;
  nowIso: string;
}): Promise<SupervisorVerdict> {
  const specialistReports: AgentRecommendationSummary[] = [
    {
      agent: "WEATHER",
      verdict: params.weatherReport.status,
      note: params.weatherReport.summary,
    },
    {
      agent: "SUPPLY",
      verdict: params.supplyReport.status,
      note: params.supplyReport.summary,
    },
    {
      agent: "VEHICLE",
      verdict: params.vehicleReport.status,
      note: params.vehicleReport.summary,
    },
    {
      agent: "ROUTING",
      verdict: params.routingReport?.status ?? "BLOCKED",
      note:
        params.routingReport?.summary ??
        "Routing skipped because order failed supply/vehicle verification.",
    },
    {
      agent: "DISPATCH",
      verdict: params.dispatchReport.status,
      note: params.dispatchReport.summary,
    },
  ];

  // Hard stop if dispatch itself rejected duplicate or impossible order
  if (
    params.dispatchReport.outcome !== "READY_FOR_DISPATCH" ||
    !params.dispatchReport.plan
  ) {
    const riskScore =
      params.dispatchReport.outcome === "NO_VERIFIED_FLEET" ? 82 : 95;
    return {
      status: "BLOCKED",
      finalRequestStatus: "BLOCKED",
      riskScore,
      requiresHitl: false,
      hitlReasons: [params.dispatchReport.reason],
      approvalItem: null,
      consensusReasoning: `Swarm consensus BLOCKED order "${params.request.title}": ${params.dispatchReport.reason}`,
      conflictResolutionNote:
        "Safety guardrail enforced hard rejection prior to inventory reservation.",
      usedGemini: false,
      confidence: 0.99,
    };
  }

  let riskScore = params.weatherReport.riskScore;
  if (params.supplyReport.scarcityTriggered) {
    riskScore = Math.min(100, riskScore + 24);
  }
  if (params.vehicleReport.status === "WARNING") {
    riskScore = Math.min(100, riskScore + 12);
  }
  if (params.routingReport?.highRiskDetour) {
    riskScore = Math.min(100, riskScore + 10);
  }

  const hitlReasons: string[] = [];
  if (
    params.supplyReport.scarcityTriggered ||
    (params.supplyReport.scarceMedicalIncluded &&
      params.request.priorityRank === 1 &&
      params.supplyReport.status === "WARNING")
  ) {
    hitlReasons.push(
      `Scarce supply threshold triggered: ${params.supplyReport.selectedPlan?.scarcityDetails ?? "Depot reserves below 20%"}`,
    );
  }
  if (
    params.weatherReport.riskScore >= 55 ||
    params.routingReport?.highRiskDetour
  ) {
    hitlReasons.push(
      `Elevated/High-risk hazard corridor (Risk Score ${riskScore}/100) requiring sign-off`,
    );
  }
  if (
    params.weatherReport.blocksAutonomousRouting ||
    params.vehicleReport.staleOrUncertainVehicleIds.length > 0
  ) {
    hitlReasons.push(
      `Stale/uncertain sensor guardrail (${params.weatherReport.freshnessStatus}) blocks autonomous high-risk release`,
    );
  }

  const requiresHitl = hitlReasons.length > 0;

  const fallbackConsensus: SupervisorConsensusOutput = {
    consensusReasoning: requiresHitl
      ? `Priority P${params.request.priorityRank} (${params.request.recipientCategory}) request "${params.request.title}" cleared supply & vehicle checks (${params.dispatchReport.plan.vehicleCallsign} from ${params.dispatchReport.plan.supplierName}, ETA ${params.dispatchReport.plan.etaMinutes}m), but triggered HITL safety gating: ${hitlReasons.join("; ")}. Recommend Operator/Admin sign-off before order transmission.`
      : `All 5 specialist agents verified Priority P${params.request.priorityRank} (${params.request.recipientCategory}) request "${params.request.title}". Assigned ${params.dispatchReport.plan.vehicleCallsign} from ${params.dispatchReport.plan.supplierName} with safe ETA ${params.dispatchReport.plan.etaMinutes}m.`,
    conflictResolutionNote:
      params.request.priorityRank === 1
        ? "Life-Critical P1 recipient prioritized ahead of general clinics and depot replenishment."
        : "Standard priority tier allocated without displacing P1 emergency reserves.",
    recommendedOutcome: requiresHitl ? "PENDING_APPROVAL" : "DISPATCHED",
  };

  const staleOrUncertainCount =
    params.weatherReport.staleFeeds.length +
    params.weatherReport.uncertainFeeds.length +
    params.vehicleReport.staleOrUncertainVehicleIds.length;

  const geminiResult = await generateSupervisorConsensusWithGemini(
    {
      requestTitle: params.request.title,
      recipientName: params.request.recipientName,
      recipientCategory: params.request.recipientCategory,
      priorityRank: params.request.priorityRank,
      riskScore,
      scarcityTriggered: params.supplyReport.scarcityTriggered,
      requiresHitl,
      avoidedHazards: params.dispatchReport.plan.avoidedHazards,
      staleOrUncertainCount,
      specialistReports,
    },
    fallbackConsensus,
  );

  // Safety invariant: Gemini cannot override deterministic HITL safety gate
  const finalStatus = requiresHitl ? "PENDING_APPROVAL" : "DISPATCHED";

  let badge: ApprovalBadge = "ROUTING RE-CHECK";
  if (
    params.supplyReport.scarcityTriggered &&
    params.supplyReport.scarceMedicalIncluded
  ) {
    badge = "CRITICAL OVERRIDE";
  } else if (
    params.weatherReport.blocksAutonomousRouting ||
    params.weatherReport.intersectingHazards.length > 0
  ) {
    badge = "WEATHER WARNING";
  }

  const suppliesSummary = params.request.items
    .map((item) => `${item.quantity}x ${item.category.replace("_", " ")}`)
    .join(", ");

  const approvalItem: ApprovalItem | null = requiresHitl
    ? {
        id: params.approvalId,
        requestId: params.request.id,
        requestTitle: params.request.title,
        recipientCategory: params.request.recipientCategory,
        badge,
        riskScore,
        triggerReasons: hitlReasons,
        suppliesSummary,
        scarcityAlert: params.supplyReport.scarcityTriggered,
        scarcityDetails:
          params.supplyReport.selectedPlan?.scarcityDetails ??
          "Reserve margin check",
        assignedVehicleId: params.dispatchReport.plan.vehicleId,
        assignedVehicleCallsign: params.dispatchReport.plan.vehicleCallsign,
        supplierId: params.dispatchReport.plan.supplierId,
        supplierName: params.dispatchReport.plan.supplierName,
        etaMinutes: params.dispatchReport.plan.etaMinutes,
        consensusReasoning: geminiResult.data.consensusReasoning,
        agentRecommendations: specialistReports,
        routeWaypoints: params.dispatchReport.plan.routeWaypoints,
        detourWaypoints: params.dispatchReport.plan.detourWaypoints,
        avoidedHazards: params.dispatchReport.plan.avoidedHazards,
        status: "PENDING_APPROVAL",
        createdAt: params.nowIso,
      }
    : null;

  return {
    status: requiresHitl ? "WARNING" : "VERIFIED",
    finalRequestStatus: finalStatus,
    riskScore,
    requiresHitl,
    hitlReasons,
    approvalItem,
    consensusReasoning: geminiResult.data.consensusReasoning,
    conflictResolutionNote: geminiResult.data.conflictResolutionNote,
    usedGemini: geminiResult.usedGemini,
    confidence: 0.95,
  };
}
