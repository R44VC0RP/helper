export type IssueType =
  | "bug"
  | "feature"
  | "question"
  | "config-error"
  | "documentation"
  | "duplicate";

export type Severity = "critical" | "high" | "medium" | "low";

export type RecommendedAction =
  | "confirm-bug"
  | "needs-info"
  | "duplicate"
  | "answer-question"
  | "valid-feature"
  | "not-a-bug"
  | "wontfix"
  | "investigate";

export interface TriageResult {
  // Quick context — 2-3 sentences max for Ryan to get up to speed
  tldr: string;

  // Classification
  type: IssueType;
  severity: Severity;
  confidence: number;

  // What's going on — plain English explanation
  explanation: string;

  // Related issues found
  related_issues: RelatedIssue[];

  // Related PRs found
  related_prs: RelatedPR[];

  // Code references — specific files and line numbers involved
  code_references: CodeReference[];

  // Recommendation
  recommended_action: RecommendedAction;
  recommendation_reason: string;

  // Draft comment ready to post on the issue (markdown)
  draft_comment: string;

  // Whether this might be caused by a recent release
  possibly_recent_regression: boolean;

  // Whether this is user-specific (their config, OS, plugin, etc.)
  is_user_specific: boolean;

  // Whether this issue is primarily about UI/UX (design, layout, visual bugs, usability)
  is_ui_ux_related: boolean;

  // Component/area of the codebase affected
  component: string;

  // Suggested labels for the issue
  suggested_labels: string[];
}

export interface RelatedIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  relationship: "duplicate" | "related" | "similar";
  note: string;
}

export interface RelatedPR {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  relevance: string;
}

export interface CodeReference {
  file: string;
  line?: number;
  description: string;
}

// Legacy compat — the old shape used by some parts of the codebase
export interface TriageClassification {
  type: IssueType;
  severity: Severity;
  is_user_specific: boolean;
  component: string;
  suggested_labels: string[];
}

export interface UserProfile {
  username: string;
  github_profile: {
    name: string | null;
    bio: string | null;
    company: string | null;
    public_repos: number;
    followers: number;
    created_at: string;
  };
  repo_stats: {
    total_prs: number;
    merged_prs: number;
    total_issues: number;
    closed_issues: number;
  };
  quality_signals: {
    pr_merge_rate: number;
    avg_issue_detail: "high" | "medium" | "low";
    uses_templates: boolean;
  };
  trust_level: "new" | "occasional" | "regular" | "core";
  notes: string;
}
