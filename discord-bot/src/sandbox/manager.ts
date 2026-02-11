import { Daytona } from "@daytonaio/sdk";
import { eq, and, lt, sql } from "drizzle-orm";
import { getDb, discordSessions } from "../db/client";
import { getEnv } from "../config";
import { getDiscordBotImage } from "./image";
import { waitForHealthy, createSession, sendPrompt } from "./opencode-client";
import type { SessionInfo } from "../types";
import * as fs from "fs";
import * as path from "path";

const PREFIX = "[sandbox]";

/** In-memory timeout handles keyed by threadId */
const timeouts = new Map<string, ReturnType<typeof setTimeout>>();

/** Simple timer for logging step durations */
function timer() {
  const start = Date.now();
  return {
    elapsed: () => `${((Date.now() - start) / 1000).toFixed(1)}s`,
    elapsedMs: () => Date.now() - start,
  };
}

/**
 * Helper to execute a command inside a sandbox.
 * Logs the command label, duration, and throws on non-zero exit.
 */
async function exec(
  sandbox: { process: { executeCommand: (cmd: string) => Promise<{ exitCode: number; result: string }> } },
  label: string,
  command: string,
): Promise<string> {
  const t = timer();
  const result = await sandbox.process.executeCommand(command);
  if (result.exitCode !== 0) {
    console.error(`${PREFIX} ✗ ${label} FAILED (exit ${result.exitCode}, ${t.elapsed()})`);
    console.error(`${PREFIX}   stdout: ${result.result.slice(0, 500)}`);
    throw new Error(`${label} failed (exit ${result.exitCode}): ${result.result.slice(0, 200)}`);
  }
  console.log(`${PREFIX} ✓ ${label} (${t.elapsed()})`);
  return result.result.trim();
}

export class SandboxManager {
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;

  /**
   * Creates a new Daytona sandbox, boots OpenCode inside it,
   * and returns session info tied to the Discord thread.
   */
  async createSession(threadId: string, channelId: string, guildId: string): Promise<SessionInfo> {
    const env = getEnv();
    const totalTimer = timer();

    console.log(`${PREFIX} ┌─── Creating session for thread ${threadId}`);
    console.log(`${PREFIX} │ Model: ${env.OPENCODE_MODEL}`);
    console.log(`${PREFIX} │ Timeout: ${env.SANDBOX_CREATION_TIMEOUT}s`);

    // Step 1: Create sandbox
    const t1 = timer();
    const daytona = new Daytona({ apiKey: env.DAYTONA_API_KEY });
    const image = getDiscordBotImage();
    const sandbox = await daytona.create({ image }, { timeout: env.SANDBOX_CREATION_TIMEOUT });
    const sandboxId = sandbox.id;
    console.log(`${PREFIX} │ ✓ Sandbox created: ${sandboxId} (${t1.elapsed()})`);

    try {
      // Step 2: Discover $HOME
      const home = await exec(sandbox, "discover $HOME", "echo $HOME");
      console.log(`${PREFIX} │   Home: ${home}`);

      // Step 3: Clone repo
      await exec(
        sandbox,
        "clone anomalyco/opencode",
        `git clone --depth=1 https://github.com/anomalyco/opencode.git ${home}/opencode`,
      );

      // Step 4: gh CLI — NO auth token passed (read-only, public repo)
      // The agent can search issues/PRs on public repos without auth.
      // We intentionally don't pass GITHUB_TOKEN to prevent write actions.
      console.log(`${PREFIX} │ ⓘ gh CLI: unauthenticated (read-only, no write access)`);

      // Step 5: Write Zen auth (same format as triage sandbox)
      const authJson = JSON.stringify({
        opencode: { type: "api", key: env.OPENCODE_ZEN_API_KEY },
      });
      await exec(
        sandbox,
        "write zen auth",
        `mkdir -p ${home}/.local/share/opencode && cat > ${home}/.local/share/opencode/auth.json << 'AUTHEOF'\n${authJson}\nAUTHEOF`,
      );

      // Step 6: Read agent prompt and embed in opencode.json
      const agentPromptPath = path.join(import.meta.dir, "..", "agent-prompt.md");
      const agentPrompt = fs.readFileSync(agentPromptPath, "utf-8");

      const opencodeConfig = JSON.stringify({
        model: env.OPENCODE_MODEL,
        share: "disabled",
        permission: "allow",
        agent: {
          build: {
            mode: "primary",
            prompt: agentPrompt,
          },
        },
      });
      const configB64 = Buffer.from(opencodeConfig).toString("base64");
      await exec(
        sandbox,
        "write opencode.json",
        `echo "${configB64}" | base64 -d > ${home}/opencode/opencode.json`,
      );

      // Step 8: Start opencode serve
      console.log(`${PREFIX} │ Starting opencode serve...`);
      await exec(
        sandbox,
        "start opencode serve",
        `cd ${home}/opencode && setsid opencode serve --port 4096 --hostname 0.0.0.0 > /tmp/opencode.log 2>&1 &`,
      );

      // Give it a moment to start
      console.log(`${PREFIX} │ Waiting 5s for process to initialize...`);
      await new Promise((r) => setTimeout(r, 5000));

      // Step 9: Verify process is running
      const psCheck = await exec(sandbox, "check process", "ps aux | grep 'opencode' | grep -v grep | head -3 || echo 'NO OPENCODE PROCESS FOUND'");
      console.log(`${PREFIX} │   Process: ${psCheck.split("\n")[0].slice(0, 120)}`);

      // Check startup log
      const startupLog = await exec(sandbox, "read startup log", "cat /tmp/opencode.log 2>/dev/null | tail -30 || echo '(empty log)'");
      const logLines = startupLog.split("\n");
      console.log(`${PREFIX} │   Log (${logLines.length} lines):`);
      for (const line of logLines.slice(-10)) {
        if (line.trim()) console.log(`${PREFIX} │     ${line.trim().slice(0, 120)}`);
      }

      // Check if port 4096 is listening
      const portCheck = await exec(sandbox, "check port", "ss -tlnp | grep 4096 || echo 'PORT 4096 NOT LISTENING'");
      console.log(`${PREFIX} │   Port 4096: ${portCheck.slice(0, 120)}`);

      // Step 10: Get preview URL
      const preview = await sandbox.getPreviewLink(4096);
      const previewUrl = `${preview.url}${preview.token ? `?tkn=${preview.token}` : ""}`;
      console.log(`${PREFIX} │ Preview URL: ${previewUrl.slice(0, 80)}...`);

      // Step 11: Wait for healthy
      console.log(`${PREFIX} │ Waiting for health check (max 120s)...`);
      const healthTimer = timer();
      const healthy = await waitForHealthy(previewUrl, 120_000);
      if (!healthy) {
        // Dump the full log on failure for debugging
        const fullLog = await exec(sandbox, "dump full log", "cat /tmp/opencode.log 2>/dev/null || echo '(no log)'");
        console.error(`${PREFIX} │ ✗ HEALTH CHECK FAILED after ${healthTimer.elapsed()}`);
        console.error(`${PREFIX} │ Full opencode.log:`);
        for (const line of fullLog.split("\n").slice(-30)) {
          console.error(`${PREFIX} │   ${line}`);
        }
        throw new Error("OpenCode server did not become healthy in time");
      }
      console.log(`${PREFIX} │ ✓ Health check passed (${healthTimer.elapsed()})`);

      // Step 12: Create OpenCode session
      const sessionId = await createSession(previewUrl, `Discord thread ${threadId}`);
      console.log(`${PREFIX} │ ✓ OpenCode session created: ${sessionId}`);

      // Step 13: Store in DB
      const db = getDb();
      await db.insert(discordSessions).values({
        threadId,
        channelId,
        guildId,
        sandboxId,
        sessionId,
        previewUrl,
        status: "active",
      });
      console.log(`${PREFIX} │ ✓ Stored in DB`);

      // Start inactivity timer
      this.resetTimeout(threadId);

      const session: SessionInfo = {
        threadId,
        channelId,
        guildId,
        sandboxId,
        sessionId,
        previewUrl,
        status: "active",
      };

      console.log(`${PREFIX} └─── Session READY (total: ${totalTimer.elapsed()})`);
      return session;
    } catch (err) {
      console.error(`${PREFIX} │ ✗ SETUP FAILED after ${totalTimer.elapsed()}`);
      console.error(`${PREFIX} │ Error: ${err instanceof Error ? err.message : String(err)}`);
      console.log(`${PREFIX} │ Cleaning up sandbox ${sandboxId}...`);
      await daytona.delete(sandbox).catch((e) =>
        console.error(`${PREFIX} │ Cleanup delete failed: ${e instanceof Error ? e.message : e}`),
      );
      console.log(`${PREFIX} └─── Session FAILED`);
      throw err;
    }
  }

  /**
   * Looks up an active session for a given thread from the DB.
   */
  async getSession(threadId: string): Promise<SessionInfo | null> {
    const db = getDb();
    const rows = await db
      .select()
      .from(discordSessions)
      .where(and(eq(discordSessions.threadId, threadId), eq(discordSessions.status, "active")))
      .limit(1);

    if (rows.length === 0) return null;

    const row = rows[0];
    console.log(`${PREFIX} Found active session for thread ${threadId} (sandbox: ${row.sandboxId})`);
    return {
      threadId: row.threadId,
      channelId: row.channelId,
      guildId: row.guildId,
      sandboxId: row.sandboxId,
      sessionId: row.sessionId,
      previewUrl: row.previewUrl,
      status: row.status as SessionInfo["status"],
    };
  }

  /**
   * Sends a message to an active session and returns the response text.
   * If the sandbox is dead, destroys the session and throws a recoverable error.
   */
  async sendMessage(session: SessionInfo, text: string): Promise<string> {
    const t = timer();
    console.log(`${PREFIX} Sending message to session ${session.sessionId} (${text.slice(0, 60)}...)`);

    const db = getDb();
    await db
      .update(discordSessions)
      .set({ lastActivity: new Date() })
      .where(eq(discordSessions.threadId, session.threadId));

    this.resetTimeout(session.threadId);

    try {
      const response = await sendPrompt(session.previewUrl, session.sessionId, text);
      console.log(`${PREFIX} Response received (${response.length} chars, ${t.elapsed()})`);
      return response;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Detect dead sandbox errors from Daytona
      if (msg.includes("no IP address found") || msg.includes("Is the Sandbox started") || msg.includes("sandbox not found")) {
        console.warn(`${PREFIX} Sandbox is dead for thread ${session.threadId}, marking for recovery`);
        await this.destroySession(session.threadId);
        const recoveryErr = new Error("SANDBOX_DEAD");
        (recoveryErr as any).recoverable = true;
        (recoveryErr as any).originalText = text;
        throw recoveryErr;
      }
      throw err;
    }
  }

  /**
   * Destroys a session: deletes the Daytona sandbox and marks DB as destroyed.
   */
  async destroySession(threadId: string): Promise<void> {
    const db = getDb();
    const rows = await db
      .select()
      .from(discordSessions)
      .where(eq(discordSessions.threadId, threadId))
      .limit(1);

    if (rows.length === 0) return;

    const row = rows[0];
    console.log(`${PREFIX} Destroying session: thread=${threadId} sandbox=${row.sandboxId}`);

    await db
      .update(discordSessions)
      .set({ status: "destroying" })
      .where(eq(discordSessions.threadId, threadId));

    try {
      const daytona = new Daytona({ apiKey: getEnv().DAYTONA_API_KEY });
      await daytona.delete({ id: row.sandboxId } as any);
      console.log(`${PREFIX} ✓ Sandbox ${row.sandboxId} deleted`);
    } catch (err) {
      console.error(`${PREFIX} ✗ Failed to delete sandbox ${row.sandboxId}:`, err instanceof Error ? err.message : err);
    }

    await db
      .update(discordSessions)
      .set({ status: "destroyed" })
      .where(eq(discordSessions.threadId, threadId));

    this.clearTimeout(threadId);
    console.log(`${PREFIX} Session destroyed for thread ${threadId}`);
  }

  /**
   * Resets the inactivity timeout for a thread.
   */
  resetTimeout(threadId: string): void {
    this.clearTimeout(threadId);

    const timeoutMs = getEnv().SANDBOX_TIMEOUT_MINUTES * 60 * 1000;
    const handle = setTimeout(async () => {
      console.log(`${PREFIX} ⏰ Inactivity timeout for thread ${threadId} (${getEnv().SANDBOX_TIMEOUT_MINUTES}min)`);
      timeouts.delete(threadId);
      await this.destroySession(threadId).catch((err) =>
        console.error(`${PREFIX} Timeout destroy failed for ${threadId}:`, err),
      );
    }, timeoutMs);

    timeouts.set(threadId, handle);
  }

  private clearTimeout(threadId: string): void {
    const existing = timeouts.get(threadId);
    if (existing) {
      clearTimeout(existing);
      timeouts.delete(threadId);
    }
  }

  /**
   * Starts a background loop that cleans up stale sessions every 5 minutes.
   */
  startCleanupLoop(): void {
    const intervalMs = 5 * 60 * 1000;
    this.cleanupInterval = setInterval(async () => {
      try {
        const env = getEnv();
        const cutoffMinutes = env.SANDBOX_TIMEOUT_MINUTES + 5;
        const db = getDb();

        const stale = await db
          .select()
          .from(discordSessions)
          .where(
            and(
              eq(discordSessions.status, "active"),
              lt(discordSessions.lastActivity, sql`NOW() - INTERVAL '${sql.raw(String(cutoffMinutes))} minutes'`),
            ),
          );

        if (stale.length > 0) {
          console.log(`${PREFIX} 🧹 Cleanup: found ${stale.length} stale session(s)`);
          for (const row of stale) {
            await this.destroySession(row.threadId).catch((err) =>
              console.error(`${PREFIX} Cleanup destroy failed for ${row.threadId}:`, err),
            );
          }
        }
      } catch (err) {
        console.error(`${PREFIX} Cleanup loop error:`, err);
      }
    }, intervalMs);

    console.log(`${PREFIX} Cleanup loop started (every 5min, timeout: ${getEnv().SANDBOX_TIMEOUT_MINUTES}min)`);
  }

  stopCleanupLoop(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Destroys all active sessions. Used during shutdown.
   */
  async destroyAll(): Promise<void> {
    const db = getDb();
    const active = await db
      .select()
      .from(discordSessions)
      .where(eq(discordSessions.status, "active"));

    console.log(`${PREFIX} Destroying ${active.length} active session(s)...`);
    await Promise.allSettled(
      active.map((row) => this.destroySession(row.threadId)),
    );
  }
}
