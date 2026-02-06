import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { issues, pendingActions } from "../db/schema";
import { applyKarma } from "../services/karma";
import { getConfigValue } from "../services/config-store";
import { sendEscalationEmail } from "../services/notifier";
import type { TriageResult } from "../types/triage";
import type { WebhookIssue } from "../types/webhook";

interface ProcessInput {
  githubIssue: WebhookIssue;
  userId: number;
  triageResult: TriageResult;
}

/**
 * Stores triage result, applies karma, and queues pending actions.
 */
export async function processResult(input: ProcessInput): Promise<void> {
  const { githubIssue, userId, triageResult } = input;
  const db = getDb();

  // 1. Upsert issue row
  const existingIssue = await db
    .select()
    .from(issues)
    .where(eq(issues.githubId, githubIssue.id))
    .limit(1);

  let issueId: number;

  if (existingIssue.length > 0) {
    issueId = existingIssue[0].id;
    await db
      .update(issues)
      .set({
        title: githubIssue.title,
        body: githubIssue.body,
        state: githubIssue.state,
        labels: githubIssue.labels.map((l) => l.name),
        triageStatus: "triaged",
        triageResult: triageResult as unknown as Record<string, unknown>,
        updatedAt: new Date(),
      })
      .where(eq(issues.id, issueId));
  } else {
    const [newIssue] = await db
      .insert(issues)
      .values({
        githubId: githubIssue.id,
        githubNumber: githubIssue.number,
        title: githubIssue.title,
        body: githubIssue.body,
        authorId: userId,
        state: githubIssue.state,
        labels: githubIssue.labels.map((l) => l.name),
        authorAssociation: githubIssue.author_association,
        triageStatus: "triaged",
        triageResult: triageResult as unknown as Record<string, unknown>,
      })
      .returning();
    issueId = newIssue.id;
  }

  // 2. Apply karma
  const karmaEnabled = await getConfigValue("karma_enabled", true);
  if (karmaEnabled) {
    await applyKarma(userId, issueId, triageResult);
  }

  // 3. Queue labels if suggested
  if (triageResult.classification.suggested_labels.length > 0) {
    const autoApproveLabels = await getConfigValue("auto_approve_labels", false);
    await db.insert(pendingActions).values({
      issueId,
      actionType: "label",
      payload: {
        labels: triageResult.classification.suggested_labels,
        issue_number: githubIssue.number,
      },
      status: autoApproveLabels ? "approved" : "pending",
    });
  }

  // 5. Email escalation for high-severity issues
  const emailEnabled = await getConfigValue("email_notifications_enabled", true);
  const threshold = await getConfigValue("email_escalation_threshold", "high");

  const severityOrder = ["low", "medium", "high", "critical"];
  const issueSeverityIdx = severityOrder.indexOf(triageResult.classification.severity);
  const thresholdIdx = severityOrder.indexOf(threshold);

  if (emailEnabled && issueSeverityIdx >= thresholdIdx) {
    await sendEscalationEmail(githubIssue, triageResult);
    await db
      .update(issues)
      .set({ triageStatus: "escalated", updatedAt: new Date() })
      .where(eq(issues.id, issueId));
  }
}
