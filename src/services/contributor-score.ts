/**
 * Contributor Score Service
 *
 * Standalone scoring API that evaluates a GitHub user's reputation
 * based on contributions (PRs, commits, reviews) rather than issues.
 *
 * Can be used internally by the triage pipeline or called directly
 * via the /api/score endpoints.
 */

import { Octokit } from "@octokit/rest";
import { getOctokit, getRepoParams } from "../github/client";

// --- Types ---

export interface ContributorScore {
  login: string;
  computed_at: string;

  // Final scores
  total_score: number;
  trust_level: "core" | "regular" | "occasional" | "new";
  grade: "S" | "A" | "B" | "C" | "D";

  // Score breakdown
  breakdown: ScoreBreakdown;

  // Raw data used for scoring
  repo_contributions: RepoContributions;
  global_profile: GlobalProfile;

  // Flags
  flags: string[];
}

export interface ScoreBreakdown {
  repo_pr_score: number;        // In-repo merged PRs, open PRs, merge rate
  repo_review_score: number;    // In-repo PR reviews
  global_reputation_score: number; // Followers, public repos, account age
  global_pr_score: number;      // PRs across all repos
  global_commit_score: number;  // Commits across all repos (last year)
  issue_quality_bonus: number;  // Bonus for good issue reporting (not penalty)
}

export interface RepoContributions {
  total_prs: number;
  merged_prs: number;
  open_prs: number;
  rejected_prs: number;
  merge_rate: number;
  pr_reviews: number;
  total_issues: number;
  prs: PRDetail[];
}

export interface PRDetail {
  number: number;
  title: string;
  state: string;
  merged: boolean;
  additions: number;
  deletions: number;
  created_at: string;
}

export interface GlobalProfile {
  public_repos: number;
  followers: number;
  following: number;
  account_age_days: number;
  total_prs_all_repos: number;
  total_merged_all_repos: number;
  global_merge_rate: number;
  // Last year contributions (from GraphQL)
  commits_last_year: number;
  prs_last_year: number;
  reviews_last_year: number;
  repos_contributed_to: number;
}

// --- Main scoring function ---

/**
 * Compute a contributor score for a GitHub user.
 * This is the primary entry point — can be called from the API or internally.
 *
 * @param login - GitHub username
 * @param options - Optional overrides (e.g. custom octokit, custom repo)
 */
export async function computeContributorScore(
  login: string,
  options?: {
    octokit?: Octokit;
    owner?: string;
    repo?: string;
  },
): Promise<ContributorScore> {
  const octokit = options?.octokit ?? getOctokit();
  const { owner, repo } = options?.owner && options?.repo
    ? { owner: options.owner, repo: options.repo }
    : getRepoParams();

  console.log(`[contributor-score] Computing score for ${login} in ${owner}/${repo}`);

  // Fetch all data in parallel
  const [repoContributions, globalProfile] = await Promise.all([
    fetchRepoContributions(octokit, owner, repo, login),
    fetchGlobalProfile(octokit, login),
  ]);

  // Compute score breakdown
  const breakdown = computeBreakdown(repoContributions, globalProfile);

  // Total score
  const total_score = Math.round(
    breakdown.repo_pr_score +
    breakdown.repo_review_score +
    breakdown.global_reputation_score +
    breakdown.global_pr_score +
    breakdown.global_commit_score +
    breakdown.issue_quality_bonus,
  );

  // Derive trust level and grade
  const trust_level = deriveTrustLevel(total_score, repoContributions);
  const grade = deriveGrade(total_score);

  // Compute flags
  const flags = computeFlags(repoContributions, globalProfile, total_score);

  const result: ContributorScore = {
    login,
    computed_at: new Date().toISOString(),
    total_score,
    trust_level,
    grade,
    breakdown,
    repo_contributions: repoContributions,
    global_profile: globalProfile,
    flags,
  };

  console.log(
    `[contributor-score] ${login}: score=${total_score}, grade=${grade}, trust=${trust_level}, flags=[${flags.join(", ")}]`,
  );

  return result;
}

// --- Data fetching ---

async function fetchRepoContributions(
  octokit: Octokit,
  owner: string,
  repo: string,
  login: string,
): Promise<RepoContributions> {
  // Fetch PRs by this user in the repo
  const { data: searchResult } = await octokit.search.issuesAndPullRequests({
    q: `author:${login} type:pr repo:${owner}/${repo}`,
    per_page: 100,
    sort: "created",
    order: "desc",
  });

  // Fetch PR details (additions/deletions) for up to 30 PRs
  const prDetails: PRDetail[] = [];
  for (const item of searchResult.items.slice(0, 30)) {
    try {
      const { data: pr } = await octokit.pulls.get({
        owner,
        repo,
        pull_number: item.number,
      });
      prDetails.push({
        number: pr.number,
        title: pr.title,
        state: pr.state,
        merged: pr.merged,
        additions: pr.additions,
        deletions: pr.deletions,
        created_at: pr.created_at,
      });
    } catch {
      prDetails.push({
        number: item.number,
        title: item.title,
        state: item.state,
        merged: !!item.pull_request?.merged_at,
        additions: 0,
        deletions: 0,
        created_at: item.created_at,
      });
    }
  }

  const merged = prDetails.filter((pr) => pr.merged);
  const open = prDetails.filter((pr) => pr.state === "open");
  const rejected = prDetails.filter((pr) => pr.state === "closed" && !pr.merged);

  // Fetch PR reviews by this user (reviewer, not author)
  let prReviews = 0;
  try {
    const { data: reviewSearch } = await octokit.search.issuesAndPullRequests({
      q: `reviewed-by:${login} type:pr repo:${owner}/${repo}`,
      per_page: 1,
    });
    prReviews = reviewSearch.total_count;
  } catch {
    // reviewed-by search can fail, non-fatal
  }

  // Issue count
  let totalIssues = 0;
  try {
    const { data: issueSearch } = await octokit.search.issuesAndPullRequests({
      q: `author:${login} type:issue repo:${owner}/${repo}`,
      per_page: 1,
    });
    totalIssues = issueSearch.total_count;
  } catch {
    // non-fatal
  }

  return {
    total_prs: searchResult.total_count,
    merged_prs: merged.length,
    open_prs: open.length,
    rejected_prs: rejected.length,
    merge_rate: prDetails.length > 0
      ? merged.length / prDetails.filter((p) => p.state === "closed").length || 0
      : 0,
    pr_reviews: prReviews,
    total_issues: totalIssues,
    prs: prDetails,
  };
}

async function fetchGlobalProfile(
  octokit: Octokit,
  login: string,
): Promise<GlobalProfile> {
  // Profile
  const { data: profile } = await octokit.users.getByUsername({ username: login });

  const accountAgeDays = Math.floor(
    (Date.now() - new Date(profile.created_at).getTime()) / (1000 * 60 * 60 * 24),
  );

  // Global PR counts (search API)
  let totalPRs = 0;
  let totalMerged = 0;
  try {
    const [allPRs, mergedPRs] = await Promise.all([
      octokit.search.issuesAndPullRequests({
        q: `author:${login} type:pr`,
        per_page: 1,
      }),
      octokit.search.issuesAndPullRequests({
        q: `author:${login} type:pr is:merged`,
        per_page: 1,
      }),
    ]);
    totalPRs = allPRs.data.total_count;
    totalMerged = mergedPRs.data.total_count;
  } catch {
    // non-fatal
  }

  // Contribution stats (GraphQL)
  let commits = 0;
  let prsLastYear = 0;
  let reviews = 0;
  let reposContributed = 0;
  try {
    const gqlResult = await octokit.graphql<{
      user: {
        contributionsCollection: {
          totalCommitContributions: number;
          totalPullRequestContributions: number;
          totalPullRequestReviewContributions: number;
          totalRepositoriesWithContributedCommits: number;
        };
      };
    }>(`{
      user(login: "${login}") {
        contributionsCollection {
          totalCommitContributions
          totalPullRequestContributions
          totalPullRequestReviewContributions
          totalRepositoriesWithContributedCommits
        }
      }
    }`);
    commits = gqlResult.user.contributionsCollection.totalCommitContributions;
    prsLastYear = gqlResult.user.contributionsCollection.totalPullRequestContributions;
    reviews = gqlResult.user.contributionsCollection.totalPullRequestReviewContributions;
    reposContributed = gqlResult.user.contributionsCollection.totalRepositoriesWithContributedCommits;
  } catch {
    // GraphQL can fail for bots or restricted profiles
  }

  return {
    public_repos: profile.public_repos ?? 0,
    followers: profile.followers ?? 0,
    following: profile.following ?? 0,
    account_age_days: accountAgeDays,
    total_prs_all_repos: totalPRs,
    total_merged_all_repos: totalMerged,
    global_merge_rate: totalPRs > 0 ? totalMerged / totalPRs : 0,
    commits_last_year: commits,
    prs_last_year: prsLastYear,
    reviews_last_year: reviews,
    repos_contributed_to: reposContributed,
  };
}

// --- Scoring logic ---

function computeBreakdown(
  repo: RepoContributions,
  global: GlobalProfile,
): ScoreBreakdown {
  // 1. In-repo PR score (0-100)
  //    Merged PRs are the strongest signal
  let repoPR = 0;
  repoPR += repo.merged_prs * 12;     // 12 pts per merged PR
  repoPR += repo.open_prs * 3;        // 3 pts per active open PR
  repoPR -= repo.rejected_prs * 2;    // -2 per rejected (mild)
  // Merge rate bonus for consistent contributors
  if (repo.total_prs >= 3 && repo.merge_rate >= 0.8) repoPR += 15;
  // Code volume bonus (from PR details)
  const totalLOC = repo.prs
    .filter((p) => p.merged)
    .reduce((s, p) => s + p.additions + p.deletions, 0);
  if (totalLOC > 1000) repoPR += 10;
  if (totalLOC > 5000) repoPR += 10;

  // 2. In-repo review score (0-30)
  const repoReview = Math.min(30, repo.pr_reviews * 5);

  // 3. Global reputation (0-40, logarithmic)
  let globalRep = 0;
  globalRep += Math.min(15, Math.log2(global.followers + 1) * 2);
  globalRep += Math.min(10, Math.log2(global.public_repos + 1) * 1.5);
  // Account age bonus (caps at 5 years)
  globalRep += Math.min(10, (global.account_age_days / 365) * 2);
  // Repos contributed to (breadth)
  globalRep += Math.min(5, Math.log2(global.repos_contributed_to + 1) * 1.5);

  // 4. Global PR score (0-30, logarithmic)
  let globalPR = 0;
  globalPR += Math.min(15, Math.log2(global.total_merged_all_repos + 1) * 2);
  if (global.global_merge_rate >= 0.6) globalPR += 5;
  if (global.total_prs_all_repos >= 100) globalPR += 5;
  if (global.total_prs_all_repos >= 500) globalPR += 5;

  // 5. Global commit score (0-20, logarithmic on last year)
  let globalCommit = 0;
  globalCommit += Math.min(15, Math.log2(global.commits_last_year + 1) * 1.5);
  globalCommit += Math.min(5, Math.log2(global.prs_last_year + 1) * 1.5);

  // 6. Issue quality bonus (0-10) — positive only, never punitive
  //    We reward users who file issues AND contribute code
  let issueBonus = 0;
  if (repo.total_issues > 0 && repo.merged_prs > 0) {
    issueBonus += 5; // They file issues AND contribute code
  }
  if (repo.total_issues >= 5 && repo.merged_prs >= 3) {
    issueBonus += 5; // Very active contributor who also reports bugs
  }

  return {
    repo_pr_score: Math.round(Math.max(0, repoPR)),
    repo_review_score: Math.round(repoReview),
    global_reputation_score: Math.round(globalRep),
    global_pr_score: Math.round(globalPR),
    global_commit_score: Math.round(globalCommit),
    issue_quality_bonus: Math.round(issueBonus),
  };
}

// --- Trust level ---

function deriveTrustLevel(
  score: number,
  repo: RepoContributions,
): "core" | "regular" | "occasional" | "new" {
  // Core: high score OR significant merged PRs in repo
  if (score >= 100 || repo.merged_prs >= 5) return "core";
  if (score >= 80 && repo.merged_prs >= 3) return "core";

  // Regular: meaningful contributions
  if (score >= 40 || repo.merged_prs >= 2) return "regular";
  if (score >= 30 && repo.total_prs >= 1) return "regular";

  // Occasional: some activity
  if (score >= 10 || repo.total_prs >= 1) return "occasional";

  return "new";
}

// --- Grade (S/A/B/C/D) ---

function deriveGrade(score: number): "S" | "A" | "B" | "C" | "D" {
  if (score >= 150) return "S";
  if (score >= 80) return "A";
  if (score >= 40) return "B";
  if (score >= 15) return "C";
  return "D";
}

// --- Flags ---

function computeFlags(
  repo: RepoContributions,
  global: GlobalProfile,
  score: number,
): string[] {
  const flags: string[] = [];

  // Positive flags
  if (repo.merged_prs >= 5) flags.push("prolific-contributor");
  if (repo.merge_rate >= 0.9 && repo.total_prs >= 3) flags.push("high-merge-rate");
  if (global.followers >= 100) flags.push("notable-developer");
  if (global.commits_last_year >= 500) flags.push("very-active");
  if (global.repos_contributed_to >= 10) flags.push("broad-contributor");
  if (repo.pr_reviews >= 5) flags.push("active-reviewer");

  // Neutral/info flags
  if (global.account_age_days < 90) flags.push("new-account");
  if (repo.total_prs === 0 && repo.total_issues > 0) flags.push("issue-only");

  // Caution flags (not punitive — just informational)
  if (repo.rejected_prs >= 3 && repo.merge_rate < 0.3) flags.push("low-merge-rate");

  return flags;
}
