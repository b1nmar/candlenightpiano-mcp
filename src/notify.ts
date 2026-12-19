// Email notifications to Litus through Cloudflare Email Routing (send_email binding).
// The binding can only deliver to verified destination addresses, so it cannot be abused to spam clients.
import { EmailMessage } from "cloudflare:email";
import type { Env } from "./env";

function b64utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function wrap76(s: string): string {
  return s.replace(/.{1,76}/g, "$&\r\n");
}

export async function notifyLitus(env: Env, subject: string, body: string): Promise<boolean> {
  if (!env.EMAIL || !env.NOTIFY_TO) {
    console.log(`[notify skipped] ${subject}\n${body}`);
    return false;
  }
  const raw = [
    `From: Candle Night Piano MCP <${env.NOTIFY_FROM}>`,
    `To: <${env.NOTIFY_TO}>`,
    `Subject: =?UTF-8?B?${b64utf8(subject)}?=`,
    `Message-ID: <${crypto.randomUUID()}@${env.NOTIFY_FROM.split("@")[1]}>`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(b64utf8(body)),
  ].join("\r\n");
  try {
    await env.EMAIL.send(new EmailMessage(env.NOTIFY_FROM, env.NOTIFY_TO, raw));
    return true;
  } catch (e) {
    console.error("notify failed", e);
    return false;
  }
}
