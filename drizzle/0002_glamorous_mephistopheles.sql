CREATE TABLE "discord_sessions" (
	"id" serial PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"guild_id" text NOT NULL,
	"sandbox_id" text NOT NULL,
	"session_id" text NOT NULL,
	"preview_url" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discord_sessions_thread_id_unique" UNIQUE("thread_id")
);
