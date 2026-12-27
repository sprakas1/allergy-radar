import type { NotifyTargetResult } from "./types.ts";

export interface NotifyEnv {
  NTFY_TOPIC?: string;
  NTFY_URL?: string;
  DISCORD_WEBHOOK_URL?: string;
  SLACK_WEBHOOK_URL?: string;
  WEBHOOK_URL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  RESEND_TO?: string;
}

export async function deliverDigest(text: string, title: string, env: NotifyEnv): Promise<NotifyTargetResult[]> {
  const tasks: Array<Promise<NotifyTargetResult>> = [];

  if (env.NTFY_TOPIC) {
    tasks.push(sendNtfy(text, title, env.NTFY_TOPIC, env.NTFY_URL || "https://ntfy.sh"));
  }
  if (env.DISCORD_WEBHOOK_URL) {
    tasks.push(sendJsonWebhook("discord", env.DISCORD_WEBHOOK_URL, { content: text.slice(0, 1900) }));
  }
  if (env.SLACK_WEBHOOK_URL) {
    tasks.push(sendJsonWebhook("slack", env.SLACK_WEBHOOK_URL, { text }));
  }
  if (env.WEBHOOK_URL) {
    tasks.push(sendJsonWebhook("webhook", env.WEBHOOK_URL, { title, text }));
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    tasks.push(sendTelegram(text, env.TELEGRAM_BOT_TOKEN, env.TELEGRAM_CHAT_ID));
  }
  if (env.RESEND_API_KEY && env.RESEND_FROM && env.RESEND_TO) {
    tasks.push(sendResend(text, title, env.RESEND_API_KEY, env.RESEND_FROM, env.RESEND_TO));
  }

  if (!tasks.length) {
    return [{ channel: "none", ok: false, detail: "No notification targets configured." }];
  }
  return Promise.all(tasks);
}

async function sendNtfy(text: string, title: string, topic: string, base: string): Promise<NotifyTargetResult> {
  const url = `${base.replace(/\/$/, "")}/${encodeURIComponent(topic)}`;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        title,
        "content-type": "text/plain; charset=utf-8",
        tags: "pollen,warning",
      },
      body: text,
    });
    return { channel: "ntfy", ok: res.ok, detail: res.ok ? `Posted to ${topic}` : `HTTP ${res.status}` };
  } catch (err) {
    return { channel: "ntfy", ok: false, detail: String(err) };
  }
}

async function sendJsonWebhook(
  channel: string,
  url: string,
  body: unknown,
): Promise<NotifyTargetResult> {
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { channel, ok: res.ok, detail: res.ok ? "Delivered" : `HTTP ${res.status}` };
  } catch (err) {
    return { channel, ok: false, detail: String(err) };
  }
}

async function sendTelegram(text: string, token: string, chatId: string): Promise<NotifyTargetResult> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    return { channel: "telegram", ok: res.ok, detail: res.ok ? "Sent" : `HTTP ${res.status}` };
  } catch (err) {
    return { channel: "telegram", ok: false, detail: String(err) };
  }
}

async function sendResend(
  text: string,
  title: string,
  apiKey: string,
  from: string,
  to: string,
): Promise<NotifyTargetResult> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: to.split(",").map((s) => s.trim()).filter(Boolean),
        subject: title,
        text,
      }),
    });
    return { channel: "resend", ok: res.ok, detail: res.ok ? `Emailed ${to}` : `HTTP ${res.status}` };
  } catch (err) {
    return { channel: "resend", ok: false, detail: String(err) };
  }
}

export function describeNotifySetup(): string {
  return [
    "Daily allergy alerts",
    "",
    "Download your profile from My allergens. To receive alerts, the person running Allergy Radar needs to set up delivery separately. Keep the profile and delivery settings private.",
    "",
    "Delivery options",
    "",
    "1. ntfy — set NTFY_TOPIC and subscribe to that topic in the ntfy app.",
    "2. Discord or Slack — paste an incoming-webhook URL as DISCORD_WEBHOOK_URL or SLACK_WEBHOOK_URL.",
    "3. Generic webhook — WEBHOOK_URL receives { title, text } JSON.",
    "4. Telegram — create a bot with @BotFather, then TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID.",
    "5. Email — set RESEND_API_KEY, RESEND_FROM and RESEND_TO.",
    "",
    "Scheduling instructions for the site owner",
    "  • Cloudflare Worker — use the downloaded file as the ALLERGY_PROFILE_JSON secret. Add your delivery settings as secrets and deploy with worker/wrangler.toml.",
    "    The Worker handles scheduling internally. For GET /api/digest or POST /api/digest with send:true, set DIGEST_API_TOKEN and send it as a Bearer token.",
    "  • Server — save allergy-profile.json in the project folder, set the delivery options and schedule npm run notify.",
    "    Example crontab entry for noon in the server’s time zone",
    "    0 12 * * *  cd /opt/allergy-radar && npm run notify",
  ].join("\n");
}
