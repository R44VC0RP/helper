import { Daytona, Image } from "@daytonaio/sdk";
import { getEnv } from "../config";
import { getConfigValue } from "./config-store";
import type { TriageResult } from "../types/triage";
import type { TriageInput } from "../pipeline/run-triage";
import * as fs from "fs";
import * as path from "path";

const AGENTS_DIR = path.join(import.meta.dir, "../../agents");
const RESULT_PATH = "/tmp/triage-result.json";

function readAgentFile(...parts: string[]): string {
  return fs.readFileSync(path.join(AGENTS_DIR, ...parts), "utf-8");
}

async function exec(
  sandbox: Awaited<ReturnType<Daytona["create"]>>,
  label: string,
  command: string,
  timeout?: number,
): Promise<string> {
  console.log(`[sandbox] ${label}...`);
  const result = await sandbox.process.executeCommand(command, undefined, undefined, timeout);
  if (result.exitCode !== 0) {
    console.error(`[sandbox] FAILED: ${label} (exit ${result.exitCode})`);
    console.error(`[sandbox] stdout: ${result.result.slice(0, 500)}`);
    throw new Error(`Sandbox step failed: ${label} (exit ${result.exitCode})`);
  }
  return result.result;
}

/**
 * Runs the triage pipeline inside a Daytona sandbox.
 *
 * Flow:
 *   1. Create sandbox with custom image (gh + opencode pre-installed)
 *   2. Clone opencode repo for codebase access
 *   3. Auth gh CLI + OpenCode Zen API
 *   4. Write opencode config with permissions
 *   5. Write prompt with inlined context
 *   6. Run `opencode run` — agent has full tools (write, bash, read, grep, etc.)
 *   7. Agent writes /tmp/triage-result.json via the write tool
 *   8. Read the file back and parse it
 */
export async function runInSandbox(input: TriageInput): Promise<TriageResult> {
  const env = getEnv();
  const timeoutSeconds = await getConfigValue("sandbox_timeout_seconds", 300);
  const repoUrl = await getConfigValue(
    "repo_to_clone",
    "https://github.com/anomalyco/opencode.git",
  );

  const daytona = new Daytona({ apiKey: env.DAYTONA_API_KEY });

  // Custom image: Debian with gh CLI + opencode + bun
  // Cached for 24h by Daytona — subsequent runs launch instantly
  const triageImage = Image.base("node:22-bookworm-slim")
    .runCommands(
      "apt-get update && apt-get install -y git curl && rm -rf /var/lib/apt/lists/*",
      "curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg && echo \"deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main\" > /etc/apt/sources.list.d/github-cli.list && apt-get update && apt-get install -y gh && rm -rf /var/lib/apt/lists/*",
      "npm install -g opencode-ai@latest bun",
    )
    .workdir("/home/daytona");

  console.log("[sandbox] Creating sandbox...");
  const sandbox = await daytona.create(
    { image: triageImage },
    { timeout: 180, onSnapshotCreateLogs: (msg: string) => process.stdout.write(`[sandbox:build] ${msg}`) },
  );

  try {
    const homeDir = (await exec(sandbox, "Getting home dir", `echo $HOME`)).trim();
    const workDir = `${homeDir}/opencode`;
    console.log(`[sandbox] Home: ${homeDir}, Work: ${workDir}`);

    // 1. Clone repo
    await exec(sandbox, "Cloning repo", `git clone --depth=1 ${repoUrl} ${workDir}`);

    // 2. Auth gh CLI
    try {
      await exec(sandbox, "Authenticating gh CLI", `echo "${env.GITHUB_TOKEN}" | gh auth login --with-token`);
    } catch (err) {
      console.warn(`[sandbox] gh auth failed (non-fatal): ${err instanceof Error ? err.message : err}`);
    }

    // 3. Write OpenCode Zen auth
    const authJson = JSON.stringify({ opencode: { type: "api", key: env.OPENCODE_ZEN_API_KEY } });
    await exec(
      sandbox,
      "Writing OpenCode auth",
      `mkdir -p ${homeDir}/.local/share/opencode && cat > ${homeDir}/.local/share/opencode/auth.json << 'AUTHEOF'\n${authJson}\nAUTHEOF`,
    );

    // 4. Write opencode config with full permissions
    const opencodeConfig = JSON.stringify({
      "$schema": "https://opencode.ai/config.json",
      model: "opencode/claude-sonnet-4-5",
      share: "disabled",
      permission: "allow",
    }, null, 2);
    await exec(
      sandbox,
      "Writing opencode config",
      `cat > ${workDir}/opencode.json << 'OCEOF'\n${opencodeConfig}\nOCEOF`,
    );

    // 5. Build prompt with triage instructions + context
    const context = JSON.stringify(input, null, 2);
    const triageInstructions = readAgentFile("triage.md").replace(/^---[\s\S]*?---\n/, "");

    const promptParts = [
      triageInstructions,
      `\n## Issue Context\n`,
      "```json",
      context,
      "```\n",
    ];

    // Inject post-release monitoring context if within the window
    if (input.releaseContext) {
      const rc = input.releaseContext;
      promptParts.push(`
## Post-Release Monitoring Mode

A new release was published recently. You are triaging during a post-release monitoring window.

**Release**: ${rc.tag} (published ${rc.hoursAgo}h ago)
**Compare URL**: ${rc.compareUrl}

### Release Notes
${rc.body || "(no release notes)"}

### Commits in this release
${rc.commitDiff || "(no commit diff available)"}

### Instructions
- **Cross-reference this issue against the release changes above.** If the user's problem could be caused by any of these changes, set \`possibly_recent_regression: true\` and explain which change may be responsible.
- Be MORE AGGRESSIVE about flagging regressions during this window. If there's even a plausible connection between the issue and a recent change, flag it.
- Check if the issue's affected component overlaps with files changed in this release.
- If this IS a regression, increase severity by one level (low->medium, medium->high) in your assessment.
`);
    }

    promptParts.push(
      `You are running inside a sandbox at ${workDir} with the opencode repo cloned.`,
      `Use gh CLI to search for related issues and PRs.`,
      `Search the codebase at ${workDir} for relevant code references.`,
      `When done, use the write tool to create ${RESULT_PATH} with your JSON result.`,
    );

    const prompt = promptParts.join("\n");

    await exec(
      sandbox,
      "Writing prompt",
      `cat > /tmp/prompt.txt << 'PROMPTEOF'\n${prompt}\nPROMPTEOF`,
    );

    // 6. Run the triage agent
    console.log(`[sandbox] Running triage agent (timeout: ${timeoutSeconds}s)...`);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Agent timed out")), timeoutSeconds * 1000),
    );

    await Promise.race([
      exec(
        sandbox,
        "Running triage agent",
        `cd ${workDir} && cat /tmp/prompt.txt | timeout ${timeoutSeconds} opencode run`,
        timeoutSeconds,
      ),
      timeoutPromise,
    ]);

    // 7. Read the result file
    const fileCheck = await sandbox.process.executeCommand(`test -f ${RESULT_PATH} && echo "exists" || echo "missing"`);
    if (fileCheck.result.trim() !== "exists") {
      console.error("[sandbox] Agent did not write triage-result.json");
      return fallbackResult("Agent did not write result file");
    }

    const resultJson = await exec(sandbox, "Reading result", `cat ${RESULT_PATH}`);
    const parsed = JSON.parse(resultJson) as TriageResult;

    if (!parsed.type && !parsed.tldr) {
      console.error("[sandbox] Result file missing required fields");
      return fallbackResult("Result file missing required fields");
    }

    console.log(`[sandbox] Triage result: ${parsed.type} / ${parsed.severity} (confidence: ${parsed.confidence})`);
    return parsed;
  } catch (err) {
    console.error(`[sandbox] Error: ${err instanceof Error ? err.message : err}`);
    return fallbackResult(err instanceof Error ? err.message : "Unknown error");
  } finally {
    console.log("[sandbox] Cleaning up sandbox...");
    await daytona.delete(sandbox).catch((err: unknown) => {
      console.error(`[sandbox] Cleanup failed: ${err}`);
    });
  }
}

function fallbackResult(reason: string): TriageResult {
  console.error(`[sandbox] Returning fallback: ${reason}`);
  return {
    tldr: `Triage failed: ${reason}`,
    type: "question",
    severity: "low",
    confidence: 0,
    explanation: `The triage agent could not produce a result. Reason: ${reason}`,
    related_issues: [],
    related_prs: [],
    code_references: [],
    recommended_action: "investigate",
    recommendation_reason: reason,
    draft_comment: "",
    possibly_recent_regression: false,
    is_user_specific: false,
    is_ui_ux_related: false,
    component: "unknown",
    suggested_labels: [],
  };
}
