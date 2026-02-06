import { Hono } from "hono";
import { logger } from "hono/logger";
import { getEnv } from "./config";
import health from "./api/health";
import webhooks from "./api/webhooks";
import usersApi from "./api/users";
import issuesApi from "./api/issues";
import approvalsApi from "./api/approvals";
import configApi from "./api/config";
import notesApi from "./api/notes";

const app = new Hono();

// Middleware
app.use("*", logger());

// Routes
app.route("/api/health", health);
app.route("/webhooks", webhooks);
app.route("/api/users", usersApi);
app.route("/api/issues", issuesApi);
app.route("/api/approvals", approvalsApi);
app.route("/api/config", configApi);
app.route("/api/notes", notesApi);

// Root
app.get("/", (c) => c.json({ name: "issue-management", version: "0.1.0" }));

// Start
const env = getEnv();
console.log(`Starting issue-management on port ${env.PORT}`);

export default {
  port: env.PORT,
  fetch: app.fetch,
};
