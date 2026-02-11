const BASE = '';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

// Health
export async function fetchHealth() {
  return request<{ status: string; db: boolean; timestamp: string }>('/api/health');
}

// Issues
export async function fetchIssues(status?: string, search?: string) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (search) params.set('search', search);
  const qs = params.toString();
  return request<{ issues: Issue[]; count: number }>(`/api/issues${qs ? `?${qs}` : ''}`);
}

export async function fetchIssue(number: number) {
  return request<{ issue: Issue; author: User | null }>(`/api/issues/${number}`);
}

// Users
export async function fetchUsers(trustLevel?: string, search?: string) {
  const params = new URLSearchParams();
  if (trustLevel) params.set('trust_level', trustLevel);
  if (search) params.set('search', search);
  const qs = params.toString();
  return request<{ users: User[]; count: number }>(`/api/users${qs ? `?${qs}` : ''}`);
}

export async function fetchUser(login: string) {
  return request<{ user: User; notes: UserNote[]; karma_history: KarmaEvent[] }>(
    `/api/users/${login}`
  );
}

export async function addUserNote(
  login: string,
  data: { author: string; content: string; note_type: string }
) {
  return request<{ ok: boolean; note: UserNote }>(`/api/notes/${login}`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function adjustKarma(
  login: string,
  data: { delta: number; reason: string }
) {
  return request<{ ok: boolean; login: string; delta: number }>(
    `/api/users/${login}/karma`,
    { method: 'PATCH', body: JSON.stringify(data) }
  );
}

// Approvals
export async function fetchApprovals(status?: string) {
  const params = status ? `?status=${status}` : '';
  return request<{ actions: PendingAction[]; count: number }>(
    `/api/approvals${params}`
  );
}

export async function approveAction(id: number) {
  return request<{ ok: boolean }>(`/api/approvals/${id}/approve`, {
    method: 'POST',
  });
}

export async function rejectAction(id: number) {
  return request<{ ok: boolean }>(`/api/approvals/${id}/reject`, {
    method: 'POST',
  });
}

// Config
export async function fetchConfig() {
  return request<{ config: ConfigEntry[] }>('/api/config');
}

export async function updateConfig(key: string, value: unknown) {
  return request<{ ok: boolean }>(`/api/config/${key}`, {
    method: 'PATCH',
    body: JSON.stringify({ value }),
  });
}

// Stats
export async function fetchStats() {
  return request<StatsResponse>('/api/stats');
}

// Types

export interface Issue {
  id: number;
  githubId: number;
  githubNumber: number;
  title: string;
  body: string | null;
  authorId: number;
  state: string;
  labels: string[];
  authorAssociation: string | null;
  triageStatus: string;
  triageResult: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface User {
  id: number;
  githubId: number;
  githubLogin: string;
  githubType: string;
  authorAssociation: string | null;
  profileData: Record<string, unknown> | null;
  repoStats: Record<string, unknown> | null;
  environment: Record<string, unknown> | null;
  qualitySignals: Record<string, unknown> | null;
  karmaScore: number;
  trustLevel: string;
  flags: string[];
  lastIndexedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserNote {
  id: number;
  userId: number;
  author: string;
  content: string;
  noteType: string;
  createdAt: string;
}

export interface KarmaEvent {
  id: number;
  userId: number;
  issueId: number | null;
  delta: number;
  reason: string;
  createdAt: string;
}

export interface PendingAction {
  id: number;
  issueId: number;
  actionType: string;
  payload: Record<string, unknown>;
  status: string;
  createdAt: string;
  actedAt: string | null;
  issueTitle: string | null;
  issueGithubNumber: number | null;
  issueState: string | null;
  triageResult: Record<string, unknown> | null;
}

export interface ConfigEntry {
  id: number;
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface StatsResponse {
  totals: { issues: number; users: number; pendingApprovals: number };
  issuesByType: Record<string, number>;
  issuesBySeverity: Record<string, number>;
  topComponents: Array<{ component: string; count: number }>;
  regressionCount: number;
  avgConfidence: number;
  usersByTrustLevel: Record<string, number>;
  approvalRate: Record<string, number>;
  recentIssues: Array<{
    id: number;
    githubNumber: number;
    title: string;
    triageStatus: string;
    triageResult: Record<string, unknown> | null;
    createdAt: string;
  }>;
  issuesPerDay: Array<{ date: string; count: number }>;
}
