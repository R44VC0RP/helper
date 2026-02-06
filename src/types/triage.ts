export interface TriageClassification {
  type:
    | "bug"
    | "feature"
    | "question"
    | "config-error"
    | "documentation"
    | "duplicate";
  severity: "critical" | "high" | "medium" | "low";
  is_user_specific: boolean;
  component: string;
  suggested_labels: string[];
}

export interface TriageDuplicate {
  issue_number: number;
  title: string;
  similarity: "high" | "medium" | "low";
  reason: string;
}

export interface TriageRelatedPR {
  pr_number: number;
  title: string;
  relevance: string;
}

export interface TriageResult {
  classification: TriageClassification;
  duplicates: TriageDuplicate[];
  related_prs: TriageRelatedPR[];
  affected_files: string[];
  summary: string;
  recommended_action: string;
  confidence: number;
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
