import { Hono } from "hono";
import { eq, desc, count, sql, and } from "drizzle-orm";
import { getDb } from "../db/client";
import { issues, users } from "../db/schema";

const issuesApi = new Hono();

// List issues
issuesApi.get("/", async (c) => {
  const db = getDb();
  const status = c.req.query("status");
  const search = c.req.query("search");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 100);
  const offset = parseInt(c.req.query("offset") || "0");

  const conditions = [];
  if (status) {
    conditions.push(eq(issues.triageStatus, status));
  }
  if (search) {
    conditions.push(sql`(${issues.title} ILIKE ${"%" + search + "%"} OR ${issues.body} ILIKE ${"%" + search + "%"})`);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    db
      .select()
      .from(issues)
      .where(whereClause)
      .orderBy(desc(issues.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(issues).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return c.json({ issues: rows, count: total });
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
