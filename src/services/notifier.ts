import { getEnv } from "../config";
import type { TriageResult } from "../types/triage";
import type { WebhookIssue } from "../types/webhook";
import type { ReleaseContext } from "./release-monitor";

const INBOUND_API_URL = "https://api.inbound.new/v2/emails";

/**
 * Sends an escalation email via Inbound for high-severity issues.
 */
export async function sendEscalationEmail(
  issue: WebhookIssue,
  triage: TriageResult,
  releaseContext?: ReleaseContext,
): Promise<void> {
  const env = getEnv();

  if (!env.NOTIFICATION_FROM || !env.NOTIFICATION_TO) {
    console.log("[notifier] Email notifications not configured (missing NOTIFICATION_FROM or NOTIFICATION_TO), skipping");
    return;
  }

  if (!env.INBOUND_EMAIL_API) {
    console.log("[notifier] INBOUND_EMAIL_API key not set, skipping");
    return;
  }

  const subjectPrefix = releaseContext ? "[POST-RELEASE] " : "";
  const subject = `${subjectPrefix}[${triage.severity.toUpperCase()}] Issue #${issue.number}: ${issue.title}`;

  const htmlBody = buildHtmlEmail(issue, triage, releaseContext);

  console.log(`[notifier] Sending escalation email for #${issue.number} (${triage.severity}) to ${env.NOTIFICATION_TO}`);

  const res = await fetch(INBOUND_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${env.INBOUND_EMAIL_API}`,
    },
    body: JSON.stringify({
      from: env.NOTIFICATION_FROM,
      to: [env.NOTIFICATION_TO],
      subject,
      html: htmlBody,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`[notifier] Inbound API returned ${res.status}: ${body}`);
  }

  const data = await res.json().catch(() => ({}));
  console.log(`[notifier] Email sent successfully for #${issue.number}:`, data);
}

function buildHtmlEmail(issue: WebhookIssue, triage: TriageResult, releaseContext?: ReleaseContext): string {
  const severityColor: Record<string, string> = {
    critical: "#cf222e",
    high: "#bc4c00",
    medium: "#9a6700",
    low: "#116329",
  };
  const color = severityColor[triage.severity] || "#57606a";

  const relatedIssuesHtml = triage.related_issues.length > 0
    ? `
      <h3 style="margin:16px 0 8px;font-size:14px;color:#24292f;">Related Issues</h3>
      <ul style="margin:0;padding-left:20px;">
        ${triage.related_issues.map((i) =>
          `<li><a href="https://github.com/anomalyco/opencode/issues/${i.number}">#${i.number}: ${esc(i.title)}</a> <span style="color:#57606a;">(${i.relationship}${i.state === "closed" ? ", closed" : ""})</span></li>`
        ).join("")}
      </ul>`
    : "";

  const relatedPRsHtml = triage.related_prs.length > 0
    ? `
      <h3 style="margin:16px 0 8px;font-size:14px;color:#24292f;">Related PRs</h3>
      <ul style="margin:0;padding-left:20px;">
        ${triage.related_prs.map((p) =>
          `<li><a href="https://github.com/anomalyco/opencode/pull/${p.number}">#${p.number}: ${esc(p.title)}</a> <span style="color:#57606a;">(${p.state})</span></li>`
        ).join("")}
      </ul>`
    : "";

  const codeRefsHtml = triage.code_references.length > 0
    ? `
      <h3 style="margin:16px 0 8px;font-size:14px;color:#24292f;">Code References</h3>
      <ul style="margin:0;padding-left:20px;">
        ${triage.code_references.map((r) =>
          `<li><code style="background:#eff1f3;padding:1px 4px;border-radius:3px;font-size:12px;">${esc(r.file)}${r.line ? `:${r.line}` : ""}</code> &mdash; ${esc(r.description)}</li>`
        ).join("")}
      </ul>`
    : "";

  const postReleaseBanner = releaseContext
    ? `
      <div style="padding:12px 16px;background:#fff8c5;border:1px solid #d4a72c;border-radius:6px;margin-bottom:16px;">
        <strong style="font-size:14px;color:#9a6700;">&#9888; Post-Release Alert</strong>
        <p style="margin:4px 0 0;font-size:13px;color:#6e5600;">
          This issue was filed ${releaseContext.hoursAgo}h after release
          <a href="${releaseContext.compareUrl}" style="color:#0969da;font-weight:600;">${esc(releaseContext.tag)}</a>.
          ${triage.possibly_recent_regression ? " The triage agent flagged this as a <strong>possible regression</strong>." : ""}
        </p>
      </div>`
    : "";

  return `
<div style="font-family:-apple-system,system-ui,'Segoe UI',Helvetica,Arial,sans-serif;max-width:640px;margin:0 auto;color:#24292f;">
  <div style="padding:16px 20px;background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px 6px 0 0;">
    <span style="display:inline-block;padding:3px 8px;border-radius:12px;font-size:12px;font-weight:600;color:#fff;background:${color};">
      ${triage.severity.toUpperCase()}
    </span>
    <span style="display:inline-block;padding:3px 8px;border-radius:12px;font-size:12px;font-weight:500;background:#eaeef2;color:#57606a;margin-left:4px;">
      ${triage.type}
    </span>
    ${triage.confidence != null ? `<span style="font-size:12px;color:#8b949e;margin-left:8px;">${Math.round(triage.confidence * 100)}% confidence</span>` : ""}
  </div>
  <div style="padding:20px;border:1px solid #d0d7de;border-top:none;border-radius:0 0 6px 6px;background:#fff;">
    ${postReleaseBanner}
    <h2 style="margin:0 0 4px;font-size:18px;">
      <a href="${issue.html_url}" style="color:#0969da;text-decoration:none;">#${issue.number}</a>
      ${esc(issue.title)}
    </h2>
    <p style="margin:0 0 16px;font-size:13px;color:#57606a;">
      by <strong>${esc(issue.user.login)}</strong> (${issue.author_association})
      ${triage.component ? ` &middot; ${esc(triage.component)}` : ""}
    </p>

    <div style="padding:12px 16px;background:#f6f8fa;border:1px solid #d0d7de;border-radius:6px;margin-bottom:16px;">
      <p style="margin:0;font-size:14px;line-height:1.5;">${esc(triage.tldr)}</p>
    </div>

    <h3 style="margin:0 0 8px;font-size:14px;color:#24292f;">Explanation</h3>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">${esc(triage.explanation)}</p>

    <div style="padding:12px 16px;background:#ddf4ff;border:1px solid #54aeff;border-radius:6px;margin-bottom:16px;">
      <strong style="font-size:13px;">Recommendation:</strong>
      <span style="font-size:13px;">${esc(triage.recommended_action)}</span>
      <p style="margin:4px 0 0;font-size:13px;color:#0550ae;">${esc(triage.recommendation_reason)}</p>
    </div>

    ${relatedIssuesHtml}
    ${relatedPRsHtml}
    ${codeRefsHtml}

    <div style="margin-top:20px;padding-top:16px;border-top:1px solid #d0d7de;text-align:center;">
      <a href="${issue.html_url}" style="display:inline-block;padding:8px 20px;background:#2ea44f;color:#fff;border-radius:6px;font-size:14px;font-weight:600;text-decoration:none;">
        View Issue on GitHub
      </a>
    </div>
  </div>
</div>`.trim();
}

function esc(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
