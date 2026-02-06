export interface WebhookIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: string;
  html_url: string;
  user: WebhookUser;
  labels: WebhookLabel[];
  author_association: string;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
}

export interface WebhookUser {
  login: string;
  id: number;
  type: string;
  avatar_url: string;
  html_url: string;
  site_admin: boolean;
}

export interface WebhookLabel {
  id: number;
  name: string;
  color: string;
  description: string | null;
}

export interface WebhookComment {
  id: number;
  body: string;
  user: WebhookUser;
  author_association: string;
  html_url: string;
  created_at: string;
  updated_at: string;
}

export interface IssueWebhookPayload {
  action: string;
  issue: WebhookIssue;
  sender: WebhookUser;
  repository: {
    full_name: string;
    name: string;
    owner: { login: string };
  };
  label?: WebhookLabel;
  comment?: WebhookComment;
}

export interface WebhookEvent {
  type: "issue" | "comment";
  action: string;
  issue: WebhookIssue;
  sender: WebhookUser;
  comment?: WebhookComment;
  repo: string;
}
