import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { computeContributorScore } from "../services/contributor-score";
import { getDb } from "../db/client";
import { users } from "../db/schema";

const app = new Hono();

/**
 * GET /api/score/:login
 *
 * Compute and return the contributor score for a GitHub user.
 * If the user exists in the DB, also updates their stored score.
 *
 * Query params:
 *   ?refresh=true  - Force re-computation (default: always computes fresh)
 *   ?repo=owner/repo - Score against a different repo (default: configured repo)
 */
app.get("/:login", async (c) => {
  const login = c.req.param("login");
  const repoParam = c.req.query("repo");

  let options: { owner?: string; repo?: string } | undefined;
  if (repoParam) {
    const [owner, repo] = repoParam.split("/");
    if (!owner || !repo) {
      return c.json({ error: "repo must be in owner/repo format" }, 400);
    }
    options = { owner, repo };
  }

  try {
    const score = await computeContributorScore(login, options);

    // If the user exists in our DB, update their score
    const db = getDb();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.githubLogin, login))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(users)
        .set({
          karmaScore: score.total_score,
          trustLevel: score.trust_level,
          flags: score.flags,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing[0].id));
    }

    return c.json(score);
  } catch (err) {
    console.error(`[score] Failed to compute score for ${login}:`, err);
    return c.json(
      { error: `Failed to compute score: ${err instanceof Error ? err.message : "unknown"}` },
      500,
    );
  }
});

/**
 * POST /api/score/:login/refresh
 *
 * Same as GET but explicitly signals "recompute and store".
 * Useful for webhooks or cron jobs.
 */
app.post("/:login/refresh", async (c) => {
  const login = c.req.param("login");

  try {
    const score = await computeContributorScore(login);

    const db = getDb();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.githubLogin, login))
      .limit(1);

    if (existing.length > 0) {
      await db
        .update(users)
        .set({
          karmaScore: score.total_score,
          trustLevel: score.trust_level,
          flags: score.flags,
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing[0].id));
    }

    return c.json({ ok: true, score });
  } catch (err) {
    console.error(`[score] Failed to refresh score for ${login}:`, err);
    return c.json(
      { error: `Failed to refresh score: ${err instanceof Error ? err.message : "unknown"}` },
      500,
    );
  }
});

/**
 * POST /api/score/batch
 *
 * Recompute scores for multiple users at once.
 * Body: { logins: ["user1", "user2", ...] }
 */
app.post("/batch", async (c) => {
  const body = await c.req.json<{ logins: string[] }>();

  if (!body.logins || !Array.isArray(body.logins)) {
    return c.json({ error: "body must contain a logins array" }, 400);
  }

  const results: Record<string, { score: number; grade: string; trust_level: string } | { error: string }> = {};

  for (const login of body.logins) {
    try {
      const score = await computeContributorScore(login);

      // Update DB if user exists
      const db = getDb();
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.githubLogin, login))
        .limit(1);

      if (existing.length > 0) {
        await db
          .update(users)
          .set({
            karmaScore: score.total_score,
            trustLevel: score.trust_level,
            flags: score.flags,
            updatedAt: new Date(),
          })
          .where(eq(users.id, existing[0].id));
      }

      results[login] = {
        score: score.total_score,
        grade: score.grade,
        trust_level: score.trust_level,
      };
    } catch (err) {
      results[login] = {
        error: err instanceof Error ? err.message : "unknown",
      };
    }
  }

  return c.json({ results });
});

export default app;
