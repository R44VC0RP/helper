export interface SessionInfo {
  threadId: string;
  channelId: string;
  guildId: string;
  sandboxId: string;
  sessionId: string;
  previewUrl: string;
  status: "active" | "destroying" | "destroyed";
}
