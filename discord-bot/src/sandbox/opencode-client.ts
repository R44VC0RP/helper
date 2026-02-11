/**
 * Parse a Daytona preview URL into base URL and token.
 * Preview URLs look like: https://4096-xxx.proxy.daytona.works?tkn=abc123
 */
function parsePreview(previewUrl: string): { base: string; token: string | null } {
  const url = new URL(previewUrl);
  const token = url.searchParams.get("tkn");
  url.searchParams.delete("tkn");
  return { base: url.toString().replace(/\/$/, ""), token };
}

/**
 * Fetch wrapper that properly handles Daytona preview URL token auth.
 * Sends token as both query param and x-daytona-preview-token header.
 */
async function previewFetch(previewUrl: string, path: string, init?: RequestInit): Promise<Response> {
  const { base, token } = parsePreview(previewUrl);
  const url = `${base}${path}${token ? `?tkn=${token}` : ""}`;
  const headers = new Headers(init?.headers);
  if (token) {
    headers.set("x-daytona-preview-token", token);
  }
  return fetch(url, { ...init, headers });
}

/**
 * Waits for the OpenCode server inside a sandbox to become healthy.
 * Polls GET /global/health every 2s up to maxWaitMs.
 */
export async function waitForHealthy(previewUrl: string, maxWaitMs = 120_000): Promise<boolean> {
  const start = Date.now();
  let lastStatus = "";

  while (Date.now() - start < maxWaitMs) {
    try {
      const res = await previewFetch(previewUrl, "/global/health");
      lastStatus = `${res.status}`;
      if (res.ok) {
        const body = await res.json() as { healthy?: boolean };
        if (body.healthy) return true;
        lastStatus = `200 but healthy=${body.healthy}`;
      } else {
        const body = await res.text().catch(() => "");
        lastStatus = `${res.status}: ${body.slice(0, 150)}`;
      }
    } catch (err) {
      lastStatus = err instanceof Error ? err.message : "fetch error";
    }

    const elapsed = ((Date.now() - start) / 1000).toFixed(0);
    console.log(`[opencode-client] Health poll ${elapsed}s: ${lastStatus}`);
    await new Promise((r) => setTimeout(r, 2000));
  }

  console.error(`[opencode-client] Health check failed after ${maxWaitMs / 1000}s. Last: ${lastStatus}`);
  return false;
}

/**
 * Creates a new OpenCode session and returns the session ID.
 */
export async function createSession(previewUrl: string, title: string): Promise<string> {
  const res = await previewFetch(previewUrl, "/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Failed to create session (${res.status}): ${body}`);
  }

  const session = await res.json() as { id: string };
  return session.id;
}

/**
 * Sends a prompt to an existing session and returns the text response.
 * This call blocks until the agent finishes processing.
 */
export async function sendPrompt(previewUrl: string, sessionId: string, text: string): Promise<string> {
  const res = await previewFetch(previewUrl, `/session/${sessionId}/message`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      parts: [{ type: "text", text }],
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Failed to send prompt (${res.status}): ${body}`);
  }

  const result = await res.json() as { parts?: Array<{ type: string; text?: string; content?: string }> };
  const parts = result.parts ?? [];

  const textContent = parts
    .filter((p) => p.type === "text")
    .map((p) => p.text || p.content || "")
    .filter(Boolean);

  return textContent.join("\n\n") || "(No response from agent)";
}

/**
 * Aborts a running session.
 */
export async function abortSession(previewUrl: string, sessionId: string): Promise<void> {
  await previewFetch(previewUrl, `/session/${sessionId}/abort`, { method: "POST" }).catch(() => {});
}
