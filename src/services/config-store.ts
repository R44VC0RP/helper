import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { config } from "../db/schema";

/**
 * Get a config value by key, with a default fallback.
 */
export async function getConfigValue<T>(key: string, defaultValue: T): Promise<T> {
  const db = getDb();
  const rows = await db.select().from(config).where(eq(config.key, key)).limit(1);

  if (rows.length === 0) return defaultValue;
  return rows[0].value as T;
}

/**
 * Set a config value.
 */
export async function setConfigValue(key: string, value: unknown): Promise<void> {
  const db = getDb();
  const existing = await db.select().from(config).where(eq(config.key, key)).limit(1);

  if (existing.length > 0) {
    await db
      .update(config)
      .set({ value: value as Record<string, unknown>, updatedAt: new Date() })
      .where(eq(config.key, key));
  } else {
    await db.insert(config).values({
      key,
      value: value as Record<string, unknown>,
      updatedAt: new Date(),
    });
  }
}

/**
 * Get all config values as a key-value map.
 */
export async function getAllConfig(): Promise<Record<string, unknown>> {
  const db = getDb();
  const rows = await db.select().from(config);
  const result: Record<string, unknown> = {};
  for (const row of rows) {
    result[row.key] = row.value;
  }
  return result;
}

/**
 * Seed default config values (idempotent).
 */
export async function seedDefaultConfig(): Promise<void> {
  const defaults: Record<string, unknown> = {
    auto_approve_comments: false,
    auto_approve_labels: false,
    triage_model: "opencode/claude-sonnet-4-5",
    profile_model: "opencode/claude-haiku-4-5",
    karma_enabled: true,
    email_notifications_enabled: true,
    email_escalation_threshold: "high",
    stale_user_days: 7,
    sandbox_timeout_seconds: 300,
    repo_to_clone: "https://github.com/anomalyco/opencode.git",
    max_concurrent_sandboxes: 3,
    post_release_window_hours: 4,
    post_release_escalation_threshold: "medium",
  };

  for (const [key, value] of Object.entries(defaults)) {
    const db = getDb();
    const existing = await db.select().from(config).where(eq(config.key, key)).limit(1);
    if (existing.length === 0) {
      await db.insert(config).values({
        key,
        value: value as Record<string, unknown>,
        updatedAt: new Date(),
      });
    }
  }
}
