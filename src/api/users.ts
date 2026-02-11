import { Hono } from "hono";
import { eq, desc, count, and, sql } from "drizzle-orm";
import { getDb } from "../db/client";
import { users, userNotes, karmaEvents } from "../db/schema";
import { adjustKarma } from "../services/karma";

const usersApi = new Hono();

// List all users
usersApi.get("/", async (c) => {
  const db = getDb();
  const trustLevel = c.req.query("trust_level");
  const search = c.req.query("search");
  const limit = Math.min(parseInt(c.req.query("limit") || "50"), 100);
  const offset = parseInt(c.req.query("offset") || "0");

  const conditions = [];
  if (trustLevel) {
    conditions.push(eq(users.trustLevel, trustLevel));
  }
  if (search) {
    conditions.push(sql`${users.githubLogin} ILIKE ${"%" + search + "%"}`);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const [rows, totalRows] = await Promise.all([
    db.select().from(users).where(whereClause).orderBy(desc(users.updatedAt)).limit(limit).offset(offset),
    db.select({ total: count() }).from(users).where(whereClause),
  ]);

  const total = totalRows[0]?.total ?? 0;

  return c.json({ users: rows, count: total });
});

// Get user by GitHub login
usersApi.get("/:login", async (c) => {
  const login = c.req.param("login");
  const db = getDb();

  const userRows = await db
    .select()
    .from(users)
    .where(eq(users.githubLogin, login))
    .limit(1);

  if (userRows.length === 0) {
    return c.json({ error: "User not found" }, 404);
  }

  const user = userRows[0];

  // Fetch notes
  const notes = await db
    .select()
    .from(userNotes)
    .where(eq(userNotes.userId, user.id))
    .orderBy(desc(userNotes.createdAt));

  // Fetch karma history
  const karma = await db
    .select()
    .from(karmaEvents)
    .where(eq(karmaEvents.userId, user.id))
    .orderBy(desc(karmaEvents.createdAt))
    .limit(50);

  return c.json({ user, notes, karma_history: karma });
});

// Manual karma adjustment
usersApi.patch("/:login/karma", async (c) => {
  const login = c.req.param("login");
  const body = await c.req.json<{ delta: number; reason: string }>();

  if (!body.delta || !body.reason) {
    return c.json({ error: "delta and reason are required" }, 400);
  }

  const db = getDb();
  const userRows = await db
    .select()
    .from(users)
    .where(eq(users.githubLogin, login))
    .limit(1);

  if (userRows.length === 0) {
    return c.json({ error: "User not found" }, 404);
  }

  await adjustKarma(userRows[0].id, body.delta, body.reason);

  return c.json({ ok: true, login, delta: body.delta });
});

export default usersApi;
