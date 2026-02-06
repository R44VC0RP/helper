import { Daytona } from "@daytonaio/sdk";
import { getEnv } from "../config";
import { getConfigValue } from "./config-store";
import type { TriageResult } from "../types/triage";
import type { TriageInput } from "../pipeline/run-triage";
import * as fs from "fs";
import * as path from "path";

// Read agent files at startup
const AGENTS_DIR = path.join(import.meta.dir, "../../agents");

function readAgentFile(filename: string): string {
  return fs.readFileSync(path.join(AGENTS_DIR, filename), "utf-8");
}

/**
 * Runs the triage pipeline inside a Daytona sandbox.
 */
export async function runInSandbox(input: TriageInput): Promise<TriageResult> {
  const env = getEnv();
  const timeoutSeconds = await getConfigValue("sandbox_timeout_seconds", 300);
  const repoUrl = await getConfigValue("repo_to_clone", "https://github.com/anomalyco/opencode.git");

  const daytona = new Daytona({ apiKey: env.DAYTONA_API_KEY });
  const sandbox = await daytona.create({ language: "typescript" });

  try {
    console.log(`[sandbox] Created sandbox, cloning repo...`);

    // 1. Clone the opencode repo (shallow for speed)
    await sandbox.process.executeCommand(
      `git clone --depth=1 ${repoUrl} /workspace/opencode`
    );

    // 2. Auth gh CLI (same token, but agent permissions are read-only via opencode.json)
    await sandbox.process.executeCommand(
      `echo "${env.GITHUB_TOKEN}" | gh auth login --with-token`,
    );

    // 3. Write OpenCode Zen auth
    await sandbox.process.executeCommand(
      `mkdir -p /root/.local/share/opencode`
    );
    const authJson = JSON.stringify({
      opencode: { type: "api", key: env.OPENCODE_ZEN_API_KEY },
    });
    await sandbox.process.executeCommand(
      `cat > /root/.local/share/opencode/auth.json << 'AUTHEOF'\n${authJson}\nAUTHEOF`
    );

    // 4. Write agent config files
    const opencodeConfig = readAgentFile("opencode.json");
    const triagePrompt = readAgentFile("triage.md");
    const userProfilePrompt = readAgentFile("user-profile.md");

    await sandbox.process.executeCommand(
      `cat > /workspace/opencode/opencode.json << 'OCEOF'\n${opencodeConfig}\nOCEOF`
    );
    await sandbox.process.executeCommand(
      `mkdir -p /workspace/opencode/.opencode/agents`
    );
    await sandbox.process.executeCommand(
      `cat > /workspace/opencode/.opencode/agents/triage.md << 'TEOF'\n${triagePrompt}\nTEOF`
    );
    await sandbox.process.executeCommand(
      `cat > /workspace/opencode/.opencode/agents/user-profile.md << 'UPEOF'\n${userProfilePrompt}\nUPEOF`
    );

    // 5. Write context file
    const context = JSON.stringify(input, null, 2);
    await sandbox.process.executeCommand(
      `cat > /tmp/context.json << 'CTXEOF'\n${context}\nCTXEOF`
    );

    // 6. Run the triage agent
    console.log(`[sandbox] Running triage agent...`);
    const result = await sandbox.process.executeCommand(
      `cd /workspace/opencode && opencode run --agent triage --format json -f /tmp/context.json "Triage the GitHub issue described in /tmp/context.json. Read the file first, then analyze."`,
      undefined,
      undefined,
      timeoutSeconds,
    );

    // 7. Parse result
    return parseTriageOutput(result.result);
  } finally {
    console.log(`[sandbox] Cleaning up sandbox...`);
    await sandbox.delete();
  }
}

/**
 * Parse the triage JSON from the opencode output.
 * The agent returns a JSON code block in its response.
 */
function parseTriageOutput(output: string): TriageResult {
  // Try to find a JSON code block
  const jsonBlockMatch = output.match(/```json\s*\n([\s\S]*?)\n\s*```/);
  if (jsonBlockMatch) {
    return JSON.parse(jsonBlockMatch[1]);
  }

  // Try to find raw JSON object
  const jsonMatch = output.match(/\{[\s\S]*"classification"[\s\S]*\}/);
  if (jsonMatch) {
    return JSON.parse(jsonMatch[0]);
  }

  // If we can't parse, return a fallback
  console.error("[sandbox] Could not parse triage output, returning fallback");
  return {
    classification: {
      type: "question",
      severity: "low",
      is_user_specific: false,
      component: "unknown",
      suggested_labels: [],
    },
    duplicates: [],
    related_prs: [],
    affected_files: [],
    summary: "Triage agent output could not be parsed. Manual review needed.",
    recommended_action: "Manual review required - agent output parsing failed",
    confidence: 0,
  };
}
