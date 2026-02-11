import { Hono } from "hono";
import { logger } from "hono/logger";
import { cors } from "hono/cors";
import { getEnv } from "./config";
import health from "./api/health";
import webhooks from "./api/webhooks";
import usersApi from "./api/users";
import issuesApi from "./api/issues";
import approvalsApi from "./api/approvals";
import configApi from "./api/config";
import notesApi from "./api/notes";
import scoreApi from "./api/score";
import statsApi from "./api/stats";

const app = new Hono();

// Middleware
app.use("*", logger());
app.use("/api/*", cors({
  origin: ["https://github.com", "chrome-extension://*"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type"],
}));

// Routes
app.route("/api/health", health);
app.route("/webhooks", webhooks);
app.route("/api/users", usersApi);
app.route("/api/issues", issuesApi);
app.route("/api/approvals", approvalsApi);
app.route("/api/config", configApi);
app.route("/api/notes", notesApi);
app.route("/api/score", scoreApi);
app.route("/api/stats", statsApi);

// Serve frontend: proxy to Vite in dev, serve static files in production
import { serveStatic } from "hono/bun";
import * as fs from "fs";
import * as path from "path";

const webDistPath = path.join(import.meta.dir, "../web/dist");
const hasStaticBuild = fs.existsSync(path.join(webDistPath, "index.html"));

if (hasStaticBuild) {
  // Production: serve built static files
  app.use("*", serveStatic({ root: "./web/dist" }));
  // SPA fallback: serve index.html for all non-API routes
  app.get("*", (c) => {
    const html = fs.readFileSync(path.join(webDistPath, "index.html"), "utf-8");
    return c.html(html);
  });
} else {
  // Dev: proxy to Vite dev server
  const VITE_DEV_URL = "http://localhost:5173";
  app.all("*", async (c) => {
    const url = new URL(c.req.url);
    const target = `${VITE_DEV_URL}${url.pathname}${url.search}`;
    const headers = new Headers(c.req.raw.headers);
    headers.set("host", "localhost:5173");
    try {
      const res = await fetch(target, {
        method: c.req.method,
        headers,
        body: c.req.method === "GET" || c.req.method === "HEAD" ? undefined : c.req.raw.body,
      });
      return new Response(res.body, {
        status: res.status,
        headers: res.headers,
      });
    } catch {
      return c.text("Vite dev server not available", 502);
    }
  });
}

// Start
const env = getEnv();
console.log(`Starting issue-management on port ${env.PORT}`);

export default {
  port: env.PORT,
  fetch: app.fetch,
  idleTimeout: 120,
};
