import { useState } from 'react';

const BASE_URL = window.location.origin;

function CodeBlock({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="docs-code-block">
      <button
        className="docs-copy-btn"
        onClick={() => {
          navigator.clipboard.writeText(children.trim());
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
      <pre><code>{children.trim()}</code></pre>
    </div>
  );
}

function Endpoint({ method, path, description, children }: {
  method: string;
  path: string;
  description: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="docs-endpoint">
      <div className="docs-endpoint-header" onClick={() => setOpen(!open)}>
        <div className="docs-endpoint-title">
          <span className={`docs-method docs-method-${method.toLowerCase()}`}>{method}</span>
          <code className="docs-path">{path}</code>
        </div>
        <span className="docs-endpoint-desc">{description}</span>
        <span className="docs-chevron">{open ? '−' : '+'}</span>
      </div>
      {open && <div className="docs-endpoint-body">{children}</div>}
    </div>
  );
}

export default function Docs() {
  return (
    <div className="page-container">
      <div className="page-header">
        <h2>API Documentation</h2>
        <p>Contributor Score API reference</p>
      </div>

      <div className="docs-section mb-24">
        <h3 className="docs-h3">Overview</h3>
        <p className="docs-text">
          The Contributor Score API evaluates GitHub users based on their actual contributions
          — merged PRs, commit activity, code reviews, and global reputation — rather than issue filing behavior.
          Scores are computed in real-time from the GitHub API and can optionally be stored in the database.
        </p>
        <div className="docs-info-card mb-16">
          <strong>Base URL:</strong> <code>{BASE_URL}/api/score</code>
        </div>
      </div>

      <div className="docs-section mb-24">
        <h3 className="docs-h3">Scoring Model</h3>
        <div className="table-container mb-16">
          <table>
            <thead>
              <tr>
                <th>Component</th>
                <th>Max Points</th>
                <th>What It Measures</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>repo_pr_score</strong></td>
                <td>200+</td>
                <td>In-repo merged PRs (12 pts each), open PRs (3 pts), merge rate bonus, LOC volume</td>
              </tr>
              <tr>
                <td><strong>repo_review_score</strong></td>
                <td>30</td>
                <td>PR reviews performed in the repo (5 pts each)</td>
              </tr>
              <tr>
                <td><strong>global_reputation_score</strong></td>
                <td>40</td>
                <td>Followers, public repos, account age, breadth of contributions (logarithmic)</td>
              </tr>
              <tr>
                <td><strong>global_pr_score</strong></td>
                <td>30</td>
                <td>Total merged PRs across all repos, global merge rate (logarithmic)</td>
              </tr>
              <tr>
                <td><strong>global_commit_score</strong></td>
                <td>20</td>
                <td>Commits and PRs in the last year (logarithmic)</td>
              </tr>
              <tr>
                <td><strong>issue_quality_bonus</strong></td>
                <td>10</td>
                <td>Bonus for users who file issues AND contribute code</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="docs-grid mb-16">
          <div className="docs-mini-card">
            <h4>Grades</h4>
            <div className="docs-grade-list">
              <span className="docs-grade grade-s">S</span> 150+ points<br/>
              <span className="docs-grade grade-a">A</span> 80–149<br/>
              <span className="docs-grade grade-b">B</span> 40–79<br/>
              <span className="docs-grade grade-c">C</span> 15–39<br/>
              <span className="docs-grade grade-d">D</span> &lt; 15
            </div>
          </div>
          <div className="docs-mini-card">
            <h4>Trust Levels</h4>
            <div className="docs-grade-list">
              <strong>core</strong> — score &ge; 100 or 5+ merged PRs<br/>
              <strong>regular</strong> — score &ge; 40 or 2+ merged PRs<br/>
              <strong>occasional</strong> — score &ge; 10 or 1+ PR<br/>
              <strong>new</strong> — default
            </div>
          </div>
          <div className="docs-mini-card">
            <h4>Flags</h4>
            <div className="docs-grade-list">
              <code>prolific-contributor</code> 5+ merged PRs<br/>
              <code>high-merge-rate</code> &ge; 90% merge rate<br/>
              <code>notable-developer</code> 100+ followers<br/>
              <code>very-active</code> 500+ commits/yr<br/>
              <code>broad-contributor</code> 10+ repos<br/>
              <code>issue-only</code> no PRs, only issues
            </div>
          </div>
        </div>
      </div>

      <div className="docs-section mb-24">
        <h3 className="docs-h3">Endpoints</h3>

        <Endpoint method="GET" path="/api/score/:login" description="Compute contributor score for a GitHub user">
          <p className="docs-text mb-8">
            Fetches the user's PR history, global profile, and contribution stats from GitHub,
            computes a score, and returns the full breakdown. If the user exists in the database,
            their stored score is also updated.
          </p>
          <h4 className="docs-h4">Parameters</h4>
          <div className="table-container mb-16">
            <table>
              <thead><tr><th>Param</th><th>Type</th><th>Description</th></tr></thead>
              <tbody>
                <tr><td><code>:login</code></td><td>path</td><td>GitHub username</td></tr>
                <tr><td><code>repo</code></td><td>query (optional)</td><td>Score against a different repo, e.g. <code>?repo=vercel/next.js</code></td></tr>
              </tbody>
            </table>
          </div>
          <h4 className="docs-h4">Example</h4>
          <CodeBlock>{`curl ${BASE_URL}/api/score/kitlangton`}</CodeBlock>
          <h4 className="docs-h4">Response</h4>
          <CodeBlock>{`{
  "login": "kitlangton",
  "computed_at": "2026-02-07T00:34:36.398Z",
  "total_score": 264,
  "trust_level": "core",
  "grade": "S",
  "breakdown": {
    "repo_pr_score": 159,
    "repo_review_score": 5,
    "global_reputation_score": 40,
    "global_pr_score": 30,
    "global_commit_score": 20,
    "issue_quality_bonus": 10
  },
  "repo_contributions": {
    "total_prs": 15,
    "merged_prs": 11,
    "open_prs": 4,
    "rejected_prs": 0,
    "merge_rate": 1,
    "pr_reviews": 1,
    "total_issues": 13,
    "prs": [ ... ]
  },
  "global_profile": {
    "public_repos": 332,
    "followers": 830,
    "account_age_days": 4285,
    "total_prs_all_repos": 556,
    "total_merged_all_repos": 355,
    "global_merge_rate": 0.64,
    "commits_last_year": 936,
    "prs_last_year": 173,
    "reviews_last_year": 9,
    "repos_contributed_to": 22
  },
  "flags": [
    "prolific-contributor",
    "high-merge-rate",
    "notable-developer",
    "very-active",
    "broad-contributor"
  ]
}`}</CodeBlock>
        </Endpoint>

        <Endpoint method="POST" path="/api/score/:login/refresh" description="Recompute and store a user's score">
          <p className="docs-text mb-8">
            Same computation as GET, but explicitly signals "recompute and persist."
            Useful for cron jobs or webhook handlers.
          </p>
          <h4 className="docs-h4">Example</h4>
          <CodeBlock>{`curl -X POST ${BASE_URL}/api/score/kitlangton/refresh`}</CodeBlock>
          <h4 className="docs-h4">Response</h4>
          <CodeBlock>{`{
  "ok": true,
  "score": { ... }  // Same shape as GET response
}`}</CodeBlock>
        </Endpoint>

        <Endpoint method="POST" path="/api/score/batch" description="Score multiple users at once">
          <p className="docs-text mb-8">
            Accepts an array of logins and returns a summary for each. Useful for
            refreshing all known users or comparing a cohort.
          </p>
          <h4 className="docs-h4">Request Body</h4>
          <CodeBlock>{`{
  "logins": ["kitlangton", "maharshi365", "jfortez"]
}`}</CodeBlock>
          <h4 className="docs-h4">Example</h4>
          <CodeBlock>{`curl -X POST ${BASE_URL}/api/score/batch \\
  -H "Content-Type: application/json" \\
  -d '{"logins": ["kitlangton", "maharshi365"]}'`}</CodeBlock>
          <h4 className="docs-h4">Response</h4>
          <CodeBlock>{`{
  "results": {
    "kitlangton": { "score": 264, "grade": "S", "trust_level": "core" },
    "maharshi365": { "score": 121, "grade": "A", "trust_level": "core" }
  }
}`}</CodeBlock>
        </Endpoint>
      </div>

      <div className="docs-section mb-24">
        <h3 className="docs-h3">Internal Usage</h3>
        <p className="docs-text mb-8">
          The scoring service can be imported directly in backend code without going through HTTP:
        </p>
        <CodeBlock>{`import { computeContributorScore } from "./services/contributor-score";

const score = await computeContributorScore("kitlangton");
console.log(score.total_score);  // 264
console.log(score.grade);        // "S"
console.log(score.trust_level);  // "core"

// Score against a different repo
const score2 = await computeContributorScore("kitlangton", {
  owner: "vercel",
  repo: "next.js",
});`}</CodeBlock>
      </div>

      <div className="docs-section">
        <h3 className="docs-h3">Error Handling</h3>
        <p className="docs-text mb-8">
          If GitHub API calls fail (rate limits, invalid user, network errors), the endpoint returns a 500 with an error message:
        </p>
        <CodeBlock>{`{
  "error": "Failed to compute score: HttpError: Not Found"
}`}</CodeBlock>
        <p className="docs-text">
          For batch requests, individual failures are reported per-user while successful scores are still returned.
        </p>
      </div>
    </div>
  );
}
