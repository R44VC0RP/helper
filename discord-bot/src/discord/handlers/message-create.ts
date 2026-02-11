import type { Client, Message, TextChannel, ThreadChannel, GuildMember } from "discord.js";
import { ChannelType } from "discord.js";
import { getEnv } from "../../config";
import { cleanResponse, splitForDiscord } from "../format";
import { generateThreadName } from "../thread-name";
import type { SandboxManager } from "../../sandbox/manager";

const PREFIX = "[message-handler]";

/**
 * Checks if a channel (or its parent for threads) is allowed.
 * Allowed means: in the ALLOWED_CHANNEL_IDS list, OR in the DISCORD_CATEGORY_ID category.
 */
function isChannelAllowed(channelId: string, categoryId: string | null, env: ReturnType<typeof getEnv>): boolean {
  if (env.ALLOWED_CHANNEL_IDS.length > 0 && env.ALLOWED_CHANNEL_IDS.includes(channelId)) {
    return true;
  }
  if (env.DISCORD_CATEGORY_ID && categoryId === env.DISCORD_CATEGORY_ID) {
    return true;
  }
  return false;
}

/**
 * Checks if a user has the required role (if configured).
 */
function hasRequiredRole(member: GuildMember | null, env: ReturnType<typeof getEnv>): boolean {
  if (!env.DISCORD_REQUIRED_ROLE_ID) return true; // no role requirement
  if (!member) return false;
  return member.roles.cache.has(env.DISCORD_REQUIRED_ROLE_ID);
}

/**
 * Creates a messageCreate event handler bound to the given SandboxManager.
 */
export function createMessageHandler(client: Client, sandboxManager: SandboxManager) {
  const env = getEnv();

  return async (message: Message): Promise<void> => {
    if (message.author.bot) return;

    // Check if the bot is mentioned (ignore @everyone and @here)
    if (message.mentions.everyone) return;

    const botUserId = client.user?.id ?? "";
    const roleId = env.DISCORD_ROLE_ID;

    const mentionedByUser = client.user ? message.mentions.has(client.user, { ignoreEveryone: true, ignoreRoles: false }) : false;
    const mentionedByRole = roleId ? message.mentions.roles.has(roleId) : false;
    const mentionedInContent = message.content.includes(`<@${botUserId}>`) || message.content.includes(`<@!${botUserId}>`);
    const roleMentionInContent = roleId ? message.content.includes(`<@&${roleId}>`) : false;

    const isMentioned = mentionedByUser || mentionedByRole || mentionedInContent || roleMentionInContent;

    // In threads the bot owns, respond to ALL messages (no mention needed)
    const isInThread = message.channel.type === ChannelType.PublicThread || message.channel.type === ChannelType.PrivateThread;
    let isOwnedThread = false;
    if (isInThread && !isMentioned) {
      const existing = await sandboxManager.getSession(message.channelId);
      isOwnedThread = existing !== null;
    }

    if (!isMentioned && !isOwnedThread) return;

    // Check required role
    const member = message.member;
    if (!hasRequiredRole(member, env)) {
      console.log(`${PREFIX} User ${message.author.tag} lacks required role, ignoring`);
      return;
    }

    console.log(`${PREFIX} Bot triggered by ${message.author.tag} in ${message.channelId} (mention=${isMentioned}, ownedThread=${isOwnedThread})`);

    // Strip mentions from content
    const content = message.content.replace(/<@[!&]?\d+>/g, "").trim();
    if (!content) {
      await message.reply("Tag me with a question!").catch(() => {});
      return;
    }

    let thread: ThreadChannel;
    let parentChannelId: string;
    let parentCategoryId: string | null = null;

    try {
      if (isInThread) {
        thread = message.channel as ThreadChannel;
        parentChannelId = thread.parentId ?? "";
        // Get the category from the parent channel
        const parentChannel = thread.parent;
        parentCategoryId = parentChannel?.parentId ?? null;
      } else {
        parentChannelId = message.channelId;
        parentCategoryId = (message.channel as TextChannel).parentId ?? null;

        if (!isChannelAllowed(parentChannelId, parentCategoryId, env)) {
          return;
        }

        const threadName = await generateThreadName(content);
        thread = await (message.channel as TextChannel).threads.create({
          name: threadName,
          startMessage: message,
          autoArchiveDuration: 60,
        });
      }

      // Check allowed for threads too
      if (!isOwnedThread && !isChannelAllowed(parentChannelId, parentCategoryId, env)) {
        return;
      }

      const threadId = thread.id;
      const channelId = parentChannelId;
      const guildId = message.guildId ?? "";

      // Typing indicator
      let typingActive = true;
      const sendTyping = () => {
        if (typingActive) thread.sendTyping().catch(() => {});
      };
      sendTyping();
      const typingInterval = setInterval(sendTyping, 8000);

      try {
        let session = await sandboxManager.getSession(threadId);

        if (!session || session.status !== "active") {
          session = await sandboxManager.createSession(threadId, channelId, guildId);
        }

        let response: string;
        try {
          console.log(`${PREFIX} Sending message to session ${session.sessionId} in thread ${threadId}`);
          response = await sandboxManager.sendMessage(session, content);
        } catch (err: any) {
          if (err?.recoverable && err?.message === "SANDBOX_DEAD") {
            // Sandbox died — spin up a new one and retry
            console.log(`${PREFIX} Recovering: creating new sandbox for thread ${threadId}`);
            await thread.send("*Session expired, spinning up a fresh one...*").catch(() => {});
            session = await sandboxManager.createSession(threadId, channelId, guildId);
            response = await sandboxManager.sendMessage(session, content);
          } else {
            throw err;
          }
        }

        const cleaned = cleanResponse(response);
        const chunks = splitForDiscord(cleaned);

        for (const chunk of chunks) {
          await thread.send(chunk);
        }
      } catch (err) {
        console.error(`${PREFIX} Error handling message in thread ${threadId}:`, err);
        const errorMsg = err instanceof Error ? err.message : "Unknown error";
        await thread.send(`Something went wrong: ${errorMsg}`).catch(() => {});
      } finally {
        typingActive = false;
        clearInterval(typingInterval);
      }
    } catch (err) {
      console.error(`${PREFIX} Error processing message:`, err);
      await message.reply("Something went wrong setting up the thread.").catch(() => {});
    }
  };
}
