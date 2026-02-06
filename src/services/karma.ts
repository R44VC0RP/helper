import { eq, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { users, karmaEvents } from "../db/schema";
import type { TriageResult } from "../types/triage";

/**
 * Applies karma based on triage classification.
 */
export async function applyKarma(
  userId: number,
  issueId: number,
  triage: TriageResult
): Promise<void> {
  const { delta, reason } = computeKarmaDelta(triage);

  if (delta === 0) return;

  const db = getDb();

  // Insert karma event
  await db.insert(karmaEvents).values({
    userId,
    issueId,
    delta,
    reason,
  });

  // Update user's total karma
  await db
    .update(users)
    .set({
      karmaScore: sql`${users.karmaScore} + ${delta}`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));

  console.log(`[karma] User ${userId}: ${delta > 0 ? "+" : ""}${delta} (${reason})`);
}

/**
 * Manually adjust karma via API.
 */
export async function adjustKarma(
  userId: number,
  delta: number,
  reason: string
): Promise<void> {
  const db = getDb();

  await db.insert(karmaEvents).values({
    userId,
    delta,
    reason,
  });

  await db
    .update(users)
    .set({
      karmaScore: sql`${users.karmaScore} + ${delta}`,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId));
}

function computeKarmaDelta(triage: TriageResult): { delta: number; reason: string } {
  const { type, severity, is_user_specific } = triage.classification;
  const hasDuplicates = triage.duplicates.some((d) => d.similarity === "high");

  // Duplicate
  if (type === "duplicate" || hasDuplicates) {
    return { delta: -1, reason: "Duplicate of existing issue" };
  }

  // Config error filed as bug
  if (type === "config-error" || is_user_specific) {
    return { delta: -1, reason: "User-specific/config issue" };
  }

  // Real bug
  if (type === "bug") {
    // High confidence, good report
    if (triage.confidence >= 0.7) {
      return { delta: 2, reason: "Confirmed bug report" };
    }
    return { delta: 1, reason: "Possible bug report" };
  }

  // Low-effort check (short body, no details)
  if (type === "question" && triage.confidence < 0.3) {
    return { delta: -2, reason: "Low-effort issue" };
  }

  // Feature requests and questions are neutral
  return { delta: 0, reason: "Neutral" };
}
