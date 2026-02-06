import { getEnv } from "../config";
import type { TriageResult } from "../types/triage";
import type { WebhookIssue } from "../types/webhook";

/**
 * Sends an escalation email via Inbound for high-severity issues.
 */
export async function sendEscalationEmail(
  issue: WebhookIssue,
  triage: TriageResult
): Promise<void> {
  const env = getEnv();

  if (!env.NOTIFICATION_FROM || !env.NOTIFICATION_TO) {
    console.log("[notifier] Email notifications not configured, skipping");
    return;
  }

  const subject = `[${triage.classification.severity.toUpperCase()}] Issue #${issue.number}: ${issue.title}`;

  const body = `
Issue Triage Escalation
=======================

Issue: #${issue.number} - ${issue.title}
URL: ${issue.html_url}
Author: ${issue.user.login} (${issue.author_association})
Severity: ${triage.classification.severity}
Type: ${triage.classification.type}
Component: ${triage.classification.component}
Confidence: ${(triage.confidence * 100).toFixed(0)}%

Summary
-------
${triage.summary}

Recommended Action
------------------
${triage.recommended_action}

${triage.duplicates.length > 0 ? `Potential Duplicates\n-------------------\n${triage.duplicates.map((d) => `- #${d.issue_number}: ${d.title} (${d.similarity})`).join("\n")}` : ""}

${triage.related_prs.length > 0 ? `Related PRs\n-----------\n${triage.related_prs.map((p) => `- #${p.pr_number}: ${p.title}`).join("\n")}` : ""}
`.trim();

  // Use Inbound email API
  // For now, log it - actual Inbound integration will use the inbound tools
  console.log(`[notifier] Would send email to ${env.NOTIFICATION_TO}:`);
  console.log(`  Subject: ${subject}`);
  console.log(`  Body length: ${body.length} chars`);

  // TODO: Integrate with Inbound email API
  // This will be wired up when the Inbound tools are available in the runtime
}
