import { createHash } from "node:crypto";
import type {
  AuditLogEntry,
  AuditOutcome,
  FreshnessStatus,
  UserRole,
} from "@/schemas/logistics";

export const GENESIS_AUDIT_HASH =
  "0000000000000000000000000000000000000000000000000000000000000000";

export interface AuditHashPayload {
  sequence: number;
  timestamp: string;
  actor: string;
  actorRole: UserRole;
  actionType: string;
  rationale: string;
  freshnessStatus: FreshnessStatus;
  outcome: AuditOutcome;
  previousHash: string;
}

/**
 * Computes a deterministic SHA-256 integrity hash chaining this audit entry
 * to the previous entry's cryptographic digest.
 */
export function computeAuditEntryHash(payload: AuditHashPayload): string {
  const canonical = JSON.stringify({
    sequence: payload.sequence,
    timestamp: payload.timestamp,
    actor: payload.actor,
    actorRole: payload.actorRole,
    actionType: payload.actionType,
    rationale: payload.rationale,
    freshnessStatus: payload.freshnessStatus,
    outcome: payload.outcome,
    previousHash: payload.previousHash,
  });

  return createHash("sha256").update(canonical).digest("hex");
}

/**
 * Appends a new cryptographically chained entry to an existing audit ledger.
 */
export function createChainedAuditEntry(
  existingLog: readonly AuditLogEntry[],
  input: Omit<AuditHashPayload, "sequence" | "previousHash">,
  id: string,
): AuditLogEntry {
  const lastEntry = existingLog.at(-1);
  const sequence = lastEntry ? lastEntry.sequence + 1 : 1;
  const previousHash = lastEntry ? lastEntry.hash : GENESIS_AUDIT_HASH;

  const hash = computeAuditEntryHash({
    sequence,
    timestamp: input.timestamp,
    actor: input.actor,
    actorRole: input.actorRole,
    actionType: input.actionType,
    rationale: input.rationale,
    freshnessStatus: input.freshnessStatus,
    outcome: input.outcome,
    previousHash,
  });

  return {
    id,
    sequence,
    timestamp: input.timestamp,
    actor: input.actor,
    actorRole: input.actorRole,
    actionType: input.actionType,
    rationale: input.rationale,
    freshnessStatus: input.freshnessStatus,
    outcome: input.outcome,
    previousHash,
    hash,
  };
}

export interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  brokenIndex: number | null;
  reason: string;
}

/**
 * Verifies the entire SHA-256 hash chain for sequence continuity, link integrity,
 * and cryptographic digest validity.
 */
export function verifyAuditChain(
  entries: readonly AuditLogEntry[],
): AuditChainVerification {
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!entry) {
      return {
        valid: false,
        checkedCount: i,
        brokenIndex: i,
        reason: `Missing audit entry at index ${i}`,
      };
    }

    const expectedSequence = i + 1;
    if (entry.sequence !== expectedSequence) {
      return {
        valid: false,
        checkedCount: i,
        brokenIndex: i,
        reason: `Sequence mismatch at index ${i}: expected ${expectedSequence}, got ${entry.sequence}`,
      };
    }

    const prevEntry = i === 0 ? undefined : entries[i - 1];
    const expectedPrevHash = prevEntry ? prevEntry.hash : GENESIS_AUDIT_HASH;
    if (entry.previousHash !== expectedPrevHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenIndex: i,
        reason: `Previous hash mismatch at sequence ${entry.sequence}`,
      };
    }

    const recomputedHash = computeAuditEntryHash({
      sequence: entry.sequence,
      timestamp: entry.timestamp,
      actor: entry.actor,
      actorRole: entry.actorRole,
      actionType: entry.actionType,
      rationale: entry.rationale,
      freshnessStatus: entry.freshnessStatus,
      outcome: entry.outcome,
      previousHash: entry.previousHash,
    });

    if (entry.hash !== recomputedHash) {
      return {
        valid: false,
        checkedCount: i,
        brokenIndex: i,
        reason: `Tampered digest detected at sequence ${entry.sequence}`,
      };
    }
  }

  return {
    valid: true,
    checkedCount: entries.length,
    brokenIndex: null,
    reason: `All ${entries.length} SHA-256 chained audit records verified intact`,
  };
}
