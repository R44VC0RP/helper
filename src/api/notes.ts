import { Hono } from "hono";
import { eq, desc } from "drizzle-orm";
import { getDb } from "../db/client";
import { users, userNotes } from "../db/schema";

const notesApi = new Hono();

// Get notes for a user
notesApi.get("/:login", async (c) => {
  const login = c.req.param("login");
  const db = getDb();

  const userRows = await db
    .select()
    .from(users)
    .where(eq(users.githubLogin, login))
    .limit(1);

  if (userRows.length === 0) {
    return c.json({ notes: [] });
  }

  const notes = await db
    .select()
    .from(userNotes)
    .where(eq(userNotes.userId, userRows[0].id))
    .orderBy(desc(userNotes.createdAt))
    .limit(20);

  return c.json({ notes });
});

// Add a note to a user (via /api/notes/:login)
notesApi.post("/:login", async (c) => {
  const login = c.req.param("login");
  const body = await c.req.json<{
    author: string;
    content: string;
    note_type?: string;
  }>();

  if (!body.author || !body.content) {
    return c.json({ error: "author and content are required" }, 400);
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

  const [note] = await db
    .insert(userNotes)
    .values({
      userId: userRows[0].id,
      author: body.author,
      content: body.content,
      noteType: body.note_type || "observation",
    })
    .returning();

  return c.json({ ok: true, note }, 201);
});

export default notesApi;
