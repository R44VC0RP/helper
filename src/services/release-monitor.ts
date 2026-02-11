import { getOctokit, getRepoParams } from "../github/client";
import { getConfigValue } from "./config-store";

export interface ReleaseContext {
  tag: string;
  publishedAt: string;
  body: string;
  compareUrl: string;
  commitDiff: string;
  hoursAgo: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

let _cache: { data: ReleaseContext | null; fetchedAt: number } | null = null;

/**
 * Checks whether we're inside a post-release monitoring window.
 * Returns release context if the latest release was published within
 * the configurable window, or null otherwise.
 *
 * Results are cached for 5 minutes to avoid hammering the GitHub API
 * when multiple issues arrive in quick succession.
 */
export async function checkPostReleaseWindow(): Promise<ReleaseContext | null> {
  if (_cache && Date.now() - _cache.fetchedAt < CACHE_TTL_MS) {
    return _cache.data;
  }

  try {
    const result = await fetchReleaseContext();
    _cache = { data: result, fetchedAt: Date.now() };
    return result;
  } catch (err) {
    console.error(
      `[release-monitor] Failed to check releases: ${err instanceof Error ? err.message : err}`,
    );
    // On failure, cache null for TTL so we don't hammer the API
    _cache = { data: null, fetchedAt: Date.now() };
    return null;
  }
}

async function fetchReleaseContext(): Promise<ReleaseContext | null> {
  const octokit = getOctokit();
  const repo = getRepoParams();
  const windowHours = await getConfigValue("post_release_window_hours", 4);

  // Fetch last 2 releases to build a compare URL
  const { data: releases } = await octokit.rest.repos.listReleases({
    ...repo,
    per_page: 2,
  });

  if (releases.length === 0) return null;

  const latest = releases[0];
  if (!latest.published_at) return null;

  const publishedAt = new Date(latest.published_at);
  const hoursAgo = (Date.now() - publishedAt.getTime()) / (1000 * 60 * 60);

  if (hoursAgo > windowHours) return null;

  // Build compare URL + commit diff between last two releases
  let compareUrl = "";
  let commitDiff = "";

  if (releases.length >= 2) {
    const previous = releases[1];
    compareUrl = `https://github.com/${repo.owner}/${repo.repo}/compare/${previous.tag_name}...${latest.tag_name}`;

    try {
      const { data: comparison } = await octokit.rest.repos.compareCommits({
        ...repo,
        base: previous.tag_name,
        head: latest.tag_name,
      });
      commitDiff = comparison.commits
        .map((c) => `- ${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}`)
        .join("\n");
    } catch (err) {
      console.warn(
        `[release-monitor] Failed to fetch commit diff: ${err instanceof Error ? err.message : err}`,
      );
      commitDiff = "(unable to fetch commit diff)";
    }
  }

  console.log(
    `[release-monitor] Post-release mode active: ${latest.tag_name} released ${hoursAgo.toFixed(1)}h ago`,
  );

  return {
    tag: latest.tag_name,
    publishedAt: latest.published_at,
    body: latest.body || "",
    compareUrl,
    commitDiff,
    hoursAgo: Math.round(hoursAgo * 10) / 10,
  };
}

/**
 * Clears the cached release data. Useful for testing.
 */
export function clearReleaseCache(): void {
  _cache = null;
}
