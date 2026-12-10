# AEGIS Swarm — Autonomous Emergency Response & Supply Chain Logistics

Production-grade multi-agent disaster logistics platform coordinating food, water, medicines, fuel, blankets, and medical kits across floods, cyclones, earthquakes, wildfires, and major supply-chain disruptions.

---

## Google Services Integration Architecture

| Google Service | SDK / Module | File Path & Symbols | Behavior & Fallback |
| :--- | :--- | :--- | :--- |
| **Gemini API** | `@google/genai` (`GoogleGenAI`, `ai.models.generateContent` with `responseMimeType: "application/json"`) | [`src/services/geminiService.ts`](src/services/geminiService.ts) (`analyzeWithGemini`, `generateSupervisorConsensusWithGemini`, `summarizeHazardWithGemini`) | Active in `supervisorAgent.ts` and `weatherHazardAgent.ts` when `GEMINI_API_KEY` is set; deterministic structured fallback when unset for 100% deterministic CI/test execution. |
| **Google Maps Platform** | Maps JavaScript API (`google.maps.importLibrary("maps")`, `"marker"` `AdvancedMarkerElement`, `"geometry"` `poly.containsLocation`, `"core"` `ColorScheme`, `TrafficLayer`) | [`src/lib/googleMapsLoader.ts`](src/lib/googleMapsLoader.ts), [`src/components/DispatchHazardMap.tsx`](src/components/DispatchHazardMap.tsx), [`src/components/PendingApprovalsView.tsx`](src/components/PendingApprovalsView.tsx), [`src/types/google-maps.d.ts`](src/types/google-maps.d.ts) | Renders live dark-themed Google Maps (`hybrid`/`roadmap`/`terrain`), `TrafficLayer`, hazard polygons, `AdvancedMarkerElement` pins, and cyan detour polylines via `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` or the UI key connector; interactive SVG Tactical Map fallback when unset. |
| **Firebase** | `firebase/app` (`initializeApp`), `firebase/auth` (`getAuth`), `firebase/firestore` (`getFirestore`, `setDoc`, `getDocs`) | [`src/services/firebaseService.ts`](src/services/firebaseService.ts) (`getFirebaseContext`, `persistRecordToFirestore`, `fetchAuditLogFromFirestore`, `verifyFirebaseRbacSession`) | Persists relief requests, HITL approval decisions, and SHA-256 audit log entries to Firestore and resolves RBAC Auth context when Firebase env vars are set; automatic in-memory fallback when absent. |

---

## Requirement-to-Code Traceability Matrix

| Domain Requirement | Implementation File(s) | Exported Function(s) / Symbols | UI Component |
| :--- | :--- | :--- | :--- |
| **4-Stream Zod Ingestion & Validation** | `src/schemas/logistics.ts`, `src/app/api/swarm/requests/route.ts`, `src/app/api/swarm/simulate/route.ts`, `src/app/api/swarm/approvals/route.ts`, `src/app/api/swarm/audit/route.ts` | `WeatherHazardFeedSchema`, `SupplierWarehouseSchema`, `VehicleTelemetrySchema`, `ReliefRequestSchema`, `CreateReliefRequestInputSchema`, `ApprovalDecisionInputSchema`, `AuditQuerySchema` | `ReliefRequestModal` (`src/components/ReliefRequestModal.tsx`) |
| **Stale-Data & Low-Confidence Guardrails** | `src/lib/freshness.ts`, `src/agents/weatherHazardAgent.ts`, `src/agents/vehicleAgent.ts`, `src/agents/orchestrator.ts` | `evaluateFreshness`, `getGuardrailThresholds`, `runWeatherHazardAgent`, `injectStaleSensorFaultsSimulation` | `CommandCenter` (`STALE` / `UNCERTAIN` badges), `AuditSecurityView` |
| **Life-Critical Priority 1 Ranking** | `src/schemas/logistics.ts`, `src/lib/freshness.ts` | `getPriorityRankForRecipient`, `sortReliefRequestsByPriority` | `CommandCenter` (`P1 LIFE-CRITICAL` Hospital/Rescue/Shelter cards) |
| **Agent 1: Weather & Hazard Agent** | `src/agents/weatherHazardAgent.ts`, `src/lib/geo.ts` | `runWeatherHazardAgent`, `isPointInPolygon`, `doesSegmentIntersectPolygon` | `CommandCenter` (6-Agent Grid), `DispatchHazardMap` |
| **Agent 2: Supply Agent & Atomic Reservations** | `src/agents/supplyAgent.ts` | `runSupplyAgent`, `reserveSupplierStock`, `releaseSupplierReservation` | `CommandCenter`, `PendingApprovalsView` (Scarcity Alert) |
| **Agent 3: Vehicle Agent** | `src/agents/vehicleAgent.ts` | `runVehicleAgent` | `CommandCenter`, `DispatchHazardMap` |
| **Agent 4: Routing & Dynamic Mid-Transit Rerouting** | `src/agents/routingAgent.ts`, `src/lib/geo.ts`, `src/agents/orchestrator.ts` | `runRoutingAgent`, `monitorActiveDispatchesForReroute`, `computeSafeDetourRoute`, `triggerFloodHazardSimulation` | `DispatchHazardMap` (Cyan detours), `CommandCenter` |
| **Agent 5: Dispatch Agent (Idempotency & Impossible Orders)** | `src/agents/dispatchAgent.ts`, `src/agents/orchestrator.ts` | `runDispatchAgent`, `isDuplicateIdempotencyKey`, `processReliefRequestInSwarm` | `ReliefRequestModal` (Presets & Alert banner) |
| **Agent 6: Supervisor Agent & Orchestrator** | `src/agents/supervisorAgent.ts`, `src/agents/orchestrator.ts` | `runSupervisorAgent`, `getOrInitSwarmState`, `computeSwarmKpis`, `triggerScarceMedicalSimulation` | `CommandCenter` (`aria-live="polite"` collaboration feed) |
| **Human-in-the-Loop (HITL) Approval Workflow** | `src/agents/supervisorAgent.ts`, `src/agents/orchestrator.ts`, `src/app/api/swarm/approvals/route.ts` | `resolveApprovalDecisionInSwarm`, `POST /api/swarm/approvals` | `PendingApprovalsView` (`src/components/PendingApprovalsView.tsx`) |
| **Immutable SHA-256 Chained Audit Ledger** | `src/lib/cryptoHash.ts`, `src/app/api/swarm/audit/route.ts` | `computeAuditEntryHash`, `createChainedAuditEntry`, `verifyAuditChain`, `GET /api/swarm/audit` | `AuditSecurityView` (`src/components/AuditSecurityView.tsx`) |
| **RBAC, PII Redaction, Rate Limiting & Security Headers** | `src/lib/security.ts`, `next.config.ts`, `src/services/firebaseService.ts` | `canMutateForRole`, `redactSwarmStateForRole`, `checkRateLimit`, `safeApiError`, `headers()` | `CommandCenter` (RBAC selector), `AuditSecurityView` (Masking sidebar) |
| **WCAG 2.1 AA Semantic UI & Error Recovery** | `src/components/CommandCenter.tsx`, `src/components/ErrorBoundary.tsx`, `src/app/globals.css`, `src/app/layout.tsx` | `CommandCenter`, `ErrorBoundary`, `.visually-hidden`, `.skip-link`, `role="tablist"` | All 3 Command Center tabs + `<dialog>` modal |
| **Automated Unit, Integration & Accessibility Tests** | `src/tests/*.test.{ts,tsx}` | `priorityAndFreshness.test.ts`, `safetyAndDispatch.test.ts`, `securityAndRbac.test.ts`, `swarmIntegration.test.ts`, `accessibility.test.tsx` | Automated `vitest run` + `axe-core` |

---

## Local Setup & Verification

```bash
cp .env.example .env.local
npm install
npx tsc --noEmit
npm run lint
npm test
npm run build
npm run start
```

## Cloud Deployment

- **Vercel:** Deployed directly via `vercel --prod --yes` (`Next.js App Router` + `/api/*` serverless functions).
- **Render Blueprint:** Configured in [`render.yaml`](render.yaml) (`buildCommand: npm ci && npm run build`, `startCommand: npm run start`, `healthCheckPath: /api/health`) for 1-click deploy from `https://github.com/muktheswar-reddy/flood`.
