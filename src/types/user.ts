export type TrustLevel = "new" | "occasional" | "regular" | "core";

export type NoteType = "observation" | "warning" | "commendation" | "system";

// --- Structured profile data stored in users.profile_data jsonb ---

export interface UserProfileData {
  name: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  public_repos: number;
  followers: number;
  following: number;
  account_created_at: string;
  account_age_days: number;
  // Time between account creation and first interaction with opencode
  days_before_first_interaction: number | null;
}

// --- Structured repo stats stored in users.repo_stats jsonb ---

export interface UserRepoStats {
  // Issues
  total_issues: number;
  open_issues: number;
  closed_issues: number;

  // PRs
  total_prs: number;
  merged_prs: number;
  closed_prs: number; // closed without merge
  open_prs: number;
  pr_merge_rate: number; // merged / total (0-1)

  // PR size breakdown
  prs_under_100_loc: number;
  prs_100_to_500_loc: number;
  prs_over_500_loc: number;
  avg_pr_additions: number;
  avg_pr_deletions: number;
  avg_pr_review_cycles: number; // average review comments per PR

  // Issue quality
  avg_issue_length: number; // average character count of issue body
  avg_issue_code_blocks: number; // average number of code blocks per issue
  issues_with_reproduction_steps: number;
  issues_with_version_info: number;
  issues_with_template_filled: number;

  // Behavioral
  issue_velocity_30d: number; // issues filed in last 30 days
  avg_response_time_hours: number | null; // avg time to respond when maintainer asks a question
  self_closed_issues: number; // issues they opened then closed themselves
  self_closed_prs: number;

  // First interaction
  first_issue_date: string | null;
  first_pr_date: string | null;
  last_issue_date: string | null;
  last_pr_date: string | null;
}

// --- Environment fingerprint extracted from past issues ---

export interface UserEnvironment {
  operating_systems: string[]; // e.g. ["macOS 15.2", "Ubuntu 24.04"]
  shells: string[]; // e.g. ["zsh", "bash", "fish"]
  terminals: string[]; // e.g. ["iTerm2", "Alacritty", "Windows Terminal"]
  editors: string[]; // e.g. ["VSCode", "Neovim", "Zed"]
  plugins_mentioned: string[]; // MCP servers, plugins, custom tools
  common_providers: string[]; // AI providers they use
  node_versions: string[];
  opencode_versions: string[];
}

// --- AI-detection / quality signals ---

export interface IssueQualitySignals {
  // Heuristic scores (0-1, higher = more suspicious of AI)
  ai_likelihood_score: number;
  // Specific flags
  excessive_formatting: boolean; // lots of headers, bullets, emojis for simple issues
  generic_language: boolean; // phrases like "I'd be happy to...", "delighted"
  no_specific_error: boolean; // describes a problem but no actual error message/log
  suspiciously_long: boolean; // very long issue for a simple problem
  no_personal_context: boolean; // no mention of their specific setup, just generic description
  // Positive signals
  has_stack_trace: boolean;
  has_reproduction_steps: boolean;
  has_version_info: boolean;
  has_config_snippet: boolean;
  has_screenshot: boolean;
  has_terminal_output: boolean;
}

export interface UserRecord {
  id: number;
  githubId: number;
  githubLogin: string;
  githubType: string;
  authorAssociation: string | null;
  profileData: UserProfileData | null;
  repoStats: UserRepoStats | null;
  environment: UserEnvironment | null;
  qualitySignals: IssueQualitySignals | null;
  karmaScore: number;
  trustLevel: TrustLevel;
  flags: string[];
  lastIndexedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
