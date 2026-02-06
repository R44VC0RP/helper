import { Hono } from "hono";
import { getAllConfig, setConfigValue, getConfigValue } from "../services/config-store";

const configApi = new Hono();

// Get all config
configApi.get("/", async (c) => {
  const config = await getAllConfig();
  return c.json({ config });
});

// Get a specific config value
configApi.get("/:key", async (c) => {
  const key = c.req.param("key");
  const value = await getConfigValue(key, null);

  if (value === null) {
    return c.json({ error: "Config key not found" }, 404);
  }

  return c.json({ key, value });
});

// Update a config value
configApi.patch("/:key", async (c) => {
  const key = c.req.param("key");
  const body = await c.req.json<{ value: unknown }>();

  if (body.value === undefined) {
    return c.json({ error: "value is required" }, 400);
  }

  await setConfigValue(key, body.value);

  return c.json({ ok: true, key, value: body.value });
});

export default configApi;
