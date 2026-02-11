import { z } from "zod";

const envSchema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().min(1),
  ALLOWED_CHANNEL_IDS: z.string().default("").transform((s) => s ? s.split(",").map((id) => id.trim()) : []),
  DISCORD_CATEGORY_ID: z.string().default(""),
  DISCORD_ROLE_ID: z.string().default(""),
  DISCORD_REQUIRED_ROLE_ID: z.string().default(""),
  DATABASE_URL: z.string().min(1),
  DAYTONA_API_KEY: z.string().min(1),
  OPENCODE_ZEN_API_KEY: z.string().min(1),
  GITHUB_TOKEN: z.string().min(1),
  SANDBOX_TIMEOUT_MINUTES: z.coerce.number().default(30),
  SANDBOX_CREATION_TIMEOUT: z.coerce.number().default(180),
  OPENCODE_MODEL: z.string().default("opencode/claude-sonnet-4-5"),
});

export type Env = z.infer<typeof envSchema>;

let _config: Env | null = null;

export function getEnv(): Env {
  if (!_config) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error("[config] Invalid environment variables:", result.error.flatten().fieldErrors);
      throw new Error("Invalid environment configuration");
    }
    _config = result.data;
  }
  return _config;
}
