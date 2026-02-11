import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  DATABASE_URL: z.string().min(1),
  GITHUB_WEBHOOK_SECRET: z.string().min(1),
  GITHUB_TOKEN: z.string().min(1),
  DAYTONA_API_KEY: z.string().min(1),
  OPENCODE_ZEN_API_KEY: z.string().min(1),
  INBOUND_EMAIL_API: z.string().min(1).optional(),
  NOTIFICATION_FROM: z.string().min(1).optional(),
  NOTIFICATION_TO: z.string().email().optional(),
  GITHUB_REPO_OWNER: z.string().default("anomalyco"),
  GITHUB_REPO_NAME: z.string().default("opencode"),
});

export type Env = z.infer<typeof envSchema>;

let _config: Env | null = null;

export function getEnv(): Env {
  if (!_config) {
    const result = envSchema.safeParse(process.env);
    if (!result.success) {
      console.error("Invalid environment variables:", result.error.flatten().fieldErrors);
      throw new Error("Invalid environment configuration");
    }
    _config = result.data;
  }
  return _config;
}
