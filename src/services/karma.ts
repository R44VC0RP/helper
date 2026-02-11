import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { users, karmaEvents } from "../db/schema";
import type { TriageResult } from "../types/triage";

/**
 * Applies a small karma adjustment based on triage outcome.
 *
 * The contributor score (from contributor-score.ts) is the primary
 * rating system. Karma adjustments are lightweight triage-event signals
 * that accumulate over time. They are NOT punitive for issue quality.
 */
export async function applyKarma(
  userId: number,
  issueId: number,
  triage: TriageResult,
): Promise<void> {
  const { delta, reason } = computeKarmaDelta(triage);

  if (delta === 0) return;

  const db = getDb();

  // Check if we already applied karma for this issue (idempotent)
  const existing = await db
    .select()
    .from(karmaEvents)
    .where(eq(karmaEvents.issueId, issueId))
    .limit(1);

  if (existing.length > 0) {
    console.log(`[karma] Skipping duplicate karma for issue ${issueId}`);
    return;
  }

  await db.insert(karmaEvents).values({
    userId,
    issueId,
    delta,
    reason,
  });

  console.log(`[karma] User ${userId}: ${delta > 0 ? "+" : ""}${delta} (${reason})`);
}

/**
 * Manually adjust karma via API.
 */
export async function adjustKarma(
  userId: number,
  delta: number,
  reason: string,
): Promise<void> {
  const db = getDb();

  await db.insert(karmaEvents).values({
    userId,
    delta,
    reason,
  });
}

/**
 * Karma deltas are now contribution-neutral.
 * We only record events for tracking purposes — the actual
 * user score comes from the contributor-score service.
 *
 * Positive deltas: confirmed high-quality bug reports
 * Neutral (0): features, questions, config issues — all fine
 * Negative deltas: only for clear duplicates (signal, not punishment)
 */
function computeKarmaDelta(triage: TriageResult): { delta: number; reason: string } {
  const hasDuplicates = triage.related_issues.some((i) => i.relationship === "duplicate");

  // Confirmed bug with high confidence — good signal
  if (triage.type === "bug" && triage.confidence >= 0.7) {
    return { delta: 1, reason: "Confirmed bug report" };
  }

  // Clear duplicate
  if (triage.type === "duplicate" || hasDuplicates) {
    return { delta: -1, reason: "Duplicate issue" };
  }

  // Everything else is neutral
  return { delta: 0, reason: "Neutral" };
}
