// Public web pages and JSON API for assistants that browse instead of using MCP (ChatGPT, Claude, Grok,
// Perplexity, Gemini without the connector): live free dates, exact quotes and an online booking form.
// Everything is computed on request from the same logic as the MCP tools; nothing runs on a schedule.
import { ARTIST, BOOKING_RULES, CANCELLATION_POLICY, SERVICES, TRAVEL_ZONES, VAT_NOTE, type ServiceId, type TravelZoneId } from "./config";
import type { Env } from "./env";
import { type BookingInput, checkAvailability, holdSlot, quote, type Quote, requestBooking, UserError } from "./logic";
import { layout } from "./pages";
import { addDays, todayLocal } from "./time";

export const SERVICE_IDS = Object.keys(SERVICES) as ServiceId[];
export const ZONE_IDS = Object.keys(TRAVEL_ZONES) as TravelZoneId[];

export const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function pick<T extends string>(v: string | null, allowed: readonly T[], fallback: T): T {
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}
function num(v: string | null | undefined): number | undefined {
  if (v === null || v === undefined || v.trim() === "") return undefined;
  const n = Number(v.replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

const serviceLabel = (id: ServiceId) => `${SERVICES[id].name} · ${SERVICES[id].price} € / ${SERVICES[id].unit}`;
const zoneLabel = (id: TravelZoneId) => {
  const z = TRAVEL_ZONES[id];
  return `${z.name} · ${z.fee === null ? "quoted" : z.fee === 0 ? "no travel fee" : `+${z.fee} €`}${z.accommodation_extra ? " + accommodation" : ""}`;
};

export function bookUrl(base: string, p: Record<string, string | number | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "") q.set(k, String(v));
  return `${base}/book?${q}`;
}

// ------------------------------------------------------------------ availability

export interface AvailabilityQuery {
  service: ServiceId;
  hours?: number;
  from: string;
  to: string;
}

export function availabilityQuery(p: URLSearchParams): AvailabilityQuery {
  const service = pick(p.get("service"), SERVICE_IDS, "ambient");
  const hours = service === "hourly" ? (num(p.get("hours")) ?? 1) : undefined;
  const from = p.get("from") ?? p.get("date") ?? todayLocal();
  const to = p.get("to") ?? p.get("date") ?? addDays(from, 59);
  return { service, hours, from, to };
}

export async function availabilityJson(env: Env, base: string, q: AvailabilityQuery) {
  const a = await checkAvailability(env, q.service, q.from, q.to, q.hours);
  return {
    artist: ARTIST.name,
    ...a,
    available_days: a.available_days.map((d) => ({
      ...d,
      book_url: bookUrl(base, { service: q.service, hours: q.hours, date: d.date, time: firstTime(d.start_times) }),
    })),
    prices: Object.values(SERVICES).map((s) => ({ service: s.id, name: s.name, price_eur: s.price, unit: s.unit })),
    travel: Object.values(TRAVEL_ZONES).map((z) => ({ zone: z.id, name: z.name, fee_eur: z.fee, accommodation_extra: z.accommodation_extra })),
    how_to_book: `Open book_url (online form, ${BOOKING_RULES.deposit_eur} EUR deposit on SumUp) or use the MCP server ${base}/mcp.`,
  };
}

const firstTime = (summary: string) => summary.split(/[–,]/)[0].trim();

function serviceForm(action: string, q: { service: ServiceId; hours?: number; from?: string; zone?: TravelZoneId }, withZone: boolean): string {
  return `<form method="get" action="${action}" class="row">
<label>Service<br><select name="service">${SERVICE_IDS.map((id) => `<option value="${id}"${id === q.service ? " selected" : ""}>${esc(serviceLabel(id))}</option>`).join("")}</select></label>
<label>Hours (hourly)<br><input name="hours" type="number" min="1" max="4" step="0.5" value="${esc(q.hours ?? "")}"></label>
${withZone ? `<label>Place<br><select name="zone">${ZONE_IDS.map((id) => `<option value="${id}"${id === q.zone ? " selected" : ""}>${esc(zoneLabel(id))}</option>`).join("")}</select></label>` : `<label>From<br><input name="from" type="date" value="${esc(q.from ?? "")}"></label>`}
<button>Update</button></form>`;
}

export async function availabilityPage(env: Env, base: string, q: AvailabilityQuery): Promise<string> {
  let body: string;
  try {
    const a = await availabilityJson(env, base, q);
    const rows = a.available_days
      .map(
        (d) =>
          `<tr><td>${d.date}</td><td>${d.weekday}${d.holiday ? ` <span class="muted">(${esc(d.holiday)})</span>` : ""}</td><td>${esc(d.start_times)}</td><td><a href="${esc(d.book_url)}">Book</a></td></tr>`,
      )
      .join("");
    body = `<p>${a.available_days.length} free days for <b>${esc(SERVICES[q.service].name)}</b> (${a.duration_minutes} min) between ${a.range.from} and ${a.range.to}, read live from Litus's calendar. Times are start times (Europe/Madrid).</p>
${a.notes.map((n) => `<p class="muted">${esc(n)}</p>`).join("")}
<table><tr><th>Date</th><th>Day</th><th>Free start times</th><th></th></tr>${rows || `<tr><td colspan="4">No free dates in this range.</td></tr>`}</table>
<p class="muted">${esc(a.disclaimer)} ${esc(a.start_time_step)}</p>`;
  } catch (e) {
    body = `<p><b>${esc(e instanceof UserError ? e.message : "Availability is temporarily unavailable. Please try again later.")}</b></p>`;
  }
  return layout(
    "Litus Piano · free dates (live) · pianist in Barcelona",
    `<p class="eyebrow">Litus Piano · pianist in Barcelona</p>
<h1>Free dates, live</h1>
<p>Fechas libres en tiempo real de Litus Piano para bodas, eventos, hoteles y conciertos a la luz de las velas. Free dates of pianist Litus Piano (Barcelona, Catalonia, Spain and Europe).</p>
${serviceForm("/availability", q, false)}
${body}
<h2>Prices</h2>${priceTable()}
<p><a href="/quote">Exact quote with travel</a> · <a href="/book">Book online</a> · <a href="/">Book from Claude or ChatGPT (MCP)</a></p>`,
    { noindexForm: false },
  );
}

export async function availabilityMarkdown(env: Env, base: string, q: AvailabilityQuery): Promise<string> {
  try {
    const a = await availabilityJson(env, base, q);
    return [
      `# Litus Piano · free dates (live)`,
      ``,
      `${SERVICES[q.service].name} (${a.duration_minutes} min), ${a.range.from} to ${a.range.to}, Europe/Madrid. Read live from the calendar.`,
      ...a.notes.map((n) => `> ${n}`),
      ``,
      `| Date | Day | Free start times | Book |`,
      `|---|---|---|---|`,
      ...a.available_days.map((d) => `| ${d.date} | ${d.weekday}${d.holiday ? ` (${d.holiday})` : ""} | ${d.start_times} | ${d.book_url} |`),
      ``,
      a.disclaimer,
      ``,
      `Change the query: ${base}/availability?service=candle_night|ambient|hourly|residency&hours=1-4&from=YYYY-MM-DD&to=YYYY-MM-DD`,
      ``,
      priceMarkdown(),
    ].join("\n");
  } catch (e) {
    return `# Litus Piano · free dates\n\n${e instanceof UserError ? e.message : "Availability is temporarily unavailable."}`;
  }
}

// ------------------------------------------------------------------ prices and quotes

function priceTable(): string {
  return `<table>${Object.values(SERVICES)
    .map((s) => `<tr><td><b>${esc(s.name)}</b><br><span class="muted">${esc(s.summary)}</span></td><td>${s.price} € / ${s.unit}</td></tr>`)
    .join("")}</table>
<table>${Object.values(TRAVEL_ZONES)
    .map((z) => `<tr><td>${esc(z.name)}</td><td>${z.fee === null ? "quoted case by case" : z.fee === 0 ? "no travel fee" : `+${z.fee} €`}${z.accommodation_extra ? " + accommodation" : ""}</td></tr>`)
    .join("")}</table><p class="muted">${esc(VAT_NOTE)}</p>`;
}

export function priceMarkdown(): string {
  return [
    `## Prices (EUR, excluding VAT)`,
    ``,
    ...Object.values(SERVICES).map((s) => `- ${s.name}: ${s.price} EUR per ${s.unit}. ${s.summary}`),
    ``,
    `## Travel`,
    ``,
    ...Object.values(TRAVEL_ZONES).map((z) => `- ${z.name}: ${z.fee === null ? "quoted case by case" : `+${z.fee} EUR`}${z.accommodation_extra ? " + accommodation" : ""} (${z.description})`),
    ``,
    VAT_NOTE,
  ].join("\n");
}

export interface QuoteQuery {
  service: ServiceId;
  zone: TravelZoneId;
  hours?: number;
  sessions?: number;
}

export function quoteQuery(p: URLSearchParams): QuoteQuery {
  const service = pick(p.get("service"), SERVICE_IDS, "candle_night");
  return {
    service,
    zone: pick(p.get("zone"), ZONE_IDS, "barcelona_city"),
    hours: service === "hourly" ? (num(p.get("hours")) ?? 1) : undefined,
    sessions: service === "residency" ? (num(p.get("sessions")) ?? SERVICES.residency.min_sessions) : undefined,
  };
}

export function quoteJson(base: string, q: QuoteQuery): Quote & { book_url: string; availability_url: string } {
  const r = quote(q.service, q.zone, q.hours, q.sessions);
  return {
    ...r,
    book_url: bookUrl(base, { service: q.service, hours: q.hours, sessions: q.sessions, zone: q.zone }),
    availability_url: `${base}/availability?service=${q.service}${q.hours ? `&hours=${q.hours}` : ""}`,
  };
}

function quoteLines(r: Quote): string[] {
  return [
    `${r.service_name}: ${r.units} × ${r.unit_price} € = ${r.performance_fee} €`,
    `Travel (${r.travel.zone_name}): ${r.travel.total === null ? "quoted case by case" : `${r.travel.total} €`}${r.travel.trips > 1 ? ` (${r.travel.trips} trips)` : ""}`,
    `Total: ${r.total_note}`,
    `Deposit to confirm the date: ${r.deposit} € (deducted from the invoice)`,
    r.travel.accommodation,
    ...r.format_notes,
  ];
}

export function quotePage(base: string, q: QuoteQuery, asked: boolean): string {
  let body = "";
  if (asked) {
    try {
      const r = quoteJson(base, q);
      body = `<h2>Your quote</h2><ul>${quoteLines(r).map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
<p><a href="${esc(r.availability_url)}">See free dates</a> · <a href="${esc(r.book_url)}">Book online</a></p>`;
    } catch (e) {
      body = `<p><b>${esc(e instanceof UserError ? e.message : "Could not compute the quote.")}</b></p>`;
    }
  }
  return layout(
    "Litus Piano · quote · pianist in Barcelona",
    `<p class="eyebrow">Litus Piano · pianist in Barcelona</p><h1>Quote</h1>
<p>Precio exacto con desplazamiento · Exact price including travel. Prices exclude VAT.</p>
<form method="get" action="/quote" class="row">
<label>Service<br><select name="service">${SERVICE_IDS.map((id) => `<option value="${id}"${id === q.service ? " selected" : ""}>${esc(serviceLabel(id))}</option>`).join("")}</select></label>
<label>Hours (hourly)<br><input name="hours" type="number" min="1" max="4" step="0.5" value="${esc(q.hours ?? "")}"></label>
<label>Sessions (residency)<br><input name="sessions" type="number" min="${SERVICES.residency.min_sessions}" max="${SERVICES.residency.max_sessions}" value="${esc(q.sessions ?? "")}"></label>
<label>Place<br><select name="zone">${ZONE_IDS.map((id) => `<option value="${id}"${id === q.zone ? " selected" : ""}>${esc(zoneLabel(id))}</option>`).join("")}</select></label>
<button>Calculate</button></form>
${body}
<h2>All prices</h2>${priceTable()}`,
    { noindexForm: false },
  );
}

export function quoteMarkdown(base: string, q: QuoteQuery, asked: boolean): string {
  const head = `# Litus Piano · quote\n\nQuery: ${base}/quote?service=candle_night|ambient|hourly|residency&zone=${ZONE_IDS.join("|")}&hours=1-4&sessions=2-12\n`;
  if (!asked) return `${head}\n${priceMarkdown()}`;
  try {
    const r = quoteJson(base, q);
    return `${head}\n${quoteLines(r).map((l) => `- ${l}`).join("\n")}\n\nFree dates: ${r.availability_url}\nBook: ${r.book_url}\n\n${priceMarkdown()}`;
  } catch (e) {
    return `${head}\n${e instanceof UserError ? e.message : "Could not compute the quote."}`;
  }
}

// ------------------------------------------------------------------ booking form

type FormValues = Record<string, string>;

export function bookFormValues(p: URLSearchParams): FormValues {
  const v: FormValues = {};
  for (const k of ["service", "hours", "sessions", "every_weeks", "piano", "date", "time", "zone", "city", "country", "venue", "name", "email", "phone", "organization", "event_type", "notes"]) {
    const x = p.get(k);
    if (x) v[k] = x.slice(0, 500);
  }
  return v;
}

/**
 * The plain form: no JavaScript, everything prefillable from the URL, for assistants that browse. People are taken to the
 * website's step-by-step form (`forward` = its address, run by a nonce-protected script).
 */
export function bookPage(v: FormValues, error?: string, forward?: { url: string; nonce: string }): string {
  const service = pick(v.service ?? null, SERVICE_IDS, "candle_night");
  const zone = pick(v.zone ?? null, ZONE_IDS, "barcelona_city");
  const f = (name: string, label: string, type = "text", extra = "") =>
    `<label>${label}<br><input name="${name}" type="${type}" value="${esc(v[name] ?? "")}" ${extra}></label>`;
  return layout(
    "Litus Piano · book online",
    `${forward ? `<script nonce="${forward.nonce}">location.replace(${JSON.stringify(forward.url).replace(/</g, "\\u003c")})</script>` : ""}<p class="eyebrow">Litus Piano · pianist in Barcelona</p><h1>Reservar · Book</h1>
<p>Guarda la fecha ${BOOKING_RULES.hold_hours} h y paga una señal de ${BOOKING_RULES.deposit_eur} € con SumUp (se descuenta de la factura). The date is held for ${BOOKING_RULES.hold_hours} h; pay the ${BOOKING_RULES.deposit_eur} € deposit on SumUp to confirm it. <a href="/availability?service=${service}">See free dates</a>.</p>
${error ? `<p class="error"><b>${esc(error)}</b></p>` : ""}
<form method="post" action="/book" class="book" toolname="book_litus_piano" tooldescription="Request a booking with pianist Litus Piano and get the SumUp deposit link">
<label>Servicio · Service<br><select name="service">${SERVICE_IDS.map((id) => `<option value="${id}"${id === service ? " selected" : ""}>${esc(serviceLabel(id))}</option>`).join("")}</select></label>
${f("hours", "Horas · Hours (hourly, 1–4)", "number", 'min="1" max="4" step="0.5"')}
${f("sessions", `Sesiones del primer bloque · Sessions in the first block (residency, ${SERVICES.residency.min_sessions}–${SERVICES.residency.max_sessions})`, "number", `min="${SERVICES.residency.min_sessions}" max="${SERVICES.residency.max_sessions}"`)}
<label>Frecuencia · Frequency (residency)<br><select name="every_weeks"><option value="2"${v.every_weeks === "1" ? "" : " selected"}>Cada 2 semanas · Every two weeks</option><option value="1"${v.every_weeks === "1" ? " selected" : ""}>Cada semana · Every week</option></select></label>
<label>Piano (residency)<br><select name="piano"><option value="litus"${v.piano === "venue" ? "" : " selected"}>Incluido: Litus trae su piano de cola digital · Included: Litus brings his digital grand piano</option><option value="venue"${v.piano === "venue" ? " selected" : ""}>El del local · The venue's own piano</option></select></label>
${f("date", "Fecha · Date", "date", "required")}
${f("time", "Hora de inicio · Start time (Europe/Madrid)", "time", 'required step="1800"')}
<label>Zona · Place<br><select name="zone">${ZONE_IDS.map((id) => `<option value="${id}"${id === zone ? " selected" : ""}>${esc(zoneLabel(id))}</option>`).join("")}</select></label>
${f("city", "Ciudad · City", "text", "required")}
${f("country", "País · Country", "text", `required placeholder="Spain"`)}
${f("venue", "Lugar · Venue (optional)")}
${f("name", "Nombre · Your name", "text", 'required autocomplete="name"')}
${f("email", "Email", "email", 'required autocomplete="email"')}
${f("phone", "Teléfono · Phone (optional)", "tel", 'autocomplete="tel"')}
${f("organization", "Empresa · Company (optional)")}
${f("event_type", "Tipo de evento · Event (wedding, dinner, hotel…)")}
<label>Notas · Notes<br><textarea name="notes" rows="3">${esc(v.notes ?? "")}</textarea></label>
<label class="hp" aria-hidden="true">Website<br><input name="website" tabindex="-1" autocomplete="off"></label>
<details><summary>Cancelación · Cancellation policy</summary><ul>${CANCELLATION_POLICY.map((c) => `<li>${esc(c)}</li>`).join("")}</ul></details>
<label class="check"><input type="checkbox" name="accept" value="yes" required> Acepto la política de cancelación · I accept the cancellation policy</label>
<button>Reservar y pagar la señal · Book and pay the deposit</button>
</form>
<p class="muted">${esc(VAT_NOTE)} El cliente pone el piano y la sala, salvo en la residencia, donde Litus trae su piano. The client provides the piano and the venue, except for residencies, where Litus brings his piano.</p>`,
    { noindexForm: true },
  );
}

function bookingInput(v: FormValues): BookingInput {
  const service = pick(v.service ?? null, SERVICE_IDS, "candle_night");
  const input: BookingInput = {
    service,
    date: v.date ?? "",
    start_time: (v.time ?? "").slice(0, 5),
    hours: service === "hourly" ? num(v.hours) : undefined,
    sessions: service === "residency" ? num(v.sessions) : undefined,
    every_weeks: service === "residency" ? num(v.every_weeks) : undefined,
    piano: service === "residency" ? (v.piano === "venue" ? "venue" : "litus") : undefined,
    travel_zone: pick(v.zone ?? null, ZONE_IDS, "barcelona_city"),
    city: v.city ?? "",
    country: v.country || "Spain",
    venue_name: v.venue || undefined,
    client_name: v.name ?? "",
    client_email: v.email ?? "",
    client_phone: v.phone || undefined,
    organization: v.organization || undefined,
    event_type: v.event_type || undefined,
    notes: v.notes || undefined,
    accept_cancellation_policy: v.accept === "yes",
  };
  if (!input.city || !input.client_name) throw new UserError("Please fill in the city and your name.", "missing");
  return input;
}

export async function submitBooking(env: Env, form: FormData): Promise<{ ok: true; html: string } | { ok: false; html: string }> {
  const v: FormValues = {};
  for (const [k, x] of form.entries()) if (typeof x === "string") v[k] = x.trim().slice(0, 1000);
  if (v.website) return { ok: false, html: bookPage(v, "The request could not be sent.") }; // honeypot
  try {
    const input = bookingInput(v);
    const r = await requestBooking(env, input, "web");
    const pay = "payment_url" in r.deposit ? r.deposit.payment_url : undefined;
    return {
      ok: true,
      html: layout(
        "Litus Piano · booking request",
        `<p class="eyebrow">Litus Piano</p><h1>Fecha reservada 48 h · Date on hold</h1>
<p>Reserva <b>${esc(r.booking_id)}</b> · ${esc(r.service)} · ${r.sessions.map(esc).join("; ")} (Europe/Madrid)</p>
<p>${esc(r.quote.total_note)}</p>
<p>Paga la señal de ${r.deposit.amount} € antes de ${esc(r.hold_expires_at)} para confirmar la fecha. Pay the ${r.deposit.amount} € deposit before ${esc(r.hold_expires_at)} to confirm it.</p>
${pay ? `<p><a class="btn" href="${esc(pay)}">Pagar la señal con SumUp · Pay the deposit</a></p>` : ""}
<p class="muted">Guarda el número de reserva. Litus te escribirá para los detalles (piano, sala, repertorio). Keep the booking number; Litus will contact you about the details.</p>`,
        { noindexForm: true },
      ),
    };
  } catch (e) {
    return { ok: false, html: bookPage(v, e instanceof UserError ? e.message : "The booking service is not responding. Nothing was charged. Please try again in a few minutes.") };
  }
}

// ------------------------------------------------------------------ JSON API of the website's booking page (/reservar/)

type Json = Record<string, unknown>;

/** Text fields of a JSON body, trimmed and capped like the plain form's. */
export function jsonValues(body: Json): FormValues {
  const v: FormValues = {};
  for (const [k, x] of Object.entries(body)) if (typeof x === "string" || typeof x === "number") v[k] = String(x).trim().slice(0, 1000);
  return v;
}

/** Short hash of the visitor's network (IPv6: its /64). Only used to cap simultaneous holds; deleted with the hold. */
async function visitorId(ip: string): Promise<string> {
  const net = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${todayLocal()}|${net}`)));
  return [...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function holdJson(env: Env, body: Json, ip: string) {
  const v = jsonValues(body);
  const service = pick(v.service ?? null, SERVICE_IDS, "candle_night");
  return holdSlot(
    env,
    {
      service,
      date: v.date ?? "",
      start_time: v.time ?? "",
      hours: service === "hourly" ? num(v.hours) : undefined,
      sessions: service === "residency" ? num(v.sessions) : undefined,
      every_weeks: service === "residency" ? num(v.every_weeks) : undefined,
    },
    await visitorId(ip),
    v.hold,
  );
}

const LANGS = ["es", "en", "fr", "de", "it", "nl", "sv", "da", "no", "fi"] as const;

export async function bookJson(env: Env, body: Json): Promise<{ booking_id: string }> {
  const v = jsonValues(body);
  if (v.website) throw new UserError("The request could not be sent."); // honeypot
  const lang = pick(v.lang ?? null, LANGS, "en");
  const r = await requestBooking(env, { ...bookingInput(v), language: lang }, "web", {
    holdToken: v.hold,
    returnUrl: (id) => `${env.SITE_URL}/reservar/?ref=${id}&lang=${lang}`,
  });
  return { booking_id: r.booking_id };
}
