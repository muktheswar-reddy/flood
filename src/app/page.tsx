import { computeSwarmKpis } from "@/agents/orchestrator";
import { createInitialSwarmState } from "@/agents/seedData";
import { verifyAuditChain } from "@/lib/cryptoHash";
import { redactSwarmStateForRole } from "@/lib/security";
import { CommandCenter } from "@/components/CommandCenter";
import { isFirebaseConfigured } from "@/services/firebaseService";
import { isGeminiConfigured } from "@/services/geminiService";

// Deterministic SSR baseline timestamp avoids hydration mismatches across server & client
const SSR_BASELINE_MS = Date.parse("2026-12-10T12:30:00.000Z");

export default function HomePage(): React.ReactElement {
  const baselineState = redactSwarmStateForRole(
    createInitialSwarmState(SSR_BASELINE_MS),
    "Operator",
  );
  const kpis = computeSwarmKpis(baselineState);
  const chainStatus = verifyAuditChain(baselineState.auditLog);

  return (
    <CommandCenter
      initialState={baselineState}
      initialKpis={kpis}
      initialChainValid={chainStatus.valid}
      initialChainReason={chainStatus.reason}
      initialServices={{
        gemini: isGeminiConfigured(),
        maps: Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim()),
        firebase: isFirebaseConfigured(),
      }}
    />
  );
}
