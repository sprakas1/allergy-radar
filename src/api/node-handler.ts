import type { IncomingMessage, ServerResponse } from "node:http";
import { app, type ApiEnv } from "./app.ts";

function envFromProcess(): ApiEnv {
  const e = process.env;
  return {
    GOOGLE_POLLEN_API_KEY: e.GOOGLE_POLLEN_API_KEY,
    ALLERGY_PROFILE_JSON: e.ALLERGY_PROFILE_JSON,
    NAMED_PROFILES_JSON: e.NAMED_PROFILES_JSON,
    ALERT_THRESHOLD: e.ALERT_THRESHOLD,
    DIGEST_API_TOKEN: e.DIGEST_API_TOKEN,
    NTFY_TOPIC: e.NTFY_TOPIC,
    NTFY_URL: e.NTFY_URL,
    DISCORD_WEBHOOK_URL: e.DISCORD_WEBHOOK_URL,
    SLACK_WEBHOOK_URL: e.SLACK_WEBHOOK_URL,
    WEBHOOK_URL: e.WEBHOOK_URL,
    TELEGRAM_BOT_TOKEN: e.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: e.TELEGRAM_CHAT_ID,
    RESEND_API_KEY: e.RESEND_API_KEY,
    RESEND_FROM: e.RESEND_FROM,
    RESEND_TO: e.RESEND_TO,
  };
}

export async function handleNodeApi(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const host = req.headers.host ?? "localhost";
  const url = `http://${host}${req.url ?? "/"}`;
  const method = req.method ?? "GET";
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (!value) continue;
    headers.set(key, Array.isArray(value) ? value.join(", ") : value);
  }

  let body: ArrayBuffer | undefined;
  if (method !== "GET" && method !== "HEAD") {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    body = Buffer.concat(chunks).buffer;
  }

  const request = new Request(url, { method, headers, body });
  const response = await app.fetch(request, envFromProcess());
  res.statusCode = response.status;
  response.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });
  const buf = Buffer.from(await response.arrayBuffer());
  res.end(buf);
}

export { envFromProcess };
