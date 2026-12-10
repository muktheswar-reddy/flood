import { createChainedAuditEntry } from "@/lib/cryptoHash";
import { sortReliefRequestsByPriority } from "@/lib/freshness";
import {
  type AgentMessage,
  type AgentStatusCard,
  type ApprovalItem,
  type AuditLogEntry,
  type ReliefRequest,
  type SupplierWarehouse,
  type SwarmState,
  type VehicleTelemetry,
  type WeatherHazardFeed,
  SUPPLY_UNIT_SPECS,
} from "@/schemas/logistics";
import { isGeminiConfigured } from "@/services/geminiService";

function minutesAgoIso(baseMs: number, minutesAgo: number): string {
  return new Date(baseMs - minutesAgo * 60_000).toISOString();
}

/**
 * Generates deterministic, realistic initial Gulf Coast disaster response state.
 */
export function createInitialSwarmState(nowMs: number = Date.now()): SwarmState {
  const nowIso = new Date(nowMs).toISOString();

  const weatherFeeds: WeatherHazardFeed[] = [
    {
      id: "WX-FLOOD-01",
      hazardType: "flood",
      title: "Bayou Basin Flash Flood Inundation Zone",
      severity: "CRITICAL",
      polygon: [
        { lat: 29.71, lng: -95.38 },
        { lat: 29.77, lng: -95.38 },
        { lat: 29.77, lng: -95.24 },
        { lat: 29.71, lng: -95.24 },
      ],
      roadClosures: [
        {
          id: "RC-101",
          name: "I-10 East Bayou Bridge Crossing",
          coordinates: { lat: 29.742, lng: -95.31 },
          reason: "Submerged deck (+1.4m floodwaters)",
        },
      ],
      confidenceScore: 0.93,
      timestamp: minutesAgoIso(nowMs, 3),
      source: "NOAA / NHC Doppler Mesh",
    },
    {
      id: "WX-CYCLONE-02",
      hazardType: "cyclone",
      title: "Galveston Coastal Surge & Wind Corridor",
      severity: "ELEVATED",
      polygon: [
        { lat: 29.36, lng: -95.08 },
        { lat: 29.47, lng: -95.08 },
        { lat: 29.47, lng: -94.82 },
        { lat: 29.36, lng: -94.82 },
      ],
      roadClosures: [
        {
          id: "RC-102",
          name: "Causeway Northbound Ramp",
          coordinates: { lat: 29.415, lng: -94.94 },
          reason: "High wind gust advisory (>85 km/h)",
        },
      ],
      confidenceScore: 0.87,
      timestamp: minutesAgoIso(nowMs, 4),
      source: "Coastal Telemetry Buoy Array",
    },
  ];

  const suppliers: SupplierWarehouse[] = [
    {
      id: "SUP-NORTH",
      name: "North Metro Regional Logistics Hub",
      region: "Sector North-A",
      coordinates: { lat: 29.92, lng: -95.42 },
      exactCoordinatesDisplay: "29.9200, -95.4200 (Bay 4, Terminal Rd)",
      contactPhone: "+1-713-555-0194",
      managerName: "Elena Vance",
      coordinatesPrecision: "EXACT",
      timestamp: minutesAgoIso(nowMs, 2),
      confidenceScore: 0.97,
      inventory: {
        food: { available: 420, reserved: 40, capacity: 600, scarcityThresholdPct: 20 },
        water: { available: 680, reserved: 80, capacity: 900, scarcityThresholdPct: 20 },
        medicines: { available: 24, reserved: 10, capacity: 120, scarcityThresholdPct: 20 },
        fuel: { available: 210, reserved: 20, capacity: 350, scarcityThresholdPct: 20 },
        blankets: { available: 340, reserved: 50, capacity: 500, scarcityThresholdPct: 20 },
        medical_kits: { available: 26, reserved: 12, capacity: 140, scarcityThresholdPct: 20 },
      },
    },
    {
      id: "SUP-WEST",
      name: "Katy Cold-Chain Medical Depot",
      region: "Sector West-B",
      coordinates: { lat: 29.78, lng: -95.62 },
      exactCoordinatesDisplay: "29.7800, -95.6200 (Suite 12, Cryo Park)",
      contactPhone: "+1-281-555-0148",
      managerName: "Dr. Marcus Thorne",
      coordinatesPrecision: "EXACT",
      timestamp: minutesAgoIso(nowMs, 2),
      confidenceScore: 0.95,
      inventory: {
        food: { available: 160, reserved: 0, capacity: 300, scarcityThresholdPct: 20 },
        water: { available: 250, reserved: 0, capacity: 400, scarcityThresholdPct: 20 },
        medicines: { available: 32, reserved: 18, capacity: 150, scarcityThresholdPct: 20 },
        fuel: { available: 90, reserved: 0, capacity: 200, scarcityThresholdPct: 20 },
        blankets: { available: 180, reserved: 0, capacity: 300, scarcityThresholdPct: 20 },
        medical_kits: { available: 34, reserved: 16, capacity: 150, scarcityThresholdPct: 20 },
      },
    },
    {
      id: "SUP-EAST",
      name: "Baytown Fuel & Bulk Supply Hub",
      region: "Sector East-C",
      coordinates: { lat: 29.74, lng: -94.96 },
      exactCoordinatesDisplay: "29.7400, -94.9600 (Dock 7, Channel Blvd)",
      contactPhone: "+1-832-555-0177",
      managerName: "Carlos Mendez",
      coordinatesPrecision: "EXACT",
      timestamp: minutesAgoIso(nowMs, 3),
      confidenceScore: 0.94,
      inventory: {
        food: { available: 390, reserved: 20, capacity: 550, scarcityThresholdPct: 20 },
        water: { available: 510, reserved: 40, capacity: 700, scarcityThresholdPct: 20 },
        medicines: { available: 14, reserved: 0, capacity: 100, scarcityThresholdPct: 20 },
        fuel: { available: 310, reserved: 30, capacity: 450, scarcityThresholdPct: 20 },
        blankets: { available: 220, reserved: 0, capacity: 400, scarcityThresholdPct: 20 },
        medical_kits: { available: 18, reserved: 0, capacity: 100, scarcityThresholdPct: 20 },
      },
    },
    {
      id: "SUP-SOUTH",
      name: "Pearland Emergency Staging Hub",
      region: "Sector South-D",
      coordinates: { lat: 29.56, lng: -95.28 },
      exactCoordinatesDisplay: "29.5600, -95.2800 (Hangar 2, Airfield Way)",
      contactPhone: "+1-713-555-0123",
      managerName: "Hannah Lin",
      coordinatesPrecision: "EXACT",
      timestamp: minutesAgoIso(nowMs, 4),
      confidenceScore: 0.92,
      inventory: {
        food: { available: 310, reserved: 0, capacity: 500, scarcityThresholdPct: 20 },
        water: { available: 410, reserved: 0, capacity: 600, scarcityThresholdPct: 20 },
        medicines: { available: 21, reserved: 0, capacity: 110, scarcityThresholdPct: 20 },
        fuel: { available: 195, reserved: 0, capacity: 320, scarcityThresholdPct: 20 },
        blankets: { available: 290, reserved: 0, capacity: 450, scarcityThresholdPct: 20 },
        medical_kits: { available: 25, reserved: 0, capacity: 120, scarcityThresholdPct: 20 },
      },
    },
  ];

  const vehicles: VehicleTelemetry[] = [
    {
      id: "VEH-101",
      callsign: "RESCUE-ALPHA-4WD",
      driverName: "Sgt. Maya Patel",
      driverPhone: "+1-713-555-0211",
      coordinates: { lat: 29.82, lng: -95.48 },
      heading: 135,
      payloadCapacityKg: 3500,
      currentPayloadKg: 0,
      volumeCapacityM3: 14,
      clearanceType: "HIGH_CLEARANCE_4WD",
      fuelPct: 92,
      readiness: "READY",
      delayMinutes: 0,
      timestamp: minutesAgoIso(nowMs, 1),
      confidenceScore: 0.96,
    },
    {
      id: "VEH-102",
      callsign: "AMPHIB-BRAVO-1",
      driverName: "Lt. Devon Brooks",
      driverPhone: "+1-281-555-0288",
      coordinates: { lat: 29.66, lng: -95.36 },
      heading: 42,
      payloadCapacityKg: 2500,
      currentPayloadKg: 0,
      volumeCapacityM3: 10,
      clearanceType: "AMPHIBIOUS_RESCUE",
      fuelPct: 88,
      readiness: "READY",
      delayMinutes: 0,
      timestamp: minutesAgoIso(nowMs, 1),
      confidenceScore: 0.94,
    },
    {
      id: "VEH-103",
      callsign: "COLDCHAIN-CHARLIE",
      driverName: "Jordan Reyes",
      driverPhone: "+1-832-555-0245",
      coordinates: { lat: 29.79, lng: -95.55 },
      heading: 110,
      payloadCapacityKg: 1800,
      currentPayloadKg: 240,
      volumeCapacityM3: 9,
      clearanceType: "REFRIGERATED_VAN",
      fuelPct: 86,
      readiness: "READY",
      delayMinutes: 0,
      timestamp: minutesAgoIso(nowMs, 2),
      confidenceScore: 0.95,
    },
    {
      id: "VEH-104",
      callsign: "CARGO-DELTA-04",
      driverName: "Samir Haddad",
      driverPhone: "+1-713-555-0260",
      coordinates: { lat: 29.69, lng: -95.04 },
      heading: 225,
      payloadCapacityKg: 5000,
      currentPayloadKg: 920,
      volumeCapacityM3: 22,
      clearanceType: "HIGH_CLEARANCE_4WD",
      fuelPct: 79,
      readiness: "EN_ROUTE",
      delayMinutes: 4,
      timestamp: minutesAgoIso(nowMs, 1),
      confidenceScore: 0.92,
    },
    {
      id: "VEH-105",
      callsign: "RESCUE-ECHO-4WD",
      driverName: "Nora Takahashi",
      driverPhone: "+1-281-555-0299",
      coordinates: { lat: 29.61, lng: -95.31 },
      heading: 15,
      payloadCapacityKg: 3200,
      currentPayloadKg: 0,
      volumeCapacityM3: 12,
      clearanceType: "HIGH_CLEARANCE_4WD",
      fuelPct: 90,
      readiness: "READY",
      delayMinutes: 0,
      timestamp: minutesAgoIso(nowMs, 2),
      confidenceScore: 0.95,
    },
  ];

  const rawRequests: ReliefRequest[] = [
    {
      id: "REQ-001",
      idempotencyKey: "seed-hosp-memorial-001",
      title: "Trauma Insulin & Surgical Kits",
      recipientName: "Memorial Trauma Center",
      recipientCategory: "HOSPITAL",
      urgency: "CRITICAL",
      priorityRank: 1,
      items: [
        {
          category: "medicines",
          quantity: 18,
          unitWeightKg: SUPPLY_UNIT_SPECS.medicines.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.medicines.unitVolumeM3,
        },
        {
          category: "medical_kits",
          quantity: 16,
          unitWeightKg: SUPPLY_UNIT_SPECS.medical_kits.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.medical_kits.unitVolumeM3,
        },
      ],
      destination: { lat: 29.705, lng: -95.398 },
      destinationLabel: "Memorial Medical District",
      disasterContext: "flood",
      requestedAt: minutesAgoIso(nowMs, 6),
      confidenceScore: 0.96,
      status: "PENDING_APPROVAL",
      assignedVehicleId: "VEH-101",
      assignedSupplierId: "SUP-WEST",
      freshnessStatus: "FRESH",
      routeWaypoints: [
        { lat: 29.78, lng: -95.62 },
        { lat: 29.705, lng: -95.398 },
      ],
      detourWaypoints: [
        { lat: 29.78, lng: -95.62 },
        { lat: 29.718, lng: -95.54 },
        { lat: 29.69, lng: -95.46 },
        { lat: 29.705, lng: -95.398 },
      ],
      avoidedHazards: ["Bayou Basin Flash Flood Inundation Zone"],
      etaMinutes: 28,
      riskScore: 76,
      statusReason: "Awaiting HITL sign-off for scarce cold-chain medical reserves",
    },
    {
      id: "REQ-002",
      idempotencyKey: "seed-rescue-sector4-002",
      title: "Swift-Water Rescue Fuel & Hydration",
      recipientName: "Task Force 4 Swift-Water Team",
      recipientCategory: "RESCUE_TEAM",
      urgency: "CRITICAL",
      priorityRank: 1,
      items: [
        {
          category: "fuel",
          quantity: 30,
          unitWeightKg: SUPPLY_UNIT_SPECS.fuel.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.fuel.unitVolumeM3,
        },
        {
          category: "water",
          quantity: 40,
          unitWeightKg: SUPPLY_UNIT_SPECS.water.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.water.unitVolumeM3,
        },
      ],
      destination: { lat: 29.64, lng: -95.11 },
      destinationLabel: "Clear Creek Rescue Forward Base",
      disasterContext: "flood",
      requestedAt: minutesAgoIso(nowMs, 9),
      confidenceScore: 0.94,
      status: "DISPATCHED",
      assignedVehicleId: "VEH-104",
      assignedSupplierId: "SUP-EAST",
      freshnessStatus: "FRESH",
      routeWaypoints: [
        { lat: 29.74, lng: -94.96 },
        { lat: 29.64, lng: -95.11 },
      ],
      detourWaypoints: [
        { lat: 29.74, lng: -94.96 },
        { lat: 29.69, lng: -95.04 },
        { lat: 29.64, lng: -95.11 },
      ],
      avoidedHazards: [],
      etaMinutes: 22,
      riskScore: 34,
      statusReason: "Convoy en-route along East Corridor",
    },
    {
      id: "REQ-003",
      idempotencyKey: "seed-shelter-bayou-003",
      title: "Pediatric Blankets & Potable Water",
      recipientName: "Bayou Senior & Pediatric Shelter",
      recipientCategory: "VULNERABLE_SHELTER",
      urgency: "HIGH",
      priorityRank: 1,
      items: [
        {
          category: "blankets",
          quantity: 50,
          unitWeightKg: SUPPLY_UNIT_SPECS.blankets.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.blankets.unitVolumeM3,
        },
        {
          category: "water",
          quantity: 80,
          unitWeightKg: SUPPLY_UNIT_SPECS.water.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.water.unitVolumeM3,
        },
      ],
      destination: { lat: 29.85, lng: -95.32 },
      destinationLabel: "Aldine High Community Shelter",
      disasterContext: "flood",
      requestedAt: minutesAgoIso(nowMs, 11),
      confidenceScore: 0.93,
      status: "DISPATCHED",
      assignedVehicleId: "VEH-105",
      assignedSupplierId: "SUP-NORTH",
      freshnessStatus: "FRESH",
      routeWaypoints: [
        { lat: 29.92, lng: -95.42 },
        { lat: 29.85, lng: -95.32 },
      ],
      detourWaypoints: [
        { lat: 29.92, lng: -95.42 },
        { lat: 29.88, lng: -95.36 },
        { lat: 29.85, lng: -95.32 },
      ],
      avoidedHazards: ["I-10 East Bayou Bridge Crossing"],
      etaMinutes: 19,
      riskScore: 28,
      statusReason: "Northern bypass verified clear",
    },
    {
      id: "REQ-004",
      idempotencyKey: "seed-clinic-east-004",
      title: "Outpatient Food Rations & First Aid",
      recipientName: "Eastside Community Clinic",
      recipientCategory: "GENERAL_CLINIC",
      urgency: "MODERATE",
      priorityRank: 2,
      items: [
        {
          category: "food",
          quantity: 20,
          unitWeightKg: SUPPLY_UNIT_SPECS.food.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.food.unitVolumeM3,
        },
      ],
      destination: { lat: 29.8, lng: -95.08 },
      destinationLabel: "Channelview Outpatient Annex",
      disasterContext: "supply_disruption",
      requestedAt: minutesAgoIso(nowMs, 13),
      confidenceScore: 0.91,
      status: "DISPATCHED",
      assignedVehicleId: "VEH-102",
      assignedSupplierId: "SUP-EAST",
      freshnessStatus: "FRESH",
      routeWaypoints: [
        { lat: 29.74, lng: -94.96 },
        { lat: 29.8, lng: -95.08 },
      ],
      detourWaypoints: [
        { lat: 29.74, lng: -94.96 },
        { lat: 29.8, lng: -95.08 },
      ],
      avoidedHazards: [],
      etaMinutes: 17,
      riskScore: 22,
      statusReason: "Allocated non-scarce clinic rations",
    },
    {
      id: "REQ-005",
      idempotencyKey: "seed-depot-south-005",
      title: "Reserve Diesel Drum Replenishment",
      recipientName: "South Sector Staging Depot",
      recipientCategory: "REGIONAL_DEPOT",
      urgency: "MODERATE",
      priorityRank: 3,
      items: [
        {
          category: "fuel",
          quantity: 25,
          unitWeightKg: SUPPLY_UNIT_SPECS.fuel.unitWeightKg,
          unitVolumeM3: SUPPLY_UNIT_SPECS.fuel.unitVolumeM3,
        },
      ],
      destination: { lat: 29.52, lng: -95.3 },
      destinationLabel: "Brazoria Staging Yard",
      disasterContext: "supply_disruption",
      requestedAt: minutesAgoIso(nowMs, 14),
      confidenceScore: 0.9,
      status: "NEW",
      freshnessStatus: "FRESH",
      statusReason: "Queued below P1 Life-Critical dispatches",
    },
  ];

  const approvals: ApprovalItem[] = [
    {
      id: "APR-001",
      requestId: "REQ-001",
      requestTitle: "Trauma Insulin & Surgical Kits",
      recipientCategory: "HOSPITAL",
      badge: "CRITICAL OVERRIDE",
      riskScore: 76,
      triggerReasons: [
        "Scarce medical supply alert: Katy Cold-Chain Depot medicines drop near 20% threshold (21.3% remaining)",
        "Elevated flood perimeter proximity along Bayou Basin corridor",
      ],
      suppliesSummary: "18x medicines, 16x medical kits",
      scarcityAlert: true,
      scarcityDetails:
        "Katy Cold-Chain Depot medicines reserve drops to 32/150 (21.3%) and medical_kits to 34/150 (22.7%) after atomic reservation.",
      assignedVehicleId: "VEH-101",
      assignedVehicleCallsign: "RESCUE-ALPHA-4WD",
      supplierId: "SUP-WEST",
      supplierName: "Katy Cold-Chain Medical Depot",
      etaMinutes: 28,
      consensusReasoning:
        "Priority P1 Trauma Hospital request verified across all 5 specialist agents. RESCUE-ALPHA-4WD (High-Clearance 4WD) selected over standard refrigerated van due to flood perimeter hazards along Westpark corridor. Atomic medical inventory reserved at Katy Depot; awaiting Operator/Admin sign-off for scarce reserve drawdown.",
      agentRecommendations: [
        {
          agent: "WEATHER",
          verdict: "WARNING",
          note: "Bayou Basin flood zone active 2.4 km east of hospital; high-clearance 4WD required.",
        },
        {
          agent: "SUPPLY",
          verdict: "WARNING",
          note: "Atomic reservation holds 18 medicines & 16 medical kits; depot margin approaching 20% scarcity floor.",
        },
        {
          agent: "VEHICLE",
          verdict: "VERIFIED",
          note: "RESCUE-ALPHA-4WD ready (92% fuel, High-Clearance 4WD, 3500 kg payload).",
        },
        {
          agent: "ROUTING",
          verdict: "VERIFIED",
          note: "Southern bypass avoids I-10 East Bayou closure (+3.2 km, ETA 28m).",
        },
        {
          agent: "DISPATCH",
          verdict: "VERIFIED",
          note: "Idempotency key unique; manifest verified within weight/volume bounds.",
        },
      ],
      routeWaypoints: [
        { lat: 29.78, lng: -95.62 },
        { lat: 29.705, lng: -95.398 },
      ],
      detourWaypoints: [
        { lat: 29.78, lng: -95.62 },
        { lat: 29.718, lng: -95.54 },
        { lat: 29.69, lng: -95.46 },
        { lat: 29.705, lng: -95.398 },
      ],
      avoidedHazards: ["Bayou Basin Flash Flood Inundation Zone"],
      status: "PENDING_APPROVAL",
      createdAt: minutesAgoIso(nowMs, 5),
    },
  ];

  const agentStatuses: AgentStatusCard[] = [
    {
      agent: "WEATHER",
      status: "WARNING",
      lastAction: "Tracking 2 active hazard polygons & 2 road closures",
      updatedAt: nowIso,
    },
    {
      agent: "SUPPLY",
      status: "WARNING",
      lastAction: "Monitoring scarce cold-chain medicine levels at Katy Depot",
      updatedAt: nowIso,
    },
    {
      agent: "VEHICLE",
      status: "VERIFIED",
      lastAction: "5 fleet telemetry feeds verified fresh",
      updatedAt: nowIso,
    },
    {
      agent: "ROUTING",
      status: "VERIFIED",
      lastAction: "1 active flood bypass corridor computed (+3.2 km)",
      updatedAt: nowIso,
    },
    {
      agent: "DISPATCH",
      status: "VERIFIED",
      lastAction: "Idempotency ledger armed; 3 active manifests",
      updatedAt: nowIso,
    },
    {
      agent: "SUPERVISOR",
      status: "WARNING",
      lastAction: "1 P1 Hospital dispatch awaiting HITL sign-off",
      updatedAt: nowIso,
    },
  ];

  const agentMessages: AgentMessage[] = [
    {
      id: "MSG-001",
      timestamp: minutesAgoIso(nowMs, 5),
      agent: "WEATHER",
      status: "WARNING",
      requestId: "REQ-001",
      summary:
        "NOAA Doppler mesh confirms CRITICAL flash-flood polygon across Bayou Basin & I-10 East closure.",
      details: ["Confidence: 93%", "High-clearance 4WD mandatory for Sector Central"],
      confidence: 0.93,
    },
    {
      id: "MSG-002",
      timestamp: minutesAgoIso(nowMs, 4),
      agent: "SUPPLY",
      status: "WARNING",
      requestId: "REQ-001",
      summary:
        "Reserved 18x medicines + 16x medical kits at Katy Cold-Chain Depot; medical stock approaching 20% threshold.",
      details: ["Post-reserve margin: 21.3%", "Priority 1 Hospital allocation lock active"],
      confidence: 0.95,
    },
    {
      id: "MSG-003",
      timestamp: minutesAgoIso(nowMs, 4),
      agent: "VEHICLE",
      status: "VERIFIED",
      requestId: "REQ-001",
      summary:
        "Assigned RESCUE-ALPHA-4WD (HIGH_CLEARANCE_4WD, 92% fuel) to bypass submerged access roads.",
      details: ["Payload: 204 kg / 3500 kg", "GPS telemetry age: 1m (FRESH)"],
      confidence: 0.96,
    },
    {
      id: "MSG-004",
      timestamp: minutesAgoIso(nowMs, 3),
      agent: "ROUTING",
      status: "VERIFIED",
      requestId: "REQ-001",
      summary:
        "Computed safe southern detour avoiding Bayou Basin flood zone (ETA 28m).",
      details: ["Detour penalty: +3.2 km", "0 roadblock intersections"],
      confidence: 0.94,
    },
    {
      id: "MSG-005",
      timestamp: minutesAgoIso(nowMs, 2),
      agent: "DISPATCH",
      status: "VERIFIED",
      requestId: "REQ-001",
      summary:
        "Idempotency key verified unique (seed-hosp-memorial-001); manifest locked pending HITL review.",
      details: ["No duplicate conflict", "Order queued for Supervisor escalation"],
      confidence: 0.98,
    },
    {
      id: "MSG-006",
      timestamp: minutesAgoIso(nowMs, 1),
      agent: "SUPERVISOR",
      status: "WARNING",
      requestId: "REQ-001",
      summary:
        "Routed Memorial Trauma Center dispatch (APR-001) to Human-in-the-Loop approval due to scarce medical reserves & flood proximity.",
      details: ["Risk Score: 76/100", "P1 Life-Critical prioritized over Regional Depot"],
      confidence: 0.95,
    },
  ];

  let auditLog: AuditLogEntry[] = [];
  const seedEntries: Array<
    Omit<AuditLogEntry, "id" | "sequence" | "previousHash" | "hash">
  > = [
    {
      timestamp: minutesAgoIso(nowMs, 12),
      actor: "SWARM-INGEST-GATE",
      actorRole: "Admin",
      actionType: "STREAM_VALIDATION",
      rationale:
        "Validated 4 real-time Zod schemas (Weather, Warehouse, Fleet GPS, Relief Requests); all initial feeds FRESH.",
      freshnessStatus: "FRESH",
      outcome: "SUCCESS",
    },
    {
      timestamp: minutesAgoIso(nowMs, 8),
      actor: "ROUTING-AGENT",
      actorRole: "Operator",
      actionType: "HAZARD_AVOIDANCE_DISPATCH",
      rationale:
        "Dispatched REQ-003 (Bayou Senior Shelter, P1) via northern bypass avoiding I-10 East Bayou closure.",
      freshnessStatus: "FRESH",
      outcome: "SUCCESS",
    },
    {
      timestamp: minutesAgoIso(nowMs, 5),
      actor: "SUPERVISOR-AGENT",
      actorRole: "Operator",
      actionType: "HITL_APPROVAL_QUEUED",
      rationale:
        "Gated REQ-001 (Memorial Trauma Center, P1) into PENDING_APPROVAL (APR-001): scarce cold-chain medicine margin & flood risk 76/100.",
      freshnessStatus: "FRESH",
      outcome: "PENDING",
    },
  ];

  seedEntries.forEach((entry, idx) => {
    const created = createChainedAuditEntry(
      auditLog,
      entry,
      `AUD-00${idx + 1}`,
    );
    auditLog = [...auditLog, created];
  });

  return {
    crisisBanner:
      "ACTIVE CRISIS: GULF COAST FLOOD & CYCLONE CORRIDOR — AUTONOMOUS SWARM COORDINATOR",
    weatherFeeds,
    suppliers,
    vehicles,
    requests: sortReliefRequestsByPriority(rawRequests),
    approvals,
    agentStatuses,
    agentMessages,
    auditLog,
    processedIdempotencyKeys: rawRequests.map((r) => r.idempotencyKey),
    hazardsAvoidedCount: 2,
    lastUpdatedAt: nowIso,
    geminiActive: isGeminiConfigured(),
  };
}
