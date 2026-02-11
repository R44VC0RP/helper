import { Octokit } from "@octokit/rest";
import { getEnv } from "../config";

let _octokit: Octokit | null = null;

export function getOctokit(): Octokit {
  if (!_octokit) {
    _octokit = new Octokit({
      auth: getEnv().GITHUB_TOKEN,
      log: {
        debug: () => {},
        info: () => {},
        warn: (msg: string) => {
          // Suppress noisy deprecation warnings for search API
          if (msg.includes("issuesAndPullRequests() is deprecated")) return;
          console.warn(msg);
        },
        error: console.error,
      },
    });
  }
  return _octokit;
}

export function getRepoParams() {
  const env = getEnv();
  return { owner: env.GITHUB_REPO_OWNER, repo: env.GITHUB_REPO_NAME };
}
