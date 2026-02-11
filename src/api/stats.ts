import { Hono } from "hono";
import { eq, count, sql, desc } from "drizzle-orm";
import { getDb } from "../db/client";
import { issues, users, pendingActions } from "../db/schema";

const statsApi = new Hono();

statsApi.get("/", async (c) => {
  const db = getDb();

  const [
    totalIssues,
    totalUsers,
    totalPending,
    issuesByTypeResult,
    issuesBySeverityResult,
    topComponentsResult,
    regressionResult,
    avgConfidenceResult,
    usersByTrustResult,
    approvalStatsResult,
    recentIssues,
    issuesPerDayResult,
  ] = await Promise.all([
    db.select({ total: count() }).from(issues),
    db.select({ total: count() }).from(users),
    db.select({ total: count() }).from(pendingActions).where(eq(pendingActions.status, "pending")),
    db.execute(sql`SELECT triage_result->>'type' as type, COUNT(*)::int as count FROM issues WHERE triage_result IS NOT NULL AND triage_result->>'type' IS NOT NULL GROUP BY 1 ORDER BY count DESC`),
    db.execute(sql`SELECT triage_result->>'severity' as severity, COUNT(*)::int as count FROM issues WHERE triage_result IS NOT NULL AND triage_result->>'severity' IS NOT NULL GROUP BY 1 ORDER BY count DESC`),
    db.execute(sql`SELECT triage_result->>'component' as component, COUNT(*)::int as count FROM issues WHERE triage_result IS NOT NULL AND triage_result->>'component' IS NOT NULL GROUP BY 1 ORDER BY count DESC LIMIT 10`),
    db.execute(sql`SELECT COUNT(*)::int as count FROM issues WHERE triage_result->>'possibly_recent_regression' = 'true'`),
    db.execute(sql`SELECT ROUND(AVG((triage_result->>'confidence')::float) * 100)::int as avg FROM issues WHERE triage_result IS NOT NULL AND triage_result->>'confidence' IS NOT NULL`),
    db.execute(sql`SELECT trust_level, COUNT(*)::int as count FROM users GROUP BY trust_level`),
    db.execute(sql`SELECT status, COUNT(*)::int as count FROM pending_actions GROUP BY status`),
    db.select().from(issues).orderBy(desc(issues.createdAt)).limit(20),
    db.execute(sql`SELECT DATE(created_at) as date, COUNT(*)::int as count FROM issues WHERE created_at >= NOW() - INTERVAL '30 days' GROUP BY DATE(created_at) ORDER BY date`),
  ]);

  // Transform raw rows into record maps
  const issuesByType: Record<string, number> = {};
  for (const row of issuesByTypeResult.rows as any[]) {
    issuesByType[row.type] = row.count;
  }

  const issuesBySeverity: Record<string, number> = {};
  for (const row of issuesBySeverityResult.rows as any[]) {
    issuesBySeverity[row.severity] = row.count;
  }

  const topComponents = (topComponentsResult.rows as any[]).map((row) => ({
    component: row.component as string,
    count: row.count as number,
  }));

  const regressionCount = (regressionResult.rows as any[])[0]?.count ?? 0;
  const avgConfidence = (avgConfidenceResult.rows as any[])[0]?.avg ?? 0;

  const usersByTrustLevel: Record<string, number> = {};
  for (const row of usersByTrustResult.rows as any[]) {
    usersByTrustLevel[row.trust_level] = row.count;
  }

  const approvalRate: Record<string, number> = {};
  for (const row of approvalStatsResult.rows as any[]) {
    approvalRate[row.status] = row.count;
  }

  const issuesPerDay = (issuesPerDayResult.rows as any[]).map((row) => ({
    date: row.date as string,
    count: row.count as number,
  }));

  return c.json({
    totals: {
      issues: totalIssues[0]?.total ?? 0,
      users: totalUsers[0]?.total ?? 0,
      pendingApprovals: totalPending[0]?.total ?? 0,
    },
    issuesByType,
    issuesBySeverity,
    topComponents,
    regressionCount,
    avgConfidence,
    usersByTrustLevel,
    approvalRate,
    recentIssues,
    issuesPerDay,
  });
});

export default statsApi;
