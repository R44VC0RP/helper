import { tool } from "@opencode-ai/plugin";
import * as fs from "fs";

export default tool({
  description:
    "Write the triage result to /tmp/triage-result.json. You MUST call this as your final action with the complete triage analysis.",
  args: {
    tldr: tool.schema.string().describe("2-3 sentence TL;DR for the maintainer"),
    type: tool.schema.enum(["bug", "feature", "question", "config-error", "documentation", "duplicate"]),
    severity: tool.schema.enum(["critical", "high", "medium", "low"]),
    confidence: tool.schema.number().min(0).max(1),
    explanation: tool.schema.string().describe("Plain English explanation of the issue"),
    related_issues: tool.schema.array(
      tool.schema.object({
        number: tool.schema.number(),
        title: tool.schema.string(),
        state: tool.schema.enum(["open", "closed"]),
        relationship: tool.schema.enum(["duplicate", "related", "similar"]),
        note: tool.schema.string(),
      }),
    ).optional().default([]),
    related_prs: tool.schema.array(
      tool.schema.object({
        number: tool.schema.number(),
        title: tool.schema.string(),
        state: tool.schema.enum(["open", "closed", "merged"]),
        relevance: tool.schema.string(),
      }),
    ).optional().default([]),
    code_references: tool.schema.array(
      tool.schema.object({
        file: tool.schema.string(),
        line: tool.schema.number().optional(),
        description: tool.schema.string(),
      }),
    ).optional().default([]),
    recommended_action: tool.schema.enum([
      "confirm-bug", "needs-info", "duplicate", "answer-question",
      "valid-feature", "not-a-bug", "wontfix", "investigate",
    ]),
    recommendation_reason: tool.schema.string(),
    draft_comment: tool.schema.string().describe("Markdown comment ready to post on the GitHub issue"),
    possibly_recent_regression: tool.schema.boolean().optional().default(false),
    is_user_specific: tool.schema.boolean().optional().default(false),
    is_ui_ux_related: tool.schema.boolean().optional().default(false),
    component: tool.schema.string(),
    suggested_labels: tool.schema.array(tool.schema.string()).optional().default([]),
  },
  async execute(args) {
    const json = JSON.stringify(args, null, 2);
    fs.writeFileSync("/tmp/triage-result.json", json, "utf-8");
    return `Triage result written to /tmp/triage-result.json (${json.length} bytes)`;
  },
});
