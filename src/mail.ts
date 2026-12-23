// Emails to the client about their own booking, sent with Resend from the booking's workflow:
//   booked → reminder (last quarter of the 48 h) → confirmed | expired
// Off until the RESEND_API_KEY secret exists. ChatGPT bookings are left out: there Litus writes to the client himself.
// Anyone can type any address in the form, so nothing the visitor wrote goes in the email except a plain name or city.
import type { Env } from "./env";
import { bookingById, loadSessions, type Quote } from "./logic";
import { MAIL_TEXTS, type MailLang, type MailText } from "./mail-i18n";
import { epochToLocalTime } from "./time";
import { TIMEZONE } from "./config";

export type MailKind = "booked" | "reminder" | "confirmed" | "expired";

export interface MailBooking {
  id: string;
  lang: string | null;
  client_name: string;
  city: string;
  quote: Quote;
  sessions: { date: string; start: string }[];
  deposit: number;
  expires_at: number;
}

const DAY = 86400000;

export function mailEnabled(env: Env, channel: string | null): boolean {
  return Boolean(env.RESEND_API_KEY) && channel !== "chatgpt";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Letters, spaces, hyphens and apostrophes only: no links or messages slipped in through the form. */
const plain = (s: string) => (/^[\p{L}\p{M}'’ -]{2,40}$/u.test(s.trim()) ? s.trim() : "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function renderMail(kind: MailKind, b: MailBooking, siteUrl: string): { subject: string; html: string; text: string } {
  const lang: MailLang = b.lang && b.lang in MAIL_TEXTS ? (b.lang as MailLang) : "en";
  const locale = lang === "no" ? "nb" : lang;
  const q = b.quote;
  const eur = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n);
  const num = (n: number) => new Intl.NumberFormat(locale).format(n);
  const day = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...o }).format(new Date(`${d}T12:00:00Z`));
  const first = b.sessions[0];
  const vars: Record<string, string> = {
    date: day(first.date, { day: "numeric", month: "long" }),
    when: new Intl.DateTimeFormat(locale, { timeZone: TIMEZONE, weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(b.expires_at)),
    dep: eur(b.deposit),
  };
  const t = (k: MailText) => MAIL_TEXTS[lang][k].replace(/\{(\w+)\}/g, (_, n: string) => vars[n] ?? "");
  const name = plain(b.client_name);
  const hello = MAIL_TEXTS[lang].hi.replace(" {name}", name ? ` ${name}` : "");

  const url = `${siteUrl}/reservar/?${kind === "expired" ? "" : `ref=${b.id}&`}lang=${lang}`;
  const pending = kind === "booked" || kind === "reminder";
  const button = pending ? t("pay") : kind === "expired" ? t("again") : t("view");
  const length = q.service === "hourly" ? `${num(q.units)} ${t("hours")}` : q.service === "residency" ? `${q.units} × 1 ${t("hours")}` : `45 ${t("min")}`;
  const travel = q.travel.total === null ? t("quoted") : q.travel.total === 0 ? t("no_travel") : eur(q.travel.total) + (q.travel.zone === "spain" ? ` ${t("accom")}` : "");
  const total = q.total_excl_vat === null ? `${eur(q.performance_fee)} + ${t("travel").toLowerCase()}` : eur(q.total_excl_vat);
  const facts: [string, string][] = [
    [t("when"), cap(day(first.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))],
    [t("time"), first.start],
    [t("length"), length],
  ];
  const city = plain(b.city);
  if (city) facts.push([t("where"), city]);
  const money: [string, string][] = [
    [t("fee") + (q.units > 1 ? ` (${num(q.units)} × ${eur(q.unit_price)})` : ""), eur(q.performance_fee)],
    [t("travel"), travel],
  ];
  const others = b.sessions.slice(1).map((s) => `${cap(day(s.date, { weekday: "short", day: "numeric", month: "short" }))}, ${s.start}`);
  const need = kind === "expired" || q.service === "residency" ? "" : t(q.service === "candle_night" ? "need_candle" : "need_piano");
  const policy = kind === "confirmed" ? [t("pol1"), t("pol2"), t("pol3"), t("pol4")] : [];
  const vat = `${cap(t("vat"))}. ${t("deposit")}: ${eur(b.deposit)}, ${t("deposit_note")}.`;
  const title = t(`${kind}_t`);
  const body = t(`${kind}_d`);

  const serif = "font-family:Georgia,'Times New Roman',serif;font-weight:400;";
  const row = ([k, v]: [string, string], strong = false) =>
    `<tr><td style="padding:5px 12px 5px 0;color:${strong ? "#2a1c08" : "#7a6547"};vertical-align:top;${strong ? "font-weight:bold;font-size:18px;" : ""}">${esc(k)}</td><td align="right" style="padding:5px 0;color:#2a1c08;${strong ? "font-weight:bold;font-size:18px;" : ""}">${esc(v)}</td></tr>`;
  const table = (rows: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:16px;line-height:1.45">${rows}</table>`;
  const p = (s: string, style = "") => `<p style="margin:0 0 16px;${style}">${esc(s)}</p>`;
  const small = "color:#7a6547;font-size:14px;";

  const html = `<!DOCTYPE html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(t(`s_${kind}`))}</title></head>
<body style="margin:0;padding:0;background:#e9dfcd">
<div style="display:none;max-height:0;overflow:hidden">${esc(body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e9dfcd"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;color:#2a1c08">
<tr><td style="padding:0 6px 20px;${serif}font-size:20px">Candle Night <em style="color:#9a6a1c">Piano</em></td></tr>
<tr><td bgcolor="#fffaf1" style="padding:30px 28px 26px;border-radius:16px 16px 0 0">
<h1 style="${serif}font-size:27px;line-height:1.2;margin:0 0 18px">${esc(title)}</h1>
${p(hello)}${p(body)}
<p style="margin:24px 0 ${pending ? "10px" : "8px"}"><a href="${esc(url)}" style="display:inline-block;background:#e8b463;color:#2a1c08;text-decoration:none;font-weight:bold;padding:14px 24px;border-radius:10px">${esc(button)}</a></p>
${pending ? p(t("pay_with"), `margin-bottom:0;${small}`) : ""}</td></tr>
<tr><td bgcolor="#fffaf1" style="padding:0 28px"><div style="border-top:2px dashed #cdb68d;font-size:0;line-height:0">&nbsp;</div></td></tr>
<tr><td bgcolor="#fffaf1" style="padding:20px 28px 28px;border-radius:0 0 16px 16px">
<p style="margin:0;${small}">${esc(b.id)}</p>
<h2 style="${serif}font-size:22px;margin:2px 0 12px">${esc(t(q.service))}</h2>
${table(facts.map((f) => row(f)).join(""))}
${others.length ? p(others.join(" · "), `margin:8px 0 0;${small}`) : ""}
${kind === "expired" ? "" : `<div style="border-top:1px solid #d8c7a6;margin:14px 0 10px;font-size:0;line-height:0">&nbsp;</div>
${table(money.map((m) => row(m)).join("") + row([t("total"), total], true))}
${p(vat, `margin:8px 0 0;${small}`)}`}
${need ? p(need, "margin:18px 0 0") : ""}
${policy.length ? `<h2 style="${serif}font-size:18px;margin:22px 0 8px">${esc(t("policy"))}</h2><ul style="margin:0;padding-left:20px;${small}">${policy.map((x) => `<li style="margin:4px 0">${esc(x)}</li>`).join("")}</ul>` : ""}
</td></tr>
<tr><td style="padding:22px 6px 0">${p(t("help"))}<p style="margin:0 0 20px">Litus Piano<br><a href="${esc(siteUrl)}/?lang=${lang}" style="color:#7d5414">candlenightpiano.com</a></p>
${pending ? p(t("why"), "color:#6d5a3f;font-size:13px;margin:0") : ""}</td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    title, "", hello, "", body, "", `${button}: ${url}`, ...(pending ? [t("pay_with")] : []), "",
    `${t(q.service)} · ${b.id}`,
    ...facts.map(([k, v]) => `${k}: ${v}`),
    ...(others.length ? [others.join(" · ")] : []),
    ...(kind === "expired" ? [] : ["", ...money.map(([k, v]) => `${k}: ${v}`), `${t("total")}: ${total}`, vat]),
    ...(need ? ["", need] : []),
    ...(policy.length ? ["", t("policy"), ...policy.map((x) => `- ${x}`)] : []),
    "", t("help"), "", "Litus Piano", "candlenightpiano.com",
    ...(pending ? ["", t("why")] : []),
  ].join("\n");

  return { subject: t(`s_${kind}`), html, text };
}

/** Sends one email if it still makes sense now. Throws on temporary failures, so the workflow step retries it. */
export async function mailClient(env: Env, id: string, kind: MailKind): Promise<string> {
  const row = await bookingById(env, id);
  if (!row || !mailEnabled(env, row.channel)) return "off";
  const now = Date.now();
  // Re-checked here because a workflow may resume long after the moment the email was about.
  const due =
    kind === "confirmed" ? row.status === "confirmed" && now - (row.paid_at ?? 0) < 2 * DAY
    : kind === "expired" ? row.status === "expired" && now - row.expires_at < DAY
    : row.status === "pending_payment" && now < row.expires_at;
  if (!due) return "not due";

  const sessions = await loadSessions(env, id);
  const mail = renderMail(
    kind,
    {
      ...row,
      lang: row.lang ?? (/^(spain|españa|espanya)$/i.test(row.country.trim()) ? "es" : "en"),
      quote: JSON.parse(row.quote_json) as Quote,
      sessions: sessions.map((s) => ({ date: s.date, start: epochToLocalTime(s.start_ms) })),
    },
    env.SITE_URL,
  );
  const res = await fetch(env.RESEND_API_URL ?? "https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json", "idempotency-key": `${id}-${kind}` },
    body: JSON.stringify({
      from: `Litus Piano <${env.NOTIFY_FROM}>`,
      to: [row.client_email],
      ...(env.CLIENT_REPLY_TO ? { reply_to: env.CLIENT_REPLY_TO } : {}),
      ...mail,
    }),
  });
  if (res.ok) return "sent";
  const detail = `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`;
  if (res.status === 429 || res.status >= 500) throw new Error(detail);
  console.error("client email rejected", id, kind, detail); // bad address, bad key…: retrying would not help
  return "rejected";
}
