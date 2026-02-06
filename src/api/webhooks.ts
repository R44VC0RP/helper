import { Hono } from "hono";
import { verifyWebhookSignature } from "../github/webhook-verify";
import { processWebhook } from "../pipeline/index";
import type { IssueWebhookPayload, WebhookEvent } from "../types/webhook";

const webhooks = new Hono();

webhooks.post("/github", async (c) => {
  const signature = c.req.header("x-hub-signature-256");
  const eventType = c.req.header("x-github-event");
  const deliveryId = c.req.header("x-github-delivery");

  // Read raw body for verification
  const body = await c.req.text();

  // Verify signature
  const valid = await verifyWebhookSignature(body, signature);
  if (!valid) {
    return c.json({ error: "Invalid signature" }, 401);
  }

  // Only handle issues and issue_comment events
  if (eventType !== "issues" && eventType !== "issue_comment") {
    return c.json({ ok: true, skipped: true, reason: `Unhandled event: ${eventType}` }, 200);
  }

  const payload: IssueWebhookPayload = JSON.parse(body);

  // Only handle new issues and new comments
  if (eventType === "issues" && payload.action !== "opened") {
    return c.json({ ok: true, skipped: true, reason: `Unhandled action: ${payload.action}` }, 200);
  }
  if (eventType === "issue_comment" && payload.action !== "created") {
    return c.json({ ok: true, skipped: true, reason: `Unhandled action: ${payload.action}` }, 200);
  }

  // Skip PR comments (issue_comment fires for both issues and PRs)
  if ("pull_request" in payload.issue) {
    return c.json({ ok: true, skipped: true, reason: "PR comment" }, 200);
  }

  // Build webhook event
  const event: WebhookEvent = {
    type: eventType === "issues" ? "issue" : "comment",
    action: payload.action,
    issue: payload.issue,
    sender: payload.sender,
    comment: payload.comment,
    repo: payload.repository.full_name,
  };

  // Respond 202 immediately, process async
  console.log(`[webhook] ${deliveryId} ${eventType}.${payload.action} #${payload.issue.number}`);

  // Fire and forget - don't block the webhook response
  processWebhook(event).catch((err) => {
    console.error(`[webhook] Pipeline error for #${payload.issue.number}:`, err);
  });

  return c.json({ ok: true, delivery: deliveryId }, 202);
});

export default webhooks;
