import { neon } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { discordSessions } from "../../../src/db/schema";
import { getEnv } from "../config";

let _db: ReturnType<typeof createDb> | null = null;

function createDb() {
  const sql = neon(getEnv().DATABASE_URL);
  return drizzle(sql, { schema: { discordSessions } });
}

export function getDb() {
  if (!_db) {
    _db = createDb();
  }
  return _db;
}

// Re-export the schema for convenience
export { discordSessions } from "../../../src/db/schema";
