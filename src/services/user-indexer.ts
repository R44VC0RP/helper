import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { users, userNotes } from "../db/schema";
import { getOctokit, getRepoParams } from "../github/client";
import type {
  UserProfileData,
  UserRepoStats,
  UserEnvironment,
  IssueQualitySignals,
} from "../types/user";

/**
 * Background-indexes a GitHub user's profile, repo activity, environment,
 * and issue quality signals. Called async from resolve-user.
 */
export async function indexUserBackground(login: string): Promise<void> {
  console.log(`[user-indexer] Indexing user: ${login}`);

  const db = getDb();
  const octokit = getOctokit();
  const { owner, repo } = getRepoParams();

  try {
    // --- 1. GitHub Profile ---
    const { data: profile } = await octokit.users.getByUsername({ username: login });

    const accountCreated = new Date(profile.created_at);
    const accountAgeDays = Math.floor(
      (Date.now() - accountCreated.getTime()) / (1000 * 60 * 60 * 24)
    );

    // --- 2. Issues in the repo ---
    const allIssues = await fetchAllPages(async (page) => {
      const { data } = await octokit.issues.listForRepo({
        owner,
        repo,
        creator: login,
        state: "all",
        per_page: 100,
        page,
      });
      return data;
    });
    const actualIssues = allIssues.filter((i) => !i.pull_request);

    // --- 3. PRs in the repo ---
    const allRepoPRs = await fetchAllPages(async (page) => {
      const { data } = await octokit.pulls.list({
        owner,
        repo,
        state: "all",
        per_page: 100,
        page,
      });
      return data;
    });
    const authorPRs = allRepoPRs.filter((pr) => pr.user?.login === login);

    // --- 4. Fetch PR details for size/review stats ---
    const prDetails = await Promise.all(
      authorPRs.slice(0, 50).map(async (pr) => {
        try {
          const { data } = await octokit.pulls.get({
            owner,
            repo,
            pull_number: pr.number,
          });
          // Fetch review comments count
          const { data: reviews } = await octokit.pulls.listReviews({
            owner,
            repo,
            pull_number: pr.number,
          });
          return {
            number: pr.number,
            state: pr.state,
            merged: data.merged,
            additions: data.additions,
            deletions: data.deletions,
            changed_files: data.changed_files,
            review_count: reviews.length,
            created_at: pr.created_at,
          };
        } catch {
          return null;
        }
      })
    );
    const validPRDetails = prDetails.filter((d) => d !== null);

    // --- 5. Analyze issue bodies ---
    const issueAnalyses = actualIssues.map((issue) => analyzeIssueBody(issue.body || ""));

    // --- 6. Fetch comments on user's issues to measure response times ---
    const responseTimes: number[] = [];
    for (const issue of actualIssues.slice(0, 20)) {
      try {
        const { data: comments } = await octokit.issues.listComments({
          owner,
          repo,
          issue_number: issue.number,
          per_page: 20,
        });

        // Find first maintainer comment (not by the issue author)
        const maintainerComment = comments.find(
          (c) =>
            c.user?.login !== login &&
            (c.author_association === "MEMBER" ||
              c.author_association === "OWNER" ||
              c.author_association === "COLLABORATOR")
        );

        if (maintainerComment) {
          // Find user's next reply after the maintainer comment
          const userReply = comments.find(
            (c) =>
              c.user?.login === login &&
              new Date(c.created_at) > new Date(maintainerComment.created_at)
          );

          if (userReply) {
            const responseMs =
              new Date(userReply.created_at).getTime() -
              new Date(maintainerComment.created_at).getTime();
            responseTimes.push(responseMs / (1000 * 60 * 60)); // hours
          }
        }
      } catch {
        // Skip if we can't fetch comments
      }
    }

    // --- 7. Extract environment fingerprint from all issue bodies ---
    const allBodies = actualIssues.map((i) => i.body || "").join("\n\n---\n\n");
    const environment = extractEnvironment(allBodies);

    // --- 8. Compute quality signals across all their issues ---
    const qualitySignals = computeAggregateQualitySignals(issueAnalyses);

    // --- 9. Build structured data ---

    const mergedPRs = validPRDetails.filter((pr) => pr.merged);
    const closedWithoutMergePRs = validPRDetails.filter(
      (pr) => pr.state === "closed" && !pr.merged
    );
    const totalLOC = validPRDetails.map((pr) => pr.additions + pr.deletions);

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const recentIssues = actualIssues.filter(
      (i) => new Date(i.created_at) > thirtyDaysAgo
    );

    const selfClosedIssues = actualIssues.filter(
      (i) => i.state === "closed" && i.closed_by?.login === login
    );

    const firstIssue = actualIssues.length > 0
      ? actualIssues.reduce((a, b) =>
          new Date(a.created_at) < new Date(b.created_at) ? a : b
        )
      : null;

    const profileData: UserProfileData = {
      name: profile.name,
      bio: profile.bio,
      company: profile.company,
      location: profile.location,
      public_repos: profile.public_repos,
      followers: profile.followers,
      following: profile.following,
      account_created_at: profile.created_at,
      account_age_days: accountAgeDays,
      days_before_first_interaction: firstIssue
        ? Math.floor(
            (new Date(firstIssue.created_at).getTime() - accountCreated.getTime()) /
              (1000 * 60 * 60 * 24)
          )
        : null,
    };

    const repoStats: UserRepoStats = {
      // Issues
      total_issues: actualIssues.length,
      open_issues: actualIssues.filter((i) => i.state === "open").length,
      closed_issues: actualIssues.filter((i) => i.state === "closed").length,

      // PRs
      total_prs: authorPRs.length,
      merged_prs: mergedPRs.length,
      closed_prs: closedWithoutMergePRs.length,
      open_prs: authorPRs.filter((pr) => pr.state === "open").length,
      pr_merge_rate:
        validPRDetails.length > 0
          ? mergedPRs.length / validPRDetails.length
          : 0,

      // PR size
      prs_under_100_loc: totalLOC.filter((loc) => loc < 100).length,
      prs_100_to_500_loc: totalLOC.filter((loc) => loc >= 100 && loc <= 500).length,
      prs_over_500_loc: totalLOC.filter((loc) => loc > 500).length,
      avg_pr_additions:
        validPRDetails.length > 0
          ? Math.round(
              validPRDetails.reduce((s, pr) => s + pr.additions, 0) /
                validPRDetails.length
            )
          : 0,
      avg_pr_deletions:
        validPRDetails.length > 0
          ? Math.round(
              validPRDetails.reduce((s, pr) => s + pr.deletions, 0) /
                validPRDetails.length
            )
          : 0,
      avg_pr_review_cycles:
        validPRDetails.length > 0
          ? Math.round(
              (validPRDetails.reduce((s, pr) => s + pr.review_count, 0) /
                validPRDetails.length) *
                10
            ) / 10
          : 0,

      // Issue quality
      avg_issue_length:
        issueAnalyses.length > 0
          ? Math.round(
              issueAnalyses.reduce((s, a) => s + a.bodyLength, 0) /
                issueAnalyses.length
            )
          : 0,
      avg_issue_code_blocks:
        issueAnalyses.length > 0
          ? Math.round(
              (issueAnalyses.reduce((s, a) => s + a.codeBlockCount, 0) /
                issueAnalyses.length) *
                10
            ) / 10
          : 0,
      issues_with_reproduction_steps: issueAnalyses.filter(
        (a) => a.hasReproductionSteps
      ).length,
      issues_with_version_info: issueAnalyses.filter(
        (a) => a.hasVersionInfo
      ).length,
      issues_with_template_filled: issueAnalyses.filter(
        (a) => a.hasTemplateFilled
      ).length,

      // Behavioral
      issue_velocity_30d: recentIssues.length,
      avg_response_time_hours:
        responseTimes.length > 0
          ? Math.round(
              (responseTimes.reduce((s, t) => s + t, 0) / responseTimes.length) * 10
            ) / 10
          : null,
      self_closed_issues: selfClosedIssues.length,
      self_closed_prs: closedWithoutMergePRs.filter(
        // PRs closed by the author themselves
        (pr) => authorPRs.find((ap) => ap.number === pr.number)?.user?.login === login
      ).length,

      // Dates
      first_issue_date: firstIssue?.created_at || null,
      first_pr_date:
        authorPRs.length > 0
          ? authorPRs.reduce((a, b) =>
              new Date(a.created_at) < new Date(b.created_at) ? a : b
            ).created_at
          : null,
      last_issue_date:
        actualIssues.length > 0
          ? actualIssues.reduce((a, b) =>
              new Date(a.created_at) > new Date(b.created_at) ? a : b
            ).created_at
          : null,
      last_pr_date:
        authorPRs.length > 0
          ? authorPRs.reduce((a, b) =>
              new Date(a.created_at) > new Date(b.created_at) ? a : b
            ).created_at
          : null,
    };

    // Compute trust level with full context
    const userRow = await db
      .select()
      .from(users)
      .where(eq(users.githubLogin, login))
      .limit(1);

    const currentKarma = userRow.length > 0 ? userRow[0].karmaScore : 0;
    const trustLevel = computeTrustLevel(repoStats, currentKarma, profileData);

    // Auto-flag suspicious patterns
    const autoFlags = computeAutoFlags(repoStats, qualitySignals, profileData);

    await db
      .update(users)
      .set({
        profileData: profileData as unknown as Record<string, unknown>,
        repoStats: repoStats as unknown as Record<string, unknown>,
        environment: environment as unknown as Record<string, unknown>,
        qualitySignals: qualitySignals as unknown as Record<string, unknown>,
        trustLevel,
        flags: autoFlags,
        lastIndexedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.githubLogin, login));

    // Add detailed system note
    if (userRow.length > 0) {
      const noteLines = [
        `Profile indexed: ${repoStats.total_issues} issues, ${repoStats.total_prs} PRs (${repoStats.merged_prs} merged, merge rate ${(repoStats.pr_merge_rate * 100).toFixed(0)}%).`,
        `PR sizes: ${repoStats.prs_under_100_loc} small (<100 LOC), ${repoStats.prs_100_to_500_loc} medium, ${repoStats.prs_over_500_loc} large (>500 LOC).`,
        `Issue quality: avg ${repoStats.avg_issue_length} chars, ${repoStats.avg_issue_code_blocks} code blocks/issue, ${repoStats.issues_with_reproduction_steps}/${repoStats.total_issues} with repro steps.`,
        `30d velocity: ${repoStats.issue_velocity_30d} issues.`,
        repoStats.avg_response_time_hours !== null
          ? `Avg response time: ${repoStats.avg_response_time_hours}h.`
          : null,
        environment.operating_systems.length > 0
          ? `OS: ${environment.operating_systems.join(", ")}.`
          : null,
        environment.editors.length > 0
          ? `Editors: ${environment.editors.join(", ")}.`
          : null,
        environment.plugins_mentioned.length > 0
          ? `Plugins: ${environment.plugins_mentioned.join(", ")}.`
          : null,
        `AI likelihood: ${(qualitySignals.ai_likelihood_score * 100).toFixed(0)}%.`,
        `Trust: ${trustLevel}.`,
        autoFlags.length > 0 ? `Auto-flags: ${autoFlags.join(", ")}.` : null,
      ];

      await db.insert(userNotes).values({
        userId: userRow[0].id,
        author: "system",
        content: noteLines.filter(Boolean).join(" "),
        noteType: "system",
      });
    }

    console.log(
      `[user-indexer] Indexed ${login}: ${repoStats.total_issues} issues, ${repoStats.total_prs} PRs, trust=${trustLevel}, ai_score=${qualitySignals.ai_likelihood_score}`
    );
  } catch (err) {
    console.error(`[user-indexer] Failed to index ${login}:`, err);
  }
}

// --- Issue body analysis ---

interface IssueAnalysis {
  bodyLength: number;
  codeBlockCount: number;
  hasReproductionSteps: boolean;
  hasVersionInfo: boolean;
  hasTemplateFilled: boolean;
  hasStackTrace: boolean;
  hasScreenshot: boolean;
  hasTerminalOutput: boolean;
  hasConfigSnippet: boolean;
  headingCount: number;
  bulletPointCount: number;
  emojiCount: number;
  genericAIPhrases: number;
  hasSpecificError: boolean;
}

function analyzeIssueBody(body: string): IssueAnalysis {
  const codeBlocks = body.match(/```[\s\S]*?```/g) || [];
  const headings = body.match(/^#{1,6}\s/gm) || [];
  const bullets = body.match(/^[\s]*[-*]\s/gm) || [];
  const emojis = body.match(
    /[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu
  ) || [];

  // AI-generated phrases that real developers rarely use in bug reports
  const aiPhrases = [
    /I'd be happy to/i,
    /I'd like to suggest/i,
    /It would be great if/i,
    /I believe this could/i,
    /This is a wonderful/i,
    /I appreciate/i,
    /Thank you for your/i,
    /I hope this helps/i,
    /Please let me know if/i,
    /I'm excited to/i,
    /delighted/i,
    /Furthermore/i,
    /In conclusion/i,
    /It's worth noting that/i,
    /As a user, I/i,
    /I've noticed that the/i,
  ];
  const genericAIPhrases = aiPhrases.filter((p) => p.test(body)).length;

  // Reproduction steps detection
  const reproPatterns = [
    /steps to reproduce/i,
    /how to reproduce/i,
    /reproduction/i,
    /repro steps/i,
    /to reproduce/i,
    /\d+\.\s.*\n\d+\.\s/m, // numbered steps
    /step \d/i,
  ];
  const hasReproductionSteps = reproPatterns.some((p) => p.test(body));

  // Version info detection
  const versionPatterns = [
    /version[:\s]+[\d.]+/i,
    /v\d+\.\d+/,
    /opencode[\s@][\d.]+/i,
    /node[\s:v]+\d+/i,
    /bun[\s:v]+\d+/i,
  ];
  const hasVersionInfo = versionPatterns.some((p) => p.test(body));

  // Template detection (common issue template headers)
  const templatePatterns = [
    /## Description/i,
    /## Expected behavior/i,
    /## Actual behavior/i,
    /## Environment/i,
    /## Steps/i,
    /### Bug report/i,
    /### Feature request/i,
  ];
  const hasTemplateFilled = templatePatterns.filter((p) => p.test(body)).length >= 2;

  // Stack trace detection
  const hasStackTrace =
    /at\s+\S+\s+\(.*:\d+:\d+\)/m.test(body) ||
    /Error:.*\n\s+at\s/m.test(body) ||
    /Traceback/i.test(body) ||
    /panic:/i.test(body);

  // Screenshot detection
  const hasScreenshot =
    /!\[.*\]\(.*\.(png|jpg|jpeg|gif|webp|svg)/i.test(body) ||
    /https:\/\/.*\.(png|jpg|jpeg|gif|webp)/i.test(body) ||
    /https:\/\/github\.com\/user-attachments/i.test(body);

  // Terminal output (common patterns)
  const hasTerminalOutput =
    /\$\s+\w+/m.test(body) || // $ command
    />\s+\w+/m.test(body) || // > command
    /ERROR|WARN|INFO|DEBUG/m.test(body) ||
    /exit code/i.test(body) ||
    /stdout|stderr/i.test(body);

  // Config snippet detection
  const hasConfigSnippet =
    /opencode\.json/i.test(body) ||
    /\.opencode\//i.test(body) ||
    /tsconfig/i.test(body) ||
    /"model":\s*"/i.test(body) ||
    /"provider":\s*{/i.test(body);

  // Specific error (not just "it doesn't work")
  const hasSpecificError =
    hasStackTrace ||
    /error[:\s]+\w/i.test(body) ||
    /failed to/i.test(body) ||
    /cannot\s+\w/i.test(body) ||
    /unexpected\s+\w/i.test(body);

  return {
    bodyLength: body.length,
    codeBlockCount: codeBlocks.length,
    hasReproductionSteps,
    hasVersionInfo,
    hasTemplateFilled,
    hasStackTrace,
    hasScreenshot,
    hasTerminalOutput,
    hasConfigSnippet,
    headingCount: headings.length,
    bulletPointCount: bullets.length,
    emojiCount: emojis.length,
    genericAIPhrases,
    hasSpecificError,
  };
}

// --- Environment extraction ---

function extractEnvironment(allBodies: string): UserEnvironment {
  const os = new Set<string>();
  const shells = new Set<string>();
  const terminals = new Set<string>();
  const editors = new Set<string>();
  const plugins = new Set<string>();
  const providers = new Set<string>();
  const nodeVersions = new Set<string>();
  const ocVersions = new Set<string>();

  // OS detection
  const osPatterns: [RegExp, string][] = [
    [/macOS\s*[\d.]+/gi, ""],
    [/Mac\s*OS/gi, "macOS"],
    [/Ubuntu\s*[\d.]+/gi, ""],
    [/Debian\s*[\d.]+/gi, ""],
    [/Fedora\s*[\d.]+/gi, ""],
    [/Arch\s*Linux/gi, "Arch Linux"],
    [/Windows\s*1[01]/gi, ""],
    [/WSL2?/gi, ""],
    [/NixOS/gi, "NixOS"],
    [/Linux/gi, "Linux"],
  ];
  for (const [pattern, fallback] of osPatterns) {
    const matches = allBodies.match(pattern);
    if (matches) {
      for (const m of matches) os.add(fallback || m.trim());
    }
  }

  // Shell detection
  const shellPatterns: [RegExp, string][] = [
    [/\bzsh\b/gi, "zsh"],
    [/\bbash\b/gi, "bash"],
    [/\bfish\b/gi, "fish"],
    [/\bnushell\b/gi, "nushell"],
    [/\bpowershell\b/gi, "PowerShell"],
  ];
  for (const [pattern, name] of shellPatterns) {
    if (pattern.test(allBodies)) shells.add(name);
  }

  // Terminal detection
  const terminalPatterns: [RegExp, string][] = [
    [/iTerm/gi, "iTerm2"],
    [/Alacritty/gi, "Alacritty"],
    [/Kitty/gi, "Kitty"],
    [/WezTerm/gi, "WezTerm"],
    [/Windows Terminal/gi, "Windows Terminal"],
    [/Ghostty/gi, "Ghostty"],
    [/Hyper/gi, "Hyper"],
    [/Terminal\.app/gi, "Terminal.app"],
  ];
  for (const [pattern, name] of terminalPatterns) {
    if (pattern.test(allBodies)) terminals.add(name);
  }

  // Editor detection
  const editorPatterns: [RegExp, string][] = [
    [/\bVS\s*Code\b/gi, "VSCode"],
    [/\bNeovim\b/gi, "Neovim"],
    [/\bVim\b/gi, "Vim"],
    [/\bZed\b/gi, "Zed"],
    [/\bCursor\b/gi, "Cursor"],
    [/\bEmacs\b/gi, "Emacs"],
    [/\bSublime/gi, "Sublime Text"],
    [/\bJetBrains\b/gi, "JetBrains"],
    [/\bIntelliJ\b/gi, "IntelliJ"],
  ];
  for (const [pattern, name] of editorPatterns) {
    if (pattern.test(allBodies)) editors.add(name);
  }

  // Plugin/MCP server detection
  const pluginPattern = /(?:mcp|plugin|server|tool)[:\s]+["']?([a-zA-Z0-9_@/-]+)/gi;
  let match;
  while ((match = pluginPattern.exec(allBodies)) !== null) {
    const name = match[1].trim();
    if (name.length > 2 && name.length < 60) plugins.add(name);
  }

  // Provider detection
  const providerPatterns: [RegExp, string][] = [
    [/\banthropic\b/gi, "anthropic"],
    [/\bopenai\b/gi, "openai"],
    [/\bgoogle\b.*(?:gemini|vertex)/gi, "google"],
    [/\bgroq\b/gi, "groq"],
    [/\bollama\b/gi, "ollama"],
    [/\bdeepseek\b/gi, "deepseek"],
    [/\bmistral\b/gi, "mistral"],
    [/\bfireworks\b/gi, "fireworks"],
    [/\btogether\b/gi, "together"],
    [/\bbedrock\b/gi, "aws-bedrock"],
    [/\bazure\b/gi, "azure"],
  ];
  for (const [pattern, name] of providerPatterns) {
    if (pattern.test(allBodies)) providers.add(name);
  }

  // Node version
  const nodeMatches = allBodies.match(/node\s*(?:v|version:?\s*)?([\d.]+)/gi) || [];
  for (const m of nodeMatches) {
    const ver = m.match(/[\d.]+/);
    if (ver) nodeVersions.add(`v${ver[0]}`);
  }

  // OpenCode version
  const ocMatches = allBodies.match(/opencode\s*(?:v|version:?\s*|@)?([\d.]+)/gi) || [];
  for (const m of ocMatches) {
    const ver = m.match(/[\d.]+/);
    if (ver) ocVersions.add(`v${ver[0]}`);
  }

  return {
    operating_systems: [...os],
    shells: [...shells],
    terminals: [...terminals],
    editors: [...editors],
    plugins_mentioned: [...plugins],
    common_providers: [...providers],
    node_versions: [...nodeVersions],
    opencode_versions: [...ocVersions],
  };
}

// --- Aggregate quality signals ---

function computeAggregateQualitySignals(
  analyses: IssueAnalysis[]
): IssueQualitySignals {
  if (analyses.length === 0) {
    return {
      ai_likelihood_score: 0,
      excessive_formatting: false,
      generic_language: false,
      no_specific_error: false,
      suspiciously_long: false,
      no_personal_context: false,
      has_stack_trace: false,
      has_reproduction_steps: false,
      has_version_info: false,
      has_config_snippet: false,
      has_screenshot: false,
      has_terminal_output: false,
    };
  }

  const avg = (fn: (a: IssueAnalysis) => number) =>
    analyses.reduce((s, a) => s + fn(a), 0) / analyses.length;
  const pct = (fn: (a: IssueAnalysis) => boolean) =>
    analyses.filter(fn).length / analyses.length;

  // Excessive formatting: lots of headings and bullets relative to content
  const avgHeadingsPerKChar = avg(
    (a) => (a.bodyLength > 0 ? (a.headingCount / a.bodyLength) * 1000 : 0)
  );
  const excessive_formatting = avgHeadingsPerKChar > 3 || avg((a) => a.emojiCount) > 3;

  // Generic AI language
  const generic_language = avg((a) => a.genericAIPhrases) > 1.5;

  // No specific error in most issues
  const no_specific_error = pct((a) => a.hasSpecificError) < 0.3;

  // Suspiciously long (avg body > 3000 chars without code blocks)
  const avgNonCodeLength = avg(
    (a) => a.bodyLength - a.codeBlockCount * 200 // rough estimate
  );
  const suspiciously_long = avgNonCodeLength > 3000;

  // No personal context (no config, no terminal output, no screenshots)
  const no_personal_context =
    pct((a) => a.hasConfigSnippet || a.hasTerminalOutput || a.hasScreenshot) <
    0.2;

  // AI likelihood score (0-1)
  let aiScore = 0;
  if (excessive_formatting) aiScore += 0.15;
  if (generic_language) aiScore += 0.25;
  if (no_specific_error) aiScore += 0.15;
  if (suspiciously_long) aiScore += 0.15;
  if (no_personal_context) aiScore += 0.1;
  // Negative signals (real user indicators)
  if (pct((a) => a.hasStackTrace) > 0.3) aiScore -= 0.15;
  if (pct((a) => a.hasTerminalOutput) > 0.4) aiScore -= 0.1;
  if (pct((a) => a.hasReproductionSteps) > 0.4) aiScore -= 0.1;
  if (pct((a) => a.hasScreenshot) > 0.2) aiScore -= 0.1;

  return {
    ai_likelihood_score: Math.max(0, Math.min(1, aiScore)),
    excessive_formatting,
    generic_language,
    no_specific_error,
    suspiciously_long,
    no_personal_context,
    has_stack_trace: pct((a) => a.hasStackTrace) > 0.3,
    has_reproduction_steps: pct((a) => a.hasReproductionSteps) > 0.3,
    has_version_info: pct((a) => a.hasVersionInfo) > 0.3,
    has_config_snippet: pct((a) => a.hasConfigSnippet) > 0.2,
    has_screenshot: pct((a) => a.hasScreenshot) > 0.1,
    has_terminal_output: pct((a) => a.hasTerminalOutput) > 0.3,
  };
}

// --- Trust level computation ---

function computeTrustLevel(
  stats: UserRepoStats,
  karmaScore: number,
  profile: UserProfileData
): string {
  // Core: merged PRs, or long-time high-karma contributor
  if (stats.merged_prs >= 3 || karmaScore >= 50) return "core";
  if (stats.merged_prs > 0 && karmaScore >= 20) return "core";

  // Regular: decent history with positive karma
  if (stats.total_issues >= 10 && karmaScore >= 10) return "regular";
  if (stats.total_prs >= 5 && stats.pr_merge_rate > 0.5) return "regular";

  // Occasional: some history
  if (stats.total_issues >= 2 && karmaScore >= 0) return "occasional";
  if (stats.total_prs >= 1) return "occasional";

  return "new";
}

// --- Auto-flag computation ---

function computeAutoFlags(
  stats: UserRepoStats,
  quality: IssueQualitySignals,
  profile: UserProfileData
): string[] {
  const flags: string[] = [];

  // High AI likelihood
  if (quality.ai_likelihood_score >= 0.5) {
    flags.push("likely-ai-generated");
  }

  // Burst filer (5+ issues in 30 days with low quality)
  if (stats.issue_velocity_30d >= 5 && quality.no_specific_error) {
    flags.push("burst-filer");
  }

  // New account + immediate issues (potential spam/noise)
  if (
    profile.account_age_days < 30 &&
    profile.days_before_first_interaction !== null &&
    profile.days_before_first_interaction < 7
  ) {
    flags.push("new-account");
  }

  // PR spammer (many PRs, low merge rate)
  if (stats.total_prs >= 5 && stats.pr_merge_rate < 0.2) {
    flags.push("low-pr-quality");
  }

  // Ghost (files issues, never responds)
  if (
    stats.total_issues >= 3 &&
    stats.avg_response_time_hours === null
  ) {
    flags.push("unresponsive");
  }

  // High quality contributor
  if (
    stats.pr_merge_rate > 0.7 &&
    stats.merged_prs >= 2 &&
    quality.has_reproduction_steps
  ) {
    flags.push("high-quality-contributor");
  }

  // Provides good reports
  if (
    stats.issues_with_reproduction_steps > stats.total_issues * 0.6 &&
    stats.total_issues >= 3
  ) {
    flags.push("good-reporter");
  }

  return flags;
}

// --- Pagination helper ---

async function fetchAllPages<T>(
  fetcher: (page: number) => Promise<T[]>,
  maxPages = 5
): Promise<T[]> {
  const results: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await fetcher(page);
    results.push(...data);
    if (data.length < 100) break; // Last page
  }
  return results;
}
