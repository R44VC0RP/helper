/**
 * Quick test: can the agent write a file inside the sandbox?
 */
import { Daytona, Image } from "@daytonaio/sdk";
import { getEnv } from "../src/config";

const env = getEnv();
const daytona = new Daytona({ apiKey: env.DAYTONA_API_KEY });

const image = Image.base("node:22-bookworm-slim")
  .runCommands(
    "apt-get update && apt-get install -y git curl && rm -rf /var/lib/apt/lists/*",
    "npm install -g opencode-ai@latest bun",
  )
  .workdir("/home/daytona");

console.log("[test] Creating sandbox...");
const sandbox = await daytona.create(
  { image },
  { timeout: 180, onSnapshotCreateLogs: (msg: string) => process.stdout.write(`[build] ${msg}`) },
);

try {
  const homeDir = (await sandbox.process.executeCommand("echo $HOME")).result.trim();
  console.log(`[test] Home: ${homeDir}`);

  // Write OpenCode auth
  const authJson = JSON.stringify({ opencode: { type: "api", key: env.OPENCODE_ZEN_API_KEY } });
  await sandbox.process.executeCommand(
    `mkdir -p ${homeDir}/.local/share/opencode && cat > ${homeDir}/.local/share/opencode/auth.json << 'EOF'\n${authJson}\nEOF`,
  );

  // Write a permissive config
  const config = JSON.stringify({
    model: "opencode/claude-sonnet-4-5",
    share: "disabled",
    permission: "allow",
  });
  await sandbox.process.executeCommand(
    `mkdir -p ${homeDir}/.config/opencode && cat > ${homeDir}/.config/opencode/opencode.json << 'EOF'\n${config}\nEOF`,
  );

  // Test 1: Simple write
  console.log("\n[test] === Test 1: Ask agent to write a JSON file ===");
  const prompt1 = `Write a JSON file to /tmp/response.json with the contents: {"hello": "world", "test": true}. Use whatever tool you have available (write, bash, etc). Then confirm you wrote it.`;

  const result1 = await sandbox.process.executeCommand(
    `printf '%s' '${prompt1}' | opencode run 2>&1`,
    undefined,
    undefined,
    60,
  );
  console.log(`[test] Agent output (${result1.result.length} chars):`);
  console.log(result1.result.slice(-500));

  // Check if file exists
  const check1 = await sandbox.process.executeCommand("cat /tmp/response.json 2>&1");
  console.log(`\n[test] /tmp/response.json contents:`);
  console.log(check1.result);

  // Test 2: List available tools
  console.log("\n[test] === Test 2: Ask agent what tools it has ===");
  const prompt2 = `List every tool you have available right now. Just list the tool names, nothing else.`;
  const result2 = await sandbox.process.executeCommand(
    `printf '%s' '${prompt2}' | opencode run 2>&1`,
    undefined,
    undefined,
    30,
  );
  console.log(`[test] Tools response:`);
  console.log(result2.result.slice(-500));

} finally {
  console.log("\n[test] Cleaning up...");
  await daytona.delete(sandbox);
  console.log("[test] Done.");
}
