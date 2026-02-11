import type { WebhookEvent } from "../types/webhook";
import { resolveUser } from "./resolve-user";
import { runTriage } from "./run-triage";
import { processResult } from "./process-result";
import { getConfigValue } from "../services/config-store";
import { extractAndUpdateEnvironment } from "../services/issue-environment";
import { checkPostReleaseWindow } from "../services/release-monitor";

export async function processWebhook(event: WebhookEvent): Promise<void> {
  const startTime = Date.now();
  console.log(`[pipeline] Starting triage for #${event.issue.number} (${event.type}.${event.action})`);

  // Step 1: Resolve user (always returns a user, never blocks on full profiling)
  const user = await resolveUser(event.sender, event.issue.author_association);
  console.log(`[pipeline] User resolved: ${user.githubLogin} (karma: ${user.karmaScore}, trust: ${user.trustLevel})`);

  // Extract environment info from issue body (non-blocking)
  extractAndUpdateEnvironment(user.githubLogin, event.issue.body).catch((err) => {
    console.error(`[pipeline] Environment extraction failed: ${err}`);
  });

  // Step 2: Run triage in sandbox (only for new issues, not comments for now)
  if (event.type === "issue") {
    // Check if we're in a post-release monitoring window
    const releaseContext = await checkPostReleaseWindow();
    if (releaseContext) {
      console.log(`[pipeline] Post-release mode: ${releaseContext.tag} (${releaseContext.hoursAgo}h ago)`);
    }

    const triageResult = await runTriage({
      issue: {
        number: event.issue.number,
        title: event.issue.title,
        body: event.issue.body,
        labels: event.issue.labels.map((l) => l.name),
        author_association: event.issue.author_association,
        html_url: event.issue.html_url,
        created_at: event.issue.created_at,
      },
      user: {
        login: user.githubLogin,
        karma_score: user.karmaScore,
        trust_level: user.trustLevel,
        flags: user.flags,
        profile_data: user.profileData,
        repo_stats: user.repoStats,
        environment: user.environment as Record<string, unknown> | null,
        quality_signals: user.qualitySignals as Record<string, unknown> | null,
      },
      releaseContext: releaseContext ?? undefined,
    });
    console.log(`[pipeline] Triage complete: ${triageResult.type} / ${triageResult.severity} (confidence: ${triageResult.confidence})`);

    // Step 3: Process result (store, karma, queue actions)
    await processResult({
      githubIssue: event.issue,
      userId: user.id,
      triageResult,
      releaseContext: releaseContext ?? undefined,
    });
  }

  const elapsed = Date.now() - startTime;
  console.log(`[pipeline] Finished #${event.issue.number} in ${elapsed}ms`);
}
