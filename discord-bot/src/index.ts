import { getEnv } from "./config";
import { createDiscordClient } from "./discord/client";
import { createMessageHandler } from "./discord/handlers/message-create";
import { SandboxManager } from "./sandbox/manager";

const PREFIX = "[discord-bot]";

async function main() {
  const env = getEnv();
  console.log(`${PREFIX} Starting...`);

  const client = createDiscordClient();
  const sandboxManager = new SandboxManager();

  // Register message handler
  const messageHandler = createMessageHandler(client, sandboxManager);
  client.on("messageCreate", messageHandler);

  // Ready event
  client.on("ready", () => {
    console.log(`${PREFIX} Logged in as ${client.user?.tag}`);
    console.log(`${PREFIX} Allowed channels: ${env.ALLOWED_CHANNEL_IDS.join(", ")}`);
    sandboxManager.startCleanupLoop();
  });

  // Login
  await client.login(env.DISCORD_TOKEN);

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`${PREFIX} Received ${signal}, shutting down...`);
    sandboxManager.stopCleanupLoop();
    await sandboxManager.destroyAll();
    client.destroy();
    console.log(`${PREFIX} Shutdown complete`);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error(`${PREFIX} Fatal error:`, err);
  process.exit(1);
});
