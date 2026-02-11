import { runInSandbox } from "../services/sandbox";
import type { TriageResult } from "../types/triage";
import type { ReleaseContext } from "../services/release-monitor";

export interface TriageInput {
  issue: {
    number: number;
    title: string;
    body: string | null;
    labels: string[];
    author_association: string;
    html_url: string;
    created_at: string;
  };
  user: {
    login: string;
    karma_score: number;
    trust_level: string;
    flags: string[];
    profile_data: Record<string, unknown> | null;
    repo_stats: Record<string, unknown> | null;
    environment: Record<string, unknown> | null;
    quality_signals: Record<string, unknown> | null;
  };
  releaseContext?: ReleaseContext;
}

/**
 * Runs the triage agent in a Daytona sandbox.
 * Clones the opencode repo, configures agents, and runs opencode with the issue context.
 * Returns structured triage result.
 */
export async function runTriage(input: TriageInput): Promise<TriageResult> {
  console.log(`[run-triage] Starting sandbox triage for #${input.issue.number}`);

  const result = await runInSandbox(input);

  console.log(`[run-triage] Sandbox returned result for #${input.issue.number}`);
  return result;
}
