export type TriageStatus =
  | "pending"
  | "triaged"
  | "escalated"
  | "approved"
  | "acted";

export type ActionType = "comment" | "label" | "close" | "email";

export type ActionStatus = "pending" | "approved" | "rejected" | "executed";
