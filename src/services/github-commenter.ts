import { getOctokit, getRepoParams } from "../github/client";

/**
 * Posts a comment on a GitHub issue (only called after approval).
 */
export async function postComment(
  issueNumber: number,
  body: string
): Promise<void> {
  const octokit = getOctokit();
  const { owner, repo } = getRepoParams();

  await octokit.issues.createComment({
    owner,
    repo,
    issue_number: issueNumber,
    body,
  });

  console.log(`[github-commenter] Posted comment on #${issueNumber}`);
}

/**
 * Adds labels to a GitHub issue (only called after approval).
 */
export async function addLabels(
  issueNumber: number,
  labels: string[]
): Promise<void> {
  const octokit = getOctokit();
  const { owner, repo } = getRepoParams();

  await octokit.issues.addLabels({
    owner,
    repo,
    issue_number: issueNumber,
    labels,
  });

  console.log(`[github-commenter] Added labels [${labels.join(", ")}] to #${issueNumber}`);
}
