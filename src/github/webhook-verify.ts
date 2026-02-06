import { Webhooks } from "@octokit/webhooks";
import { getEnv } from "../config";

let _webhooks: Webhooks | null = null;

export function getWebhooks(): Webhooks {
  if (!_webhooks) {
    _webhooks = new Webhooks({ secret: getEnv().GITHUB_WEBHOOK_SECRET });
  }
  return _webhooks;
}

export async function verifyWebhookSignature(
  body: string,
  signature: string | undefined
): Promise<boolean> {
  if (!signature) return false;
  const wh = getWebhooks();
  try {
    return await wh.verify(body, signature);
  } catch {
    return false;
  }
}
