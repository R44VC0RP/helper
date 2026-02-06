# Issue Management System - Implementation Plan

## Overview

Automated GitHub issue triage pipeline for `anomalyco/opencode`. Receives webhooks, profiles users, classifies issues via sandboxed OpenCode agents (Daytona), and outputs triage results for approval before posting.

**Stack:** Bun + Hono | Neon Postgres + Drizzle | Daytona Sandboxes | OpenCode (Zen API) | Inbound Email

---

## Project Structure

```
issue-management/
├── src/
│   ├── index.ts                          # Hono app + server entry
│   ├── config.ts                         # Env config loader
│   ├── api/                              # Route handlers
│   │   ├── webhooks.ts                   # POST /webhooks/github
│   │   ├── users.ts                      # GET/PATCH /api/users
│   │   ├── issues.ts                     # GET /api/issues
│   │   ├── notes.ts                      # POST /api/users/:login/notes
│   │   ├── config.ts                     # GET/PATCH /api/config
│   │   ├── approvals.ts                  # GET/POST /api/approvals
│   │   └── health.ts                     # GET /api/health
│   ├── db/
│   │   ├── client.ts                     # Neon + Drizzle client
│   │   ├── schema.ts                     # All table definitions
│   │   └── migrate.ts                    # Migration runner
│   ├── pipeline/                         # Modular pipeline steps
│   │   ├── index.ts                      # Pipeline orchestrator
│   │   ├── resolve-user.ts              # Step 1: Always returns a User
│   │   ├── run-triage.ts               # Step 2: Sandbox agent triage
│   │   └── process-result.ts           # Step 3: Store + queue actions
│   ├── services/                         # Business logic
│   │   ├── user-indexer.ts              # User GitHub profiling
│   │   ├── karma.ts                     # Karma score management
│   │   ├── sandbox.ts                   # Daytona sandbox lifecycle
│   │   ├── notifier.ts                 # Email via Inbound
│   │   └── github-commenter.ts         # Post approved comments
│   ├── github/                          # GitHub API helpers
│   │   ├── client.ts                    # Octokit client
│   │   └── webhook-verify.ts           # Signature verification
│   └── types/                           # Shared types
│       ├── webhook.ts
│       ├── user.ts
│       ├── issue.ts
│       └── triage.ts
├── agents/                              # OpenCode agent defs (copied into sandboxes)
│   ├── opencode.json                    # OpenCode config for sandbox
│   ├── triage.md                        # Triage agent prompt
│   └── user-profile.md                 # User profile agent prompt
├── drizzle/                             # Generated migrations
├── Dockerfile
├── docker-compose.yml
├── package.json
├── tsconfig.json
├── drizzle.config.ts
└── .env.example
```

---

## Dependencies

hono ^4, drizzle-orm ^0.38, drizzle-kit ^0.30, @neondatabase/serverless ^0.10,
@daytonaio/sdk latest, @octokit/webhooks ^13, @octokit/rest ^21, zod ^3

Dev: @types/bun latest, typescript ^5

---

## Environment Variables

```
PORT=3000
DATABASE_URL=postgresql://...@host.neon.tech/issue_management?sslmode=require
GITHUB_WEBHOOK_SECRET=whsec_...
GITHUB_TOKEN=ghp_...              # Server-side (can write after approval)
GH_SANDBOX_TOKEN=ghp_...         # Sandbox gh CLI (READ-ONLY fine-grained PAT)
DAYTONA_API_KEY=daytona_...
OPENCODE_ZEN_API_KEY=zen_...      # Single key for all models via Zen gateway
NOTIFICATION_FROM=triage@yourdomain.com
NOTIFICATION_TO=ryan@yourdomain.com
```

Two GitHub tokens: GITHUB_TOKEN (server, can write after approval) and GH_SANDBOX_TOKEN (sandbox, strictly read-only fine-grained PAT).

---

## Database Schema (Drizzle + Neon)

### users
id serial PK | github_id integer UNIQUE | github_login text | github_type text |
author_association text | profile_data jsonb | repo_stats jsonb |
karma_score integer default 0 | trust_level text | flags text[] |
last_indexed_at timestamp | created_at timestamp | updated_at timestamp

### user_notes
id serial PK | user_id FK->users | author text | content text |
note_type text (observation/warning/commendation/system) | created_at timestamp

### issues
id serial PK | github_id integer UNIQUE | github_number integer |
title text | body text | author_id FK->users | state text |
labels text[] | author_association text |
triage_status text (pending/triaged/escalated/approved/acted) |
triage_result jsonb | created_at timestamp | updated_at timestamp

### karma_events
id serial PK | user_id FK->users | issue_id FK->issues NULLABLE |
delta integer | reason text | created_at timestamp

### pending_actions (approval queue)
id serial PK | issue_id FK->issues | action_type text (comment/label/close/email) |
payload jsonb | status text (pending/approved/rejected/executed) |
created_at timestamp | acted_at timestamp NULLABLE

### config (runtime settings)
id serial PK | key text UNIQUE | value jsonb | updated_at timestamp

Default config rows:
- auto_approve_comments -> false
- auto_approve_labels -> false
- triage_model -> "opencode/claude-sonnet-4-5"
- profile_model -> "opencode/claude-haiku-4-5"
- karma_enabled -> true
- email_notifications_enabled -> true
- email_escalation_threshold -> "high"
- stale_user_days -> 7
- sandbox_timeout_seconds -> 300
- repo_to_clone -> "https://github.com/anomalyco/opencode.git"
- max_concurrent_sandboxes -> 3

---

## Pipeline Architecture (Modular)

### Orchestrator (src/pipeline/index.ts)

```typescript
export async function processWebhook(event: WebhookEvent): Promise<void> {
  const user = await resolveUser(event.sender, event.issue.author_association);
  const triageResult = await runTriage({ issue: event.issue, user, config: await getConfig() });
  await processResult({ issue: event.issue, user, triage: triageResult, config: await getConfig() });
}
```

### Step 1: resolveUser (src/pipeline/resolve-user.ts)

Always returns a User. Never blocks on profiling.
1. Query users by github_id
2. Found + fresh (< stale_user_days): return as-is
3. Found + stale: queue background re-index, return current
4. Not found: create minimal row, queue background profile, return new user

### Step 2: runTriage (src/pipeline/run-triage.ts)

1. Create Daytona sandbox
2. git clone --depth=1 the opencode repo
3. Auth gh CLI with read-only sandbox token
4. Write OpenCode Zen auth to ~/.local/share/opencode/auth.json
5. Copy opencode.json + agent .md files into sandbox
6. Write /tmp/context.json with { issue, user }
7. opencode run --agent triage --format json -f /tmp/context.json
8. Parse JSON from output
9. Delete sandbox
10. Return TriageResult

### Step 3: processResult (src/pipeline/process-result.ts)

1. Upsert issue row with triage_result
2. Compute karma delta based on classification
3. Insert karma_event + update user.karma_score
4. If suggested_comment: insert pending_action (type: comment)
   - If auto_approve_comments: execute immediately
5. If suggested labels: insert pending_action (type: label)
6. If severity >= threshold: email Ryan via Inbound

---

## Agent Configuration

### agents/opencode.json - Read-Only Sandbox Config

```json
{
  "$schema": "https://opencode.ai/config.json",
  "model": "opencode/claude-sonnet-4-5",
  "share": "disabled",
  "permission": {
    "edit": "deny", "write": "deny", "webfetch": "deny", "websearch": "deny",
    "bash": {
      "*": "deny",
      "gh issue list *": "allow", "gh issue view *": "allow",
      "gh pr list *": "allow", "gh pr view *": "allow",
      "gh search issues *": "allow", "gh search prs *": "allow",
      "gh api *": "allow",
      "git log *": "allow", "git show *": "allow", "git diff *": "allow",
      "cat *": "allow", "head *": "allow", "tail *": "allow",
      "wc *": "allow", "ls *": "allow"
    },
    "read": "allow", "glob": "allow", "grep": "allow", "list": "allow"
  }
}
```

### OpenCode Zen Auth

Single key for multiple models. Written at ~/.local/share/opencode/auth.json:
```json
{ "opencode": { "type": "api", "key": "YOUR_ZEN_API_KEY" } }
```

Models: triage uses opencode/claude-sonnet-4-5, user-profile uses opencode/claude-haiku-4-5, future escalation uses opencode/gpt-5.2

### agents/triage.md

Mode: primary | Model: opencode/claude-sonnet-4-5 | Temperature: 0.1 | Steps: 30

Reads /tmp/context.json (issue + user), searches duplicates via gh CLI,
explores codebase with read tools. Returns JSON:

```json
{
  "classification": { "type": "bug|feature|question|config-error|documentation|duplicate",
    "severity": "critical|high|medium|low", "is_user_specific": false,
    "component": "area", "suggested_labels": [] },
  "duplicates": [{ "issue_number": 0, "title": "", "similarity": "", "reason": "" }],
  "related_prs": [{ "pr_number": 0, "title": "", "relevance": "" }],
  "affected_files": [],
  "summary": "",
  "suggested_comment": "or null",
  "recommended_action": "",
  "confidence": 0.85
}
```

### agents/user-profile.md

Mode: subagent | Model: opencode/claude-haiku-4-5 | Temperature: 0.1 | Steps: 15

Uses gh api + gh issue/pr list to profile user. Returns JSON:

```json
{
  "username": "",
  "github_profile": { "name": null, "bio": null, "company": null, "public_repos": 0,
    "followers": 0, "created_at": "" },
  "repo_stats": { "total_prs": 0, "merged_prs": 0, "total_issues": 0, "closed_issues": 0 },
  "quality_signals": { "pr_merge_rate": 0, "avg_issue_detail": "medium", "uses_templates": true },
  "trust_level": "new",
  "notes": ""
}
```

---

## Sandbox Execution (src/services/sandbox.ts)

```typescript
async function runTriageInSandbox(context: TriageContext): Promise<TriageResult> {
  const daytona = new Daytona({ apiKey: config.DAYTONA_API_KEY });
  const sandbox = await daytona.create({ language: "typescript" });
  try {
    await sandbox.process.executeCommand("git clone --depth=1 https://github.com/anomalyco/opencode.git /workspace/opencode");
    await sandbox.process.executeCommand(`echo "${config.GH_SANDBOX_TOKEN}" | gh auth login --with-token`);
    await sandbox.fs.uploadFile("/root/.local/share/opencode/auth.json",
      JSON.stringify({ opencode: { type: "api", key: config.OPENCODE_ZEN_API_KEY } }));
    await sandbox.fs.uploadFile("/workspace/opencode/opencode.json", OPENCODE_CONFIG);
    await sandbox.fs.uploadFile("/workspace/opencode/.opencode/agents/triage.md", TRIAGE_PROMPT);
    await sandbox.fs.uploadFile("/workspace/opencode/.opencode/agents/user-profile.md", PROFILE_PROMPT);
    await sandbox.fs.uploadFile("/tmp/context.json", JSON.stringify(context));
    const result = await sandbox.process.executeCommand(
      'cd /workspace/opencode && opencode run --agent triage --format json -f /tmp/context.json "Triage this issue"',
      undefined, undefined, config.SANDBOX_TIMEOUT);
    return parseTriageResult(result.result);
  } finally {
    await sandbox.delete();
  }
}
```

---

## API Routes

| Method | Path | Description |
|--------|------|-------------|
| POST | /webhooks/github | GitHub webhook receiver |
| GET | /api/users | List users |
| GET | /api/users/:login | User + notes + karma |
| POST | /api/users/:login/notes | Add operator note |
| PATCH | /api/users/:login/karma | Manual karma adjust |
| GET | /api/issues | List issues |
| GET | /api/issues/:number | Issue + triage data |
| POST | /api/issues/:number/retriage | Re-run triage |
| GET | /api/approvals | Pending actions |
| POST | /api/approvals/:id/approve | Approve + execute |
| POST | /api/approvals/:id/reject | Reject |
| GET | /api/config | All config |
| PATCH | /api/config/:key | Update config |
| GET | /api/health | Health check |

---

## Karma System

| Event | Delta |
|-------|-------|
| Well-written issue (repro steps, version) | +1 |
| Confirmed real bug | +2 |
| Includes proposed fix | +1 |
| Duplicate of recent issue | -1 |
| Low-effort issue | -2 |
| Config error filed as bug | -1 |
| Feature request / Question | +0 |

Trust levels: new (<2 issues, karma <5) | occasional (2-10, karma >=0) |
regular (10+, karma >=10) | core (contributor/member OR karma >=50)

---

## Docker

```dockerfile
FROM oven/bun:1.2-alpine
WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --production
COPY . .
EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
```

---

## Implementation Phases

### Phase 1: Foundation
- package.json, tsconfig.json, drizzle.config.ts
- src/config.ts, src/db/schema.ts, src/db/client.ts, src/db/migrate.ts
- src/index.ts (Hono), src/api/health.ts
- Dockerfile, docker-compose.yml, .env.example

### Phase 2: Webhook + User Resolution
- src/github/client.ts, src/github/webhook-verify.ts
- src/api/webhooks.ts
- src/pipeline/index.ts, src/pipeline/resolve-user.ts
- src/services/user-indexer.ts, src/api/users.ts

### Phase 3: Sandbox + Agents
- agents/opencode.json, agents/triage.md, agents/user-profile.md
- src/services/sandbox.ts, src/pipeline/run-triage.ts

### Phase 4: Results + Approvals
- src/pipeline/process-result.ts, src/services/karma.ts
- src/api/issues.ts, src/api/approvals.ts, src/api/config.ts, src/api/notes.ts

### Phase 5: Notifications
- src/services/notifier.ts (Inbound email)
- src/services/github-commenter.ts (post approved comments)

### Phase 6: Polish
- Error handling, retries, rate limiting, logging, queue

---

## Key Design Decisions

1. **Approval queue by default** - Comments NOT auto-posted. Configurable via DB.
2. **Two GitHub tokens** - Server can write (after approval). Sandbox is read-only.
3. **OpenCode Zen** - One key, multiple models, team spending limits.
4. **Modular pipeline** - Pure functions: resolveUser -> runTriage -> processResult.
5. **Config table in DB** - Runtime-configurable without redeployment.
6. **Sandbox per triage** - Full isolation via Daytona. No state leakage.
7. **User profiling doesn't block** - Minimal record created immediately, full profile async.
