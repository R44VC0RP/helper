import { Hono } from "hono";
import { getDb } from "../db/client";
import { sql } from "drizzle-orm";

const health = new Hono();

health.get("/", async (c) => {
  let dbOk = false;
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const status = dbOk ? "healthy" : "degraded";
  const code = dbOk ? 200 : 503;

  return c.json({ status, db: dbOk, timestamp: new Date().toISOString() }, code);
});

export default health;
