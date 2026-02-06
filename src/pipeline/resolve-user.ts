import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { users } from "../db/schema";
import { getConfigValue } from "../services/config-store";
import { indexUserBackground } from "../services/user-indexer";
import type { WebhookUser } from "../types/webhook";

type UserRow = typeof users.$inferSelect;

/**
 * Resolves a GitHub user from the database.
 * Always returns a user record - creates one if needed.
 * Background profile indexing is queued but doesn't block.
 */
export async function resolveUser(
  sender: WebhookUser,
  authorAssociation: string
): Promise<UserRow> {
  const db = getDb();

  // Check if user exists
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.githubId, sender.id))
    .limit(1);

  if (existing.length > 0) {
    const user = existing[0];
    const staleDays = await getConfigValue("stale_user_days", 7);
    const staleMs = staleDays * 24 * 60 * 60 * 1000;
    const isStale =
      !user.lastIndexedAt ||
      Date.now() - user.lastIndexedAt.getTime() > staleMs;

    if (isStale) {
      // Queue background re-index, don't block
      indexUserBackground(user.githubLogin).catch((err) => {
        console.error(`[resolve-user] Background re-index failed for ${user.githubLogin}:`, err);
      });
    }

    // Update author_association if it changed
    if (user.authorAssociation !== authorAssociation) {
      await db
        .update(users)
        .set({ authorAssociation, updatedAt: new Date() })
        .where(eq(users.id, user.id));
    }

    return user;
  }

  // Create new user with minimal data from webhook
  const [newUser] = await db
    .insert(users)
    .values({
      githubId: sender.id,
      githubLogin: sender.login,
      githubType: sender.type,
      authorAssociation,
      karmaScore: 0,
      trustLevel: "new",
      flags: [],
    })
    .returning();

  // Queue background profile indexing
  indexUserBackground(newUser.githubLogin).catch((err) => {
    console.error(`[resolve-user] Background index failed for ${newUser.githubLogin}:`, err);
  });

  return newUser;
}
