import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { getDb } from "../db/client";
import { issues, users } from "../db/schema";

const issuesApi = new Hono();

// List issues
issuesApi.get("/", async (c) => {
  const db = getDb();
  const status = c.req.query("status");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 100);
  const offset = parseInt(c.req.query("offset") || "0");

  const rows = await db
    .select()
    .from(issues)
    .orderBy(desc(issues.createdAt))
    .limit(limit)
    .offset(offset);

  const filtered = status ? rows.filter((i) => i.triageStatus === status) : rows;

  return c.json({ issues: filtered, count: filtered.length });
});

// Get issue by GitHub number
issuesApi.get("/:number", async (c) => {
  const number = parseInt(c.req.param("number"));
  const db = getDb();

  const issueRows = await db
    .select()
    .from(issues)
    .where(eq(issues.githubNumber, number))
    .limit(1);

  if (issueRows.length === 0) {
    return c.json({ error: "Issue not found" }, 404);
  }

  const issue = issueRows[0];

  // Fetch the author
  const authorRows = await db
    .select()
    .from(users)
    .where(eq(users.id, issue.authorId))
    .limit(1);

  return c.json({ issue, author: authorRows[0] || null });
});

// Re-triage an issue
issuesApi.post("/:number/retriage", async (c) => {
  const number = parseInt(c.req.param("number"));
  const db = getDb();

  const issueRows = await db
    .select()
    .from(issues)
    .where(eq(issues.githubNumber, number))
    .limit(1);

  if (issueRows.length === 0) {
    return c.json({ error: "Issue not found" }, 404);
  }

  // Mark as pending and the webhook pipeline will need to be re-triggered
  await db
    .update(issues)
    .set({ triageStatus: "pending", updatedAt: new Date() })
    .where(eq(issues.id, issueRows[0].id));

  // TODO: Re-trigger the triage pipeline for this issue
  return c.json({ ok: true, message: "Issue marked for re-triage" });
});

export default issuesApi;
