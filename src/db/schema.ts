import {
  pgTable,
  serial,
  integer,
  bigint,
  text,
  jsonb,
  timestamp,
  boolean,
} from "drizzle-orm/pg-core";

// --- Users ---

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  githubId: bigint("github_id", { mode: "number" }).notNull().unique(),
  githubLogin: text("github_login").notNull(),
  githubType: text("github_type").notNull().default("User"),
  authorAssociation: text("author_association"),
  profileData: jsonb("profile_data").$type<Record<string, unknown>>(),
  repoStats: jsonb("repo_stats").$type<Record<string, unknown>>(),
  environment: jsonb("environment").$type<Record<string, unknown>>(),
  qualitySignals: jsonb("quality_signals").$type<Record<string, unknown>>(),
  karmaScore: integer("karma_score").notNull().default(0),
  trustLevel: text("trust_level").notNull().default("new"),
  flags: text("flags")
    .array()
    .notNull()
    .default([]),
  lastIndexedAt: timestamp("last_indexed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- User Notes ---

export const userNotes = pgTable("user_notes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  author: text("author").notNull(),
  content: text("content").notNull(),
  noteType: text("note_type").notNull().default("observation"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Issues ---

export const issues = pgTable("issues", {
  id: serial("id").primaryKey(),
  githubId: bigint("github_id", { mode: "number" }).notNull().unique(),
  githubNumber: integer("github_number").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  authorId: integer("author_id")
    .notNull()
    .references(() => users.id),
  state: text("state").notNull().default("open"),
  labels: text("labels")
    .array()
    .notNull()
    .default([]),
  authorAssociation: text("author_association"),
  triageStatus: text("triage_status").notNull().default("pending"),
  triageResult: jsonb("triage_result").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Karma Events ---

export const karmaEvents = pgTable("karma_events", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  issueId: integer("issue_id").references(() => issues.id),
  delta: integer("delta").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// --- Pending Actions (approval queue) ---

export const pendingActions = pgTable("pending_actions", {
  id: serial("id").primaryKey(),
  issueId: integer("issue_id")
    .notNull()
    .references(() => issues.id),
  actionType: text("action_type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  actedAt: timestamp("acted_at", { withTimezone: true }),
});

// --- Discord Sessions (bot sandbox mapping) ---

export const discordSessions = pgTable("discord_sessions", {
  id: serial("id").primaryKey(),
  threadId: text("thread_id").notNull().unique(),
  channelId: text("channel_id").notNull(),
  guildId: text("guild_id").notNull(),
  sandboxId: text("sandbox_id").notNull(),
  sessionId: text("session_id").notNull(),
  previewUrl: text("preview_url").notNull(),
  status: text("status").notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastActivity: timestamp("last_activity", { withTimezone: true }).notNull().defaultNow(),
});

// --- Config (runtime settings) ---

export const config = pgTable("config", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
