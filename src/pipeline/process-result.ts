import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { issues, pendingActions } from "../db/schema";
import { applyKarma } from "../services/karma";
import { getConfigValue } from "../services/config-store";
import { sendEscalationEmail } from "../services/notifier";
import type { TriageResult } from "../types/triage";
import type { WebhookIssue } from "../types/webhook";
import type { ReleaseContext } from "../services/release-monitor";

function generateFallbackComment(issue: WebhookIssue, triage: TriageResult): string {
  const lines: string[] = [];
  lines.push(`Thanks for filing this issue, @${issue.user.login}!`);
  lines.push("");

  if (triage.tldr) {
    lines.push(triage.tldr);
    lines.push("");
  }

  if (triage.recommended_action === "duplicate" && triage.related_issues.length > 0) {
    const dup = triage.related_issues.find((i) => i.relationship === "duplicate");
    if (dup) {
      lines.push(`This looks like it may be a duplicate of #${dup.number}. Please check if that issue covers your report.`);
    }
  } else if (triage.recommended_action === "needs-info") {
    lines.push("Could you provide some more details? Specifically:");
    lines.push("- Steps to reproduce the issue");
    lines.push("- Your OpenCode version (`opencode --version`)");
    lines.push("- Your OS and terminal");
  } else if (triage.recommended_action === "confirm-bug") {
    lines.push("We've confirmed this looks like a valid bug. We'll look into it.");
  } else if (triage.recommended_action === "valid-feature") {
    lines.push("Thanks for the feature request! We'll review this for a future release.");
  } else {
    lines.push("We'll take a look and follow up.");
  }

  return lines.join("\n");
}

interface ProcessInput {
  githubIssue: WebhookIssue;
  userId: number;
  triageResult: TriageResult;
  releaseContext?: ReleaseContext;
}

/**
 * Stores triage result, applies karma, and queues pending actions.
 */
export async function processResult(input: ProcessInput): Promise<void> {
  const { githubIssue, userId, triageResult, releaseContext } = input;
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

  // 3. Queue draft comment for approval
  const comment = triageResult.draft_comment && triageResult.draft_comment.length > 0
    ? triageResult.draft_comment
    : generateFallbackComment(githubIssue, triageResult);

  await db.insert(pendingActions).values({
    issueId,
    actionType: "comment",
    payload: {
      body: comment,
      issue_number: githubIssue.number,
    },
    status: "pending",
  });

  // 5. Email escalation for high-severity issues (threshold lowered during post-release window)
  const emailEnabled = await getConfigValue("email_notifications_enabled", true);
  const normalThreshold = await getConfigValue("email_escalation_threshold", "high");
  const threshold = releaseContext
    ? await getConfigValue("post_release_escalation_threshold", "medium")
    : normalThreshold;

  const severityOrder = ["low", "medium", "high", "critical"];
  const issueSeverityIdx = severityOrder.indexOf(triageResult.severity);
  const thresholdIdx = severityOrder.indexOf(threshold);

  if (emailEnabled && issueSeverityIdx >= thresholdIdx) {
    try {
      await sendEscalationEmail(githubIssue, triageResult, releaseContext);
      await db
        .update(issues)
        .set({ triageStatus: "escalated", updatedAt: new Date() })
        .where(eq(issues.id, issueId));
    } catch (err) {
      console.error(`[pipeline] Escalation email failed for #${githubIssue.number}:`, err);
      // Don't rethrow — the triage and pending actions are already saved
    }
  }
}
