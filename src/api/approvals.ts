import { Hono } from "hono";
import { eq, desc, count } from "drizzle-orm";
import { getDb } from "../db/client";
import { pendingActions, issues } from "../db/schema";
import { postComment, addLabels } from "../services/github-commenter";

const approvalsApi = new Hono();

// List pending actions with issue context
approvalsApi.get("/", async (c) => {
  const db = getDb();
  const status = c.req.query("status") || "pending";
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 100);

  const [rows, totalRows] = await Promise.all([
    db
      .select({
        id: pendingActions.id,
        issueId: pendingActions.issueId,
        actionType: pendingActions.actionType,
        payload: pendingActions.payload,
        status: pendingActions.status,
        createdAt: pendingActions.createdAt,
        actedAt: pendingActions.actedAt,
        issueTitle: issues.title,
        issueGithubNumber: issues.githubNumber,
        issueState: issues.state,
        triageResult: issues.triageResult,
      })
      .from(pendingActions)
      .leftJoin(issues, eq(pendingActions.issueId, issues.id))
      .orderBy(desc(pendingActions.createdAt))
      .limit(limit),
    status === "all"
      ? db.select({ total: count() }).from(pendingActions)
      : db.select({ total: count() }).from(pendingActions).where(eq(pendingActions.status, status)),
  ]);

  const filtered = status === "all" ? rows : rows.filter((a) => a.status === status);
  const total = totalRows[0]?.total ?? filtered.length;

  return c.json({ actions: filtered, count: total });
});

// Approve an action
approvalsApi.post("/:id/approve", async (c) => {
  const id = parseInt(c.req.param("id"));
  const db = getDb();

  const actionRows = await db
    .select()
    .from(pendingActions)
    .where(eq(pendingActions.id, id))
    .limit(1);

  if (actionRows.length === 0) {
    return c.json({ error: "Action not found" }, 404);
  }

  const action = actionRows[0];

  if (action.status !== "pending") {
    return c.json({ error: `Action already ${action.status}` }, 400);
  }

  // Execute the action
  try {
    const payload = action.payload as Record<string, unknown>;

    switch (action.actionType) {
      case "comment":
        await postComment(
          payload.issue_number as number,
          payload.body as string
        );
        break;
      case "label":
        await addLabels(
          payload.issue_number as number,
          payload.labels as string[]
        );
        break;
      default:
        console.log(`[approvals] Unknown action type: ${action.actionType}`);
    }

    await db
      .update(pendingActions)
      .set({ status: "executed", actedAt: new Date() })
      .where(eq(pendingActions.id, id));

    return c.json({ ok: true, action: action.actionType, executed: true });
  } catch (err) {
    console.error(`[approvals] Failed to execute action ${id}:`, err);
    return c.json({ error: "Failed to execute action" }, 500);
  }
});

// Reject an action
approvalsApi.post("/:id/reject", async (c) => {
  const id = parseInt(c.req.param("id"));
  const db = getDb();

  const actionRows = await db
    .select()
    .from(pendingActions)
    .where(eq(pendingActions.id, id))
    .limit(1);

  if (actionRows.length === 0) {
    return c.json({ error: "Action not found" }, 404);
  }

  if (actionRows[0].status !== "pending") {
    return c.json({ error: `Action already ${actionRows[0].status}` }, 400);
  }

  await db
    .update(pendingActions)
    .set({ status: "rejected", actedAt: new Date() })
    .where(eq(pendingActions.id, id));

  return c.json({ ok: true, rejected: true });
});

export default approvalsApi;
