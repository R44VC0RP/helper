import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { users } from "../db/schema";
import type { UserEnvironment } from "../types/user";

/**
 * Extract environment info from an issue body and merge it into the user's profile.
 * Runs on every incoming issue — lightweight, no API calls.
 */
export async function extractAndUpdateEnvironment(
  login: string,
  issueBody: string | null,
): Promise<void> {
  if (!issueBody || issueBody.length < 20) return;

  const extracted = extractEnvironment(issueBody);
  if (isEmpty(extracted)) return;

  const db = getDb();
  const userRows = await db
    .select({ id: users.id, environment: users.environment })
    .from(users)
    .where(eq(users.githubLogin, login))
    .limit(1);

  if (userRows.length === 0) return;

  const existing = (userRows[0].environment as unknown as UserEnvironment) || emptyEnv();
  const merged = mergeEnvironment(existing, extracted);

  await db
    .update(users)
    .set({
      environment: merged as unknown as Record<string, unknown>,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userRows[0].id));

  console.log(`[issue-env] Updated environment for ${login} from issue body`);
}

// --- Extraction ---

function extractEnvironment(body: string): UserEnvironment {
  const lower = body.toLowerCase();
  const env: UserEnvironment = emptyEnv();

  // Operating systems
  const osPatterns: [RegExp, string][] = [
    [/macos\s*([\d.]+)?/i, "macOS"],
    [/mac\s*os\s*([\d.]+)?/i, "macOS"],
    [/darwin/i, "macOS"],
    [/ubuntu\s*([\d.]+)?/i, "Ubuntu"],
    [/debian\s*([\d.]+)?/i, "Debian"],
    [/fedora\s*([\d.]+)?/i, "Fedora"],
    [/arch\s*linux/i, "Arch Linux"],
    [/nixos/i, "NixOS"],
    [/windows\s*([\d]+)?/i, "Windows"],
    [/win32|win64/i, "Windows"],
    [/wsl2?/i, "WSL"],
    [/linux/i, "Linux"],
  ];
  for (const [pat, name] of osPatterns) {
    const m = body.match(pat);
    if (m) {
      env.operating_systems.push(m[1] ? `${name} ${m[1]}` : name);
    }
  }

  // Shells
  const shellPatterns: [RegExp, string][] = [
    [/\bzsh\b/i, "zsh"],
    [/\bbash\b/i, "bash"],
    [/\bfish\b/i, "fish"],
    [/\bnushell\b/i, "nushell"],
    [/\bpowershell\b/i, "PowerShell"],
    [/\bcmd\.exe\b/i, "cmd"],
  ];
  for (const [pat, name] of shellPatterns) {
    if (pat.test(body)) env.shells.push(name);
  }

  // Terminals
  const termPatterns: [RegExp, string][] = [
    [/iterm2?/i, "iTerm2"],
    [/alacritty/i, "Alacritty"],
    [/kitty/i, "Kitty"],
    [/wezterm/i, "WezTerm"],
    [/ghostty/i, "Ghostty"],
    [/windows\s*terminal/i, "Windows Terminal"],
    [/\bwarp\b/i, "Warp"],
    [/terminal\.app/i, "Terminal.app"],
    [/hyper\b/i, "Hyper"],
    [/tmux/i, "tmux"],
  ];
  for (const [pat, name] of termPatterns) {
    if (pat.test(body)) env.terminals.push(name);
  }

  // Editors
  const editorPatterns: [RegExp, string][] = [
    [/\bvscode\b|visual\s*studio\s*code/i, "VSCode"],
    [/\bneovim\b|\bnvim\b/i, "Neovim"],
    [/\bvim\b/i, "Vim"],
    [/\bzed\b/i, "Zed"],
    [/\bcursor\b/i, "Cursor"],
    [/\bsublime\b/i, "Sublime Text"],
    [/\bemacs\b/i, "Emacs"],
    [/\bjetbrains\b|\bintelij\b|\bwebstorm\b/i, "JetBrains"],
  ];
  for (const [pat, name] of editorPatterns) {
    if (pat.test(body)) env.editors.push(name);
  }

  // Plugins / MCP servers
  const pluginPatterns: [RegExp, string][] = [
    [/playwriter/i, "playwriter"],
    [/context7/i, "context7"],
    [/supermemory/i, "supermemory"],
    [/exa[-\s]?search/i, "exa-search"],
    [/neon\s*mcp/i, "neon-mcp"],
    [/linear\s*mcp/i, "linear-mcp"],
    [/inbound/i, "inbound"],
  ];
  for (const [pat, name] of pluginPatterns) {
    if (pat.test(body)) env.plugins_mentioned.push(name);
  }

  // AI providers
  const providerPatterns: [RegExp, string][] = [
    [/\banthropic\b/i, "Anthropic"],
    [/\bopenai\b/i, "OpenAI"],
    [/\bgoogle\b.*\bai\b|\bgemini\b/i, "Google"],
    [/\bclaude\b/i, "Anthropic"],
    [/\bgpt[-\s]?[345]/i, "OpenAI"],
    [/\bsonnet\b|\bopus\b|\bhaiku\b/i, "Anthropic"],
    [/\bfireworks\b/i, "Fireworks"],
    [/\bgroq\b/i, "Groq"],
    [/\bollama\b/i, "Ollama"],
    [/\bcopilot\b/i, "GitHub Copilot"],
    [/opencode[\s/]zen/i, "OpenCode Zen"],
  ];
  for (const [pat, name] of providerPatterns) {
    if (pat.test(body)) env.common_providers.push(name);
  }

  // Node versions
  const nodeMatch = body.match(/node\s*v?([\d.]+)/i);
  if (nodeMatch) env.node_versions.push(nodeMatch[1]);
  const bunMatch = body.match(/bun\s*v?([\d.]+)/i);
  if (bunMatch) env.node_versions.push(`bun ${bunMatch[1]}`);

  // OpenCode versions
  const ocMatch = body.match(/opencode\s*v?([\d.]+[\w.-]*)/i);
  if (ocMatch) env.opencode_versions.push(ocMatch[1]);
  if (lower.includes("latest dev") || lower.includes("latest version")) {
    env.opencode_versions.push("latest");
  }

  // Dedupe each array
  for (const key of Object.keys(env) as (keyof UserEnvironment)[]) {
    env[key] = [...new Set(env[key])];
  }

  return env;
}

// --- Merge ---

function mergeEnvironment(existing: UserEnvironment, incoming: UserEnvironment): UserEnvironment {
  const merged: UserEnvironment = { ...emptyEnv() };
  for (const key of Object.keys(merged) as (keyof UserEnvironment)[]) {
    const combined = [...(existing[key] || []), ...(incoming[key] || [])];
    merged[key] = [...new Set(combined)];
  }
  return merged;
}

// --- Helpers ---

function emptyEnv(): UserEnvironment {
  return {
    operating_systems: [],
    shells: [],
    terminals: [],
    editors: [],
    plugins_mentioned: [],
    common_providers: [],
    node_versions: [],
    opencode_versions: [],
  };
}

function isEmpty(env: UserEnvironment): boolean {
  return Object.values(env).every((arr) => arr.length === 0);
}
