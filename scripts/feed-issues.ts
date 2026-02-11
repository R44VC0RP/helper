/**
 * Feed existing GitHub issues through the triage pipeline.
 *
 * Usage:
 *   bun run scripts/feed-issues.ts 12535           # Single issue by number
 *   bun run scripts/feed-issues.ts 12535 12530     # Multiple specific issues
 *   bun run scripts/feed-issues.ts --latest 5      # Latest 5 open issues
 *   bun run scripts/feed-issues.ts --latest 10 --state closed  # Latest 10 closed
 */

import { processWebhook } from "../src/pipeline/index";
import { getEnv } from "../src/config";
import type { WebhookEvent, WebhookIssue, WebhookUser, WebhookLabel } from "../src/types/webhook";

const env = getEnv();
const REPO = `${env.GITHUB_REPO_OWNER}/${env.GITHUB_REPO_NAME}`;
const headers = {
  Authorization: `Bearer ${env.GITHUB_TOKEN}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  user: {
    login: string;
    id: number;
    type: string;
    avatar_url: string;
    html_url: string;
    site_admin: boolean;
  };
  labels: Array<{
    id: number;
    name: string;
    color: string;
    description: string | null;
  }>;
  author_association: string;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  pull_request?: unknown;
}

async function fetchIssue(number: number): Promise<GitHubIssue> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/issues/${number}`, { headers });
  if (!res.ok) {
    throw new Error(`Failed to fetch issue #${number}: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function fetchLatestIssues(count: number, state: string): Promise<GitHubIssue[]> {
  const res = await fetch(
    `https://api.github.com/repos/${REPO}/issues?state=${state}&per_page=${count}&sort=created&direction=desc`,
    { headers },
  );
  if (!res.ok) {
    throw new Error(`Failed to fetch issues: ${res.status} ${res.statusText}`);
  }
  const issues: GitHubIssue[] = await res.json();
  // Filter out PRs (GitHub API returns PRs in the issues endpoint)
  return issues.filter((i) => !i.pull_request);
}

function toWebhookEvent(ghIssue: GitHubIssue): WebhookEvent {
  const sender: WebhookUser = {
    login: ghIssue.user.login,
    id: ghIssue.user.id,
    type: ghIssue.user.type,
    avatar_url: ghIssue.user.avatar_url,
    html_url: ghIssue.user.html_url,
    site_admin: ghIssue.user.site_admin,
  };

  const issue: WebhookIssue = {
    id: ghIssue.id,
    number: ghIssue.number,
    title: ghIssue.title,
    body: ghIssue.body,
    state: ghIssue.state,
    html_url: ghIssue.html_url,
    user: sender,
    labels: ghIssue.labels as WebhookLabel[],
    author_association: ghIssue.author_association,
    comments: ghIssue.comments,
    created_at: ghIssue.created_at,
    updated_at: ghIssue.updated_at,
    closed_at: ghIssue.closed_at,
  };

  return {
    type: "issue",
    action: "opened",
    issue,
    sender,
    repo: REPO,
  };
}

async function main() {
  const args = process.argv.slice(2);

  if (args.length === 0) {
    console.log("Usage:");
    console.log("  bun run scripts/feed-issues.ts 12535              # Single issue");
    console.log("  bun run scripts/feed-issues.ts 12535 12530        # Multiple issues");
    console.log("  bun run scripts/feed-issues.ts --latest 5         # Latest 5 open issues");
    console.log("  bun run scripts/feed-issues.ts --latest 5 --state closed");
    console.log("");
    console.log("Options:");
    console.log("  --latest N       Fetch the latest N issues");
    console.log("  --state STATE    Filter by state (open/closed/all, default: open)");
    console.log("  --dry            Print issues without running pipeline");
    process.exit(0);
  }

  const latestIdx = args.indexOf("--latest");
  const stateIdx = args.indexOf("--state");
  const dry = args.includes("--dry");
  let ghIssues: GitHubIssue[] = [];

  if (latestIdx !== -1) {
    const count = parseInt(args[latestIdx + 1], 10);
    if (isNaN(count) || count < 1) {
      console.error("Error: --latest requires a positive number");
      process.exit(1);
    }
    const state = stateIdx !== -1 ? args[stateIdx + 1] : "open";
    console.log(`[feed] Fetching latest ${count} ${state} issues from ${REPO}...`);
    ghIssues = await fetchLatestIssues(count, state);
  } else {
    // Parse issue numbers from args (skip flags)
    const numbers = args
      .filter((a) => !a.startsWith("--") && !isNaN(parseInt(a, 10)))
      .map((a) => parseInt(a, 10));

    if (numbers.length === 0) {
      console.error("Error: No issue numbers provided");
      process.exit(1);
    }

    console.log(`[feed] Fetching ${numbers.length} issue(s) from ${REPO}...`);
    for (const num of numbers) {
      try {
        const issue = await fetchIssue(num);
        ghIssues.push(issue);
      } catch (err) {
        console.error(`[feed] Failed to fetch #${num}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  console.log(`[feed] Found ${ghIssues.length} issue(s) to process\n`);

  for (const ghIssue of ghIssues) {
    console.log(`${"=".repeat(60)}`);
    console.log(`[feed] #${ghIssue.number}: ${ghIssue.title}`);
    console.log(`[feed] Author: ${ghIssue.user.login} | State: ${ghIssue.state} | Labels: ${ghIssue.labels.map((l) => l.name).join(", ") || "(none)"}`);

    if (dry) {
      console.log(`[feed] DRY RUN - skipping pipeline\n`);
      continue;
    }

    const event = toWebhookEvent(ghIssue);
    try {
      console.log(`[feed] Running pipeline...`);
      await processWebhook(event);
      console.log(`[feed] Done with #${ghIssue.number}\n`);
    } catch (err) {
      console.error(`[feed] Pipeline error for #${ghIssue.number}:`, err instanceof Error ? err.message : err);
      console.log("");
    }
  }

  console.log(`${"=".repeat(60)}`);
  console.log(`[feed] Finished processing ${ghIssues.length} issue(s)`);
}

main().catch((err) => {
  console.error("[feed] Fatal error:", err);
  process.exit(1);
});
