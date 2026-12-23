// Pricing, availability and booking lifecycle. Deterministic: no LLM involved.
import {
  BOOKING_RULES,
  CANCELLATION_POLICY,
  CURRENCY,
  EASTER_HOLIDAYS,
  HOLIDAY_HOURS,
  HOLIDAYS,
  RESIDENCY,
  SCHEDULE,
  SERVICES,
  TRAVEL_ZONES,
  VAT_NOTE,
  type ServiceId,
  type TravelZoneId,
} from "./config";
import type { Env } from "./env";
import { busyIntervals, deleteEvent, insertEvent, patchEvent } from "./google";
import { mailEnabled } from "./mail";
import { notifyLitus } from "./notify";
import { checkoutStatus, createCheckout, deactivateCheckout, paymentsConfigured } from "./sumup";
import { pokeBooking, startBookingFlow } from "./workflow";
import {
  addDays,
  daysBetween,
  epochToLocalDate,
  epochToLocalIso,
  epochToLocalTime,
  isValidDate,
  isValidTime,
  localToEpoch,
  minutesOf,
  overlaps,
  timeOf,
  todayLocal,
  weekday,
  WEEKDAY_NAMES,
  type Interval,
} from "./time";

/** An error whose message is safe and useful to show to the client. */
export class UserError extends Error {
  /** `code` lets the website show its own translated message. */
  constructor(message: string, readonly code: string = "invalid") {
    super(message);
  }
}

// ---------------------------------------------------------------- pricing

export interface Quote {
  service: ServiceId;
  service_name: string;
  unit_price: number;
  unit: string;
  units: number;
  performance_fee: number;
  travel: {
    zone: TravelZoneId;
    zone_name: string;
    fee_per_trip: number | null;
    trips: number;
    total: number | null;
    accommodation: string;
  };
  total_excl_vat: number | null;
  total_note: string;
  deposit: number;
  balance_excl_vat: number | null;
  currency: string;
  vat: string;
  includes?: string[];
  client_provides: string[];
  residency?: { commitment: string; frequency: string; venue_piano_option: string; availability: string };
  format_notes: string[];
}

export function durationMinutes(service: ServiceId, hours?: number): number {
  const s = SERVICES[service];
  if (s.unit === "hour") return Math.round(validHours(hours) * 60);
  return s.duration_minutes!;
}

function validHours(hours?: number): number {
  const s = SERVICES.hourly;
  if (hours === undefined || hours === null) throw new UserError("`hours` is required for the hourly service (1 to 4, in steps of 0.5).");
  if (hours < s.min_hours! || hours > s.max_hours! || Math.round(hours * 2) !== hours * 2) {
    throw new UserError(`\`hours\` must be between ${s.min_hours} and ${s.max_hours}, in steps of 0.5.`);
  }
  return hours;
}

function validSessions(service: ServiceId, sessions?: number): number {
  const s = SERVICES[service];
  if (s.unit !== "session") return 1;
  const n = sessions ?? s.min_sessions!;
  if (!Number.isInteger(n) || n < s.min_sessions! || n > s.max_sessions!) {
    throw new UserError(
      `A residency booking covers the first block of ${s.min_sessions} to ${s.max_sessions} sessions (every week or every two weeks). The following months are arranged directly with Litus.`,
    );
  }
  return n;
}

/** What a client must know about a format before booking it. */
export function formatNotes(service: ServiceId): string[] {
  const notes: string[] = [];
  if (service === "candle_night") {
    notes.push(
      "Candle Night needs a dark or dimmed room lit by candles: best after sunset or indoors with the lights off. For a daytime event, the live piano ambience service fits better.",
    );
  }
  if (service === "residency") {
    notes.push(
      "Piano included: Litus brings his digital grand piano and leaves it at the venue while the residency lasts, with no extra cost for moving it.",
      RESIDENCY.commitment,
      RESIDENCY.venue_piano_option,
      RESIDENCY.availability,
    );
  } else {
    notes.push(`The client provides the piano (${SERVICES[service].client_provides[0]}).`);
  }
  return notes;
}

export function quote(service: ServiceId, zone: TravelZoneId, hours?: number, sessions?: number): Quote {
  const s = SERVICES[service];
  const z = TRAVEL_ZONES[zone];
  const units = s.unit === "hour" ? validHours(hours) : validSessions(service, sessions);
  const trips = s.unit === "session" ? units : 1;
  const performance_fee = s.price * units;
  const travelTotal = z.fee === null ? null : z.fee * trips;
  const total = travelTotal === null ? null : performance_fee + travelTotal;
  return {
    service,
    service_name: s.name,
    unit_price: s.price,
    unit: s.unit,
    units,
    performance_fee,
    travel: {
      zone,
      zone_name: z.name,
      fee_per_trip: z.fee,
      trips,
      total: travelTotal,
      accommodation: z.accommodation_extra
        ? "Accommodation is not included: the client books it or it is added at cost."
        : "No accommodation needed.",
    },
    total_excl_vat: total,
    total_note:
      total === null
        ? `From ${performance_fee} EUR plus travel, which Litus quotes case by case for performances outside Spain.`
        : `${total} EUR excluding VAT.`,
    deposit: BOOKING_RULES.deposit_eur,
    balance_excl_vat: total === null ? null : total - BOOKING_RULES.deposit_eur,
    currency: CURRENCY,
    vat: VAT_NOTE,
    ...(s.includes ? { includes: s.includes } : {}),
    client_provides: s.client_provides,
    ...(service === "residency"
      ? {
          residency: {
            commitment: RESIDENCY.commitment,
            frequency: RESIDENCY.frequency,
            venue_piano_option: RESIDENCY.venue_piano_option,
            availability: RESIDENCY.availability,
          },
        }
      : {}),
    format_notes: formatNotes(service),
  };
}

// ----------------------------------------------------------- availability

interface DayAvailability {
  date: string;
  weekday: string;
  holiday?: string;
  start_times: string[];
}

/** Easter Sunday (Gregorian, anonymous algorithm) as "YYYY-MM-DD". */
export function easterSunday(year: number): string {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Movable holidays of a year: date → name. */
export function easterHolidays(year: number): Record<string, string> {
  const easter = easterSunday(year);
  const out: Record<string, string> = {};
  for (const [offset, name] of Object.entries(EASTER_HOLIDAYS)) out[addDays(easter, Number(offset))] = name;
  return out;
}

/** Name of the public holiday on a date (fixed or Easter-based), if any. */
export function holidayName(date: string): string | undefined {
  return HOLIDAYS[date.slice(5)] ?? easterHolidays(Number(date.slice(0, 4)))[date];
}

/** Working hours on a date: the weekday's, or the weekend ones on a public holiday. */
export function hoursFor(date: string): { start: string; end: string } | undefined {
  return holidayName(date) ? HOLIDAY_HOURS : SCHEDULE[weekday(date)];
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "25 December" for "12-25". */
export function holidayLabel(mmdd: string): string {
  const [m, d] = mmdd.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}

export const SCHEDULE_TEXT =
  "Monday to Friday 18:00–23:00; Saturday, Sunday and public holidays (" +
  Object.keys(HOLIDAYS).map(holidayLabel).join(", ") +
  ", plus Good Friday, Easter Monday and Whit Monday" +
  `) ${HOLIDAY_HOURS.start}–${HOLIDAY_HOURS.end} (performance must end by 23:00).`;

function bookableWindow(now = Date.now()): { first: string; last: string } {
  const today = todayLocal(now);
  return { first: addDays(today, BOOKING_RULES.min_notice_days), last: addDays(today, BOOKING_RULES.max_advance_days) };
}

async function openSessions(env: Env, fromDate: string, toDate: string): Promise<{ date: string; start_ms: number; end_ms: number }[]> {
  const r = await env.DB.prepare(
    `SELECT s.date, s.start_ms, s.end_ms FROM booking_sessions s JOIN bookings b ON b.id = s.booking_id
     WHERE b.status IN ('pending_payment','confirmed') AND s.date BETWEEN ? AND ?`,
  )
    .bind(fromDate, toDate)
    .all<{ date: string; start_ms: number; end_ms: number }>();
  return r.results;
}

interface Busy {
  intervals: Interval[];
  bookedDays: Set<string>;
}

/** Live 15-minute holds of the web form. Expired rows are ignored and swept on the way: no scheduled job. */
async function openHolds(env: Env, fromDate: string, toDate: string, exceptToken?: string) {
  const now = Date.now();
  const r = await env.DB.prepare("SELECT token, date, start_ms, end_ms, expires_at FROM holds WHERE expires_at <= ? OR date BETWEEN ? AND ?")
    .bind(now, fromDate, toDate)
    .all<{ token: string; date: string; start_ms: number; end_ms: number; expires_at: number }>();
  if (r.results.some((h) => h.expires_at <= now)) await env.DB.prepare("DELETE FROM holds WHERE expires_at <= ?").bind(now).run();
  return r.results.filter((h) => h.expires_at > now && h.token !== exceptToken);
}

async function loadBusy(env: Env, fromDate: string, toDate: string, ownHold?: string): Promise<Busy> {
  const from = localToEpoch(fromDate, "00:00");
  const to = localToEpoch(addDays(toDate, 1), "00:00");
  let intervals: Interval[];
  try {
    intervals = await busyIntervals(env, from, to);
  } catch (e) {
    console.error(e);
    throw new UserError(
      "Litus's calendar cannot be read right now, so availability cannot be confirmed. Please try again in a few minutes, or contact Litus through https://candlenightpiano.com.",
      "unavailable",
    );
  }
  const sessions = [...(await openSessions(env, fromDate, toDate)), ...(await openHolds(env, fromDate, toDate, ownHold))];
  const bookedDays = new Set<string>();
  const perDay = new Map<string, number>();
  for (const s of sessions) {
    intervals.push({ start: s.start_ms, end: s.end_ms });
    perDay.set(s.date, (perDay.get(s.date) ?? 0) + 1);
  }
  for (const [d, n] of perDay) if (n >= BOOKING_RULES.max_performances_per_day) bookedDays.add(d);
  return { intervals, bookedDays };
}

function slotFree(busy: Busy, date: string, start: string, minutes: number): boolean {
  if (busy.bookedDays.has(date)) return false;
  const s = localToEpoch(date, start);
  const e = s + minutes * 60000;
  const buf = BOOKING_RULES.buffer_minutes * 60000;
  const want = { start: s - buf, end: e + buf };
  return !busy.intervals.some((b) => overlaps(want, b));
}

function withinSchedule(date: string, start: string, minutes: number): boolean {
  const w = hoursFor(date);
  if (!w) return false;
  const st = minutesOf(start);
  return st >= minutesOf(w.start) && st + minutes <= minutesOf(w.end);
}

function candidateStarts(date: string, minutes: number): string[] {
  const w = hoursFor(date);
  if (!w) return [];
  const out: string[] = [];
  for (let t = minutesOf(w.start); t + minutes <= minutesOf(w.end); t += BOOKING_RULES.slot_step_minutes) out.push(timeOf(t));
  return out;
}

/** Collapses ["18:00","18:30","19:00","21:00"] into "18:00–19:00, 21:00". */
export function summarizeTimes(times: string[]): string {
  const step = BOOKING_RULES.slot_step_minutes;
  const parts: string[] = [];
  let i = 0;
  while (i < times.length) {
    let j = i;
    while (j + 1 < times.length && minutesOf(times[j + 1]) - minutesOf(times[j]) === step) j++;
    parts.push(i === j ? times[i] : `${times[i]}–${times[j]}`);
    i = j + 1;
  }
  return parts.join(", ");
}

export async function checkAvailability(
  env: Env,
  service: ServiceId,
  dateFrom: string,
  dateTo: string | undefined,
  hours?: number,
) {
  if (!isValidDate(dateFrom)) throw new UserError("`date_from` must be a date in YYYY-MM-DD format.");
  const to = dateTo ?? dateFrom;
  if (!isValidDate(to)) throw new UserError("`date_to` must be a date in YYYY-MM-DD format.");
  if (daysBetween(dateFrom, to) < 0) throw new UserError("`date_to` must be on or after `date_from`.");
  if (daysBetween(dateFrom, to) >= BOOKING_RULES.max_range_days) {
    throw new UserError(`Ask for at most ${BOOKING_RULES.max_range_days} days at a time.`);
  }
  const minutes = durationMinutes(service, hours);
  const win = bookableWindow();
  const from = daysBetween(win.first, dateFrom) < 0 ? win.first : dateFrom;
  const until = daysBetween(to, win.last) < 0 ? win.last : to;
  const notes: string[] = [];
  if (from !== dateFrom) notes.push(`Bookings need at least ${BOOKING_RULES.min_notice_days} days' notice: the earliest bookable date is ${win.first}.`);
  if (until !== to) notes.push(`Bookings are accepted up to ${BOOKING_RULES.max_advance_days} days ahead (until ${win.last}).`);

  const days: DayAvailability[] = [];
  let unavailable = 0;
  if (daysBetween(from, until) >= 0) {
    const busy = await loadBusy(env, from, until);
    for (let d = from; daysBetween(d, until) >= 0; d = addDays(d, 1)) {
      const starts = candidateStarts(d, minutes).filter((t) => slotFree(busy, d, t, minutes));
      if (starts.length) days.push({ date: d, weekday: WEEKDAY_NAMES[weekday(d)], holiday: holidayName(d), start_times: starts });
      else unavailable++;
    }
  }
  if (service === "residency") {
    notes.push(
      "A residency repeats on the same weekday and time, every week or every two weeks; request_booking checks every session before accepting it.",
    );
  }
  return {
    service,
    duration_minutes: minutes,
    timezone: "Europe/Madrid",
    range: { from: dateFrom, to },
    available_days: days.map((d) => ({
      date: d.date,
      weekday: d.weekday,
      ...(d.holiday ? { holiday: `${d.holiday}: weekend hours` } : {}),
      start_times: summarizeTimes(d.start_times),
    })),
    unavailable_days: unavailable,
    schedule: SCHEDULE_TEXT,
    start_time_step: `Performances start on the hour or half hour (every ${BOOKING_RULES.slot_step_minutes} minutes) within each range.`,
    format_notes: formatNotes(service),
    notes,
    disclaimer:
      "Availability is live from Litus's calendar but only guaranteed once the deposit of a booking request is paid.",
  };
}

// ---------------------------------------------------------------- booking

export interface BookingInput {
  service: ServiceId;
  date: string;
  start_time: string;
  hours?: number;
  sessions?: number;
  /** Residency only: 1 = every week, 2 = every two weeks (default). */
  every_weeks?: number;
  /** Residency only: "litus" = Litus brings his piano (default); "venue" = the venue's own piano. */
  piano?: "litus" | "venue";
  travel_zone: TravelZoneId;
  city: string;
  country: string;
  venue_name?: string;
  venue_address?: string;
  client_name: string;
  client_email: string;
  client_phone?: string;
  organization?: string;
  event_type?: string;
  notes?: string;
  accept_cancellation_policy: boolean;
  /** Language of the web form, so Litus knows how to write to the client. */
  language?: string;
}

/** Extras of the web form: its own 15-minute hold and where SumUp sends the client back. */
export interface WebOptions {
  holdToken?: string;
  returnUrl?: (bookingId: string) => string;
}

const ID_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";
function newBookingId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let s = "";
  for (const b of bytes) s += ID_ALPHABET[b % ID_ALPHABET.length];
  return `CNP-${s}`;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function everyWeeks(service: ServiceId, every?: number): number {
  if (service !== "residency") return 1;
  const n = every ?? RESIDENCY.default_every_weeks;
  if (!(RESIDENCY.frequency_weeks as readonly number[]).includes(n)) {
    throw new UserError("`every_weeks` must be 1 (every week) or 2 (every two weeks).");
  }
  return n;
}

function sessionDates(service: ServiceId, date: string, sessions?: number, every?: number): string[] {
  const n = validSessions(service, sessions);
  const step = 7 * everyWeeks(service, every);
  return Array.from({ length: n }, (_, i) => addDays(date, step * i));
}

interface Slot {
  service: ServiceId;
  date: string;
  start_time: string;
  hours?: number;
  sessions?: number;
  every_weeks?: number;
}

/** Validates date, time, notice and working hours, and returns every session of the request. */
function planSessions(slot: Slot): { minutes: number; sessions: { date: string; start_ms: number; end_ms: number }[] } {
  if (!isValidDate(slot.date)) throw new UserError("`date` must be in YYYY-MM-DD format.");
  if (!isValidTime(slot.start_time)) throw new UserError("`start_time` must be in HH:MM 24-hour format, e.g. 20:00.");
  if (minutesOf(slot.start_time) % BOOKING_RULES.slot_step_minutes !== 0) {
    throw new UserError(`\`start_time\` must be on the hour or half hour (e.g. 20:00 or 20:30).`);
  }
  const minutes = durationMinutes(slot.service, slot.hours);
  const dates = sessionDates(slot.service, slot.date, slot.sessions, slot.every_weeks);
  const win = bookableWindow();
  for (const d of dates) {
    if (daysBetween(win.first, d) < 0) {
      throw new UserError(`Bookings need at least ${BOOKING_RULES.min_notice_days} days' notice; the earliest date is ${win.first}.`, "taken");
    }
    if (daysBetween(d, win.last) < 0) throw new UserError(`Bookings are accepted until ${win.last}.`, "taken");
    if (!withinSchedule(d, slot.start_time, minutes)) {
      const w = hoursFor(d)!;
      const day = holidayName(d) ?? WEEKDAY_NAMES[weekday(d)];
      throw new UserError(
        `${fmtWhen(d, slot.start_time, minutes)} is outside Litus's hours for ${day} (${w.start}–${w.end}; the performance must end by ${w.end}).`,
        "taken",
      );
    }
  }
  const sessions = dates.map((d) => {
    const s = localToEpoch(d, slot.start_time);
    return { date: d, start_ms: s, end_ms: s + minutes * 60000 };
  });
  return { minutes, sessions };
}

/** Fails unless Litus is free for every session. `ownHold` ignores the caller's own 15-minute hold. */
async function assertFree(env: Env, slot: Slot, minutes: number, dates: string[], ownHold?: string): Promise<void> {
  const busy = await loadBusy(env, dates[0], dates[dates.length - 1], ownHold);
  const taken = dates.filter((d) => !slotFree(busy, d, slot.start_time, minutes));
  if (taken.length) {
    throw new UserError(
      `Litus is not available on ${taken.map((d) => fmtWhen(d, slot.start_time, minutes)).join("; ")}. Use check_availability to find another time.`,
      taken.includes(dates[0]) ? "taken" : "taken_series",
    );
  }
}

const HOLD_TOKEN = /^[0-9a-f]{32}$/;

/**
 * Keeps a date for one visitor of the web form while they fill it in. Replaces the visitor's previous hold.
 * The insert is a single conditional statement, so two visitors can never hold the same day.
 */
export async function holdSlot(env: Env, slot: Slot, visitor: string, previous?: string): Promise<{ token: string; seconds: number }> {
  const { minutes, sessions } = planSessions(slot);
  const old = previous && HOLD_TOKEN.test(previous) ? previous : "";
  const dates = sessions.map((s) => s.date);
  await assertFree(env, slot, minutes, dates, old);

  const now = Date.now();
  const caps = await env.DB.prepare(
    "SELECT COUNT(DISTINCT token) AS total, COUNT(DISTINCT CASE WHEN visitor = ? THEN token END) AS mine FROM holds WHERE expires_at > ? AND token <> ?",
  )
    .bind(visitor, now, old)
    .first<{ total: number; mine: number }>();
  if ((caps?.mine ?? 0) >= BOOKING_RULES.max_holds_per_visitor || (caps?.total ?? 0) >= BOOKING_RULES.max_holds_total) {
    throw new UserError("Too many dates on hold right now. The booking can still be completed without the hold.", "no_hold");
  }

  const token = crypto.randomUUID().replace(/-/g, "");
  const expires_at = now + BOOKING_RULES.form_hold_minutes * 60000;
  const rows = JSON.stringify(sessions);
  const [, ins] = await env.DB.batch([
    env.DB.prepare("DELETE FROM holds WHERE token = ?").bind(old),
    env.DB.prepare(
      `INSERT INTO holds (token, visitor, expires_at, date, start_ms, end_ms)
       SELECT ?1, ?2, ?3, json_extract(value, '$.date'), json_extract(value, '$.start_ms'), json_extract(value, '$.end_ms') FROM json_each(?4)
       WHERE NOT EXISTS (SELECT 1 FROM holds h WHERE h.expires_at > ?5 AND h.date IN (SELECT json_extract(value, '$.date') FROM json_each(?4)))
         AND NOT EXISTS (SELECT 1 FROM booking_sessions s JOIN bookings b ON b.id = s.booking_id
           WHERE b.status IN ('pending_payment','confirmed') AND s.date IN (SELECT json_extract(value, '$.date') FROM json_each(?4)))`,
    ).bind(token, visitor, expires_at, rows, now),
  ]);
  if (!ins.meta.changes) throw new UserError("Someone else is booking that date right now. Please choose another one.", "taken");
  return { token, seconds: BOOKING_RULES.form_hold_minutes * 60 }; // a duration, so a visitor's wrong clock does not matter
}

/** Residency details for Litus's calendar event, in Spanish. */
function residencyLine(input: BookingInput): string {
  if (input.service !== "residency") return "";
  const every = everyWeeks("residency", input.every_weeks);
  return `Residencia: ${every === 1 ? "cada semana" : "cada 2 semanas"} · piano: ${input.piano === "venue" ? "el del local" : "el de Litus (traslado incluido)"} · mínimo 2 sesiones/mes, sin permanencia`;
}

function fmtWhen(date: string, start: string, minutes: number): string {
  return `${WEEKDAY_NAMES[weekday(date)]} ${date}, ${start}–${timeOf(minutesOf(start) + minutes)}`;
}

/** Where a request comes from. ChatGPT plugins may not link to a checkout, so Litus forwards the link himself. */
export type Channel = "claude" | "chatgpt" | "web";

export async function requestBooking(env: Env, input: BookingInput, channel: Channel = "claude", web: WebOptions = {}) {
  if (!input.accept_cancellation_policy) {
    throw new UserError(
      "The client must read and accept the cancellation policy before requesting a booking. Show it to them (list_services_and_rates) and ask.",
    );
  }
  if (!paymentsConfigured(env)) {
    throw new UserError("Online booking is temporarily unavailable. Please contact Litus through https://candlenightpiano.com.");
  }
  const email = normalizeEmail(input.client_email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new UserError("`client_email` is not a valid email address.", "email");

  const { minutes, sessions } = planSessions(input);
  const dates = sessions.map((x) => x.date);
  const q = quote(input.service, input.travel_zone, input.hours, input.sessions);

  // Abuse limits.
  const openByEmail = await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'pending_payment' AND client_email = ?")
    .bind(email)
    .first<{ n: number }>();
  if ((openByEmail?.n ?? 0) >= BOOKING_RULES.max_open_requests_per_email) {
    throw new UserError("This email already has several unpaid booking requests. Pay or cancel one of them first.", "too_many");
  }
  const openTotal = await env.DB.prepare("SELECT COUNT(*) AS n FROM bookings WHERE status = 'pending_payment'").first<{ n: number }>();
  if ((openTotal?.n ?? 0) >= BOOKING_RULES.max_open_requests_total) {
    throw new UserError("Online booking is very busy right now. Please contact Litus through https://candlenightpiano.com.");
  }

  // Live availability for every session.
  const ownHold = web.holdToken && HOLD_TOKEN.test(web.holdToken) ? web.holdToken : undefined;
  await assertFree(env, input, minutes, dates, ownHold);

  const id = newBookingId();
  const now = Date.now();
  const expiresAt = now + (env.DEV_HOLD_SECONDS ? Number(env.DEV_HOLD_SECONDS) * 1000 : BOOKING_RULES.hold_hours * 3600000);
  const lastEnd = sessions[sessions.length - 1].end_ms;

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO bookings (id, created_at, status, service, hours, zone, city, country, venue_name, venue_address,
        client_name, client_email, client_phone, organization, event_type, notes, quote_json, deposit, expires_at, last_end, channel, lang)
       VALUES (?, ?, 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      now,
      input.service,
      input.hours ?? null,
      input.travel_zone,
      input.city.trim(),
      input.country.trim(),
      input.venue_name?.trim() || null,
      input.venue_address?.trim() || null,
      input.client_name.trim(),
      email,
      input.client_phone?.trim() || null,
      input.organization?.trim() || null,
      input.event_type?.trim() || null,
      input.notes?.trim() || null,
      JSON.stringify(q),
      q.deposit,
      expiresAt,
      lastEnd,
      channel,
      input.language ?? null,
    ),
    ...sessions.map((s) =>
      env.DB.prepare("INSERT INTO booking_sessions (booking_id, date, start_ms, end_ms) VALUES (?, ?, ?, ?)").bind(id, s.date, s.start_ms, s.end_ms),
    ),
  ]);

  // Race check: an earlier open booking on the same day wins.
  const clash = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM booking_sessions s JOIN bookings b ON b.id = s.booking_id
     WHERE b.status IN ('pending_payment','confirmed') AND b.id <> ? AND b.created_at <= ?
       AND s.date IN (${sessions.map(() => "?").join(",")})`,
  )
    .bind(id, now, ...sessions.map((s) => s.date))
    .first<{ n: number }>();
  if ((clash?.n ?? 0) > 0) {
    await env.DB.prepare("UPDATE bookings SET status = 'failed' WHERE id = ?").bind(id).run();
    throw new UserError("That date was booked a moment ago by someone else. Use check_availability to find another time.", "taken");
  }

  const s = SERVICES[input.service];
  const eventIds: string[] = [];
  let checkout: { id: string; url: string } | null = null;
  try {
    checkout = await createCheckout(env, {
      reference: id,
      amount: q.deposit,
      description: `Candle Night Piano · deposit ${id} · ${dates[0]}`,
      validUntil: expiresAt,
      returnUrl: web.returnUrl?.(id),
    });
    for (const [i, sess] of sessions.entries()) {
      const evId = await insertEvent(env, {
        summary: `⏳ PENDIENTE · ${s.name}${sessions.length > 1 ? ` (${i + 1}/${sessions.length})` : ""} · ${input.client_name.trim()}`,
        description: bookingDescription(id, input, email, q, expiresAt, "Pendiente de pago de la señal", checkout.url, channel),
        location: [input.venue_name, input.venue_address, input.city, input.country].filter(Boolean).join(", "),
        start: sess.start_ms,
        end: sess.end_ms,
        colorId: "5", // yellow
      });
      if (evId) eventIds.push(evId);
    }
  } catch (e) {
    console.error("booking rollback", e);
    if (checkout) await deactivateCheckout(env, checkout.id).catch(() => {});
    for (const ev of eventIds) await deleteEvent(env, ev).catch(() => {});
    await env.DB.prepare("UPDATE bookings SET status = 'failed', calendar_event_ids = ? WHERE id = ?").bind(JSON.stringify(eventIds), id).run();
    throw new UserError(
      "The booking request could not be completed because the payment or calendar service did not respond. Nothing was charged and no date was held. Please try again in a few minutes, or contact Litus through https://candlenightpiano.com.",
      "unavailable",
    );
  }
  if (ownHold) await env.DB.prepare("DELETE FROM holds WHERE token = ?").bind(ownHold).run();

  await env.DB.prepare("UPDATE bookings SET sumup_checkout_id = ?, payment_url = ?, calendar_event_ids = ? WHERE id = ?")
    .bind(checkout.id, checkout.url, JSON.stringify(eventIds), id)
    .run();

  // Durable per-booking workflow: waits for the payment event or the 48 h deadline (no polling).
  try {
    await startBookingFlow(env, id);
  } catch (e) {
    console.error("workflow start failed", id, e);
  }

  await notifyLitus(
    env,
    `🎹 Nueva pre-reserva ${id} · ${dates[0]} · ${input.client_name.trim()}`,
    [
      channel === "web" ? "Nueva solicitud de reserva desde el formulario web de Candle Night Piano." : "Nueva solicitud de reserva desde el MCP de Candle Night Piano.",
      "",
      bookingDescription(id, input, email, q, expiresAt, "Pendiente de pago de la señal", checkout.url, channel),
      "",
      `Si no se paga la señal antes de ${epochToLocalIso(expiresAt)}, la fecha se libera sola.`,
    ].join("\n"),
  );

  return {
    booking_id: id,
    status: "pending_payment",
    service: s.name,
    sessions: sessions.map((x) => fmtWhen(x.date, input.start_time, minutes)),
    timezone: "Europe/Madrid",
    quote: q,
    deposit:
      channel === "chatgpt"
        ? { amount: q.deposit, currency: CURRENCY, how_to_pay: "Litus sends the deposit payment link to the client's email personally." }
        : { amount: q.deposit, currency: CURRENCY, payment_url: checkout.url },
    hold_expires_at: epochToLocalIso(expiresAt),
    next_steps:
      channel === "chatgpt"
        ? [
            `Litus has been notified and will email the client a secure link to pay the ${q.deposit} EUR deposit. The date is confirmed once it is paid, before ${epochToLocalIso(expiresAt)}.`,
            "Litus may also contact the client to agree on the details (piano, room, repertoire).",
            "Check the status at any time with get_booking_status using the booking ID and the client's email.",
          ]
        : [
            `Pay the ${q.deposit} EUR deposit at the payment link before ${epochToLocalIso(expiresAt)} to confirm the date.`,
            "Litus has been notified and may contact the client to agree on the details (piano, room, repertoire).",
            "Check the status at any time with get_booking_status using the booking ID and the client's email.",
          ],
    cancellation_policy: CANCELLATION_POLICY,
  };
}

function bookingDescription(
  id: string,
  input: BookingInput,
  email: string,
  q: Quote,
  expiresAt: number,
  status: string,
  paymentUrl: string,
  channel: Channel,
): string {
  return [
    `Reserva: ${id}`,
    `Estado: ${status}`,
    `Servicio: ${q.service_name}${q.unit === "hour" ? ` · ${q.units} h` : q.unit === "session" ? ` · ${q.units} sesiones` : ""}`,
    residencyLine(input),
    `Fecha/hora: ${input.date} ${input.start_time} (Europe/Madrid)`,
    `Lugar: ${[input.venue_name, input.venue_address, input.city, input.country].filter(Boolean).join(", ")}`,
    `Zona: ${q.travel.zone_name}`,
    `Cliente: ${input.client_name}${input.organization ? ` (${input.organization})` : ""}`,
    `Email: ${email}`,
    input.client_phone ? `Teléfono: ${input.client_phone}` : "",
    input.event_type ? `Tipo de evento: ${input.event_type}` : "",
    input.language ? `Idioma del cliente: ${input.language}` : "",
    input.notes ? `Notas: ${input.notes}` : "",
    `Presupuesto: ${q.total_note} (actuación ${q.performance_fee} € + desplazamiento ${q.travel.total ?? "a presupuesto"})`,
    `Señal: ${q.deposit} € · caduca ${epochToLocalIso(expiresAt)}`,
    `Canal: ${channel === "chatgpt" ? "ChatGPT · REENVÍA al cliente el enlace de pago de abajo" : channel === "web" ? "Formulario web (el cliente ya tiene el enlace)" : "Claude / MCP (el cliente ya tiene el enlace)"}`,
    `Enlace de pago de la señal: ${paymentUrl}`,
  ]
    .filter(Boolean)
    .join("\n");
}

// -------------------------------------------------------------- lifecycle

export interface BookingRow {
  id: string;
  channel: string | null;
  lang: string | null;
  created_at: number;
  status: string;
  service: ServiceId;
  hours: number | null;
  city: string;
  country: string;
  client_name: string;
  client_email: string;
  quote_json: string;
  deposit: number;
  sumup_checkout_id: string | null;
  payment_url: string | null;
  calendar_event_ids: string | null;
  expires_at: number;
  paid_at: number | null;
  last_end: number;
}

export async function loadSessions(env: Env, id: string) {
  const r = await env.DB.prepare("SELECT date, start_ms, end_ms FROM booking_sessions WHERE booking_id = ? ORDER BY start_ms")
    .bind(id)
    .all<{ date: string; start_ms: number; end_ms: number }>();
  return r.results;
}

/** Reconciles a pending booking with SumUp and the hold deadline. Idempotent. */
export async function syncBooking(env: Env, row: BookingRow): Promise<BookingRow> {
  if (row.status !== "pending_payment") return row;
  let status: string = "PENDING";
  if (row.sumup_checkout_id) {
    try {
      status = await checkoutStatus(env, row.sumup_checkout_id);
    } catch (e) {
      console.error("sumup status", e);
    }
  }
  const events: string[] = row.calendar_event_ids ? JSON.parse(row.calendar_event_ids) : [];
  if (status === "PAID") {
    const now = Date.now();
    const upd = await env.DB.prepare("UPDATE bookings SET status = 'confirmed', paid_at = ? WHERE id = ? AND status = 'pending_payment'")
      .bind(now, row.id)
      .run();
    if (upd.meta.changes) {
      const q = JSON.parse(row.quote_json) as Quote;
      for (const [i, ev] of events.entries()) {
        await patchEvent(env, ev, {
          summary: `✅ CONFIRMADA · ${q.service_name}${events.length > 1 ? ` (${i + 1}/${events.length})` : ""} · ${row.client_name}`,
          colorId: "10", // green
        }).catch((e) => console.error(e));
      }
      await notifyLitus(
        env,
        `✅ Señal pagada ${row.id} · ${row.client_name}`,
        `La reserva ${row.id} (${q.service_name}, ${row.city}) tiene la señal de ${row.deposit} € pagada en SumUp y queda CONFIRMADA.\nCliente: ${row.client_name} <${row.client_email}>`,
      );
    }
    return { ...row, status: "confirmed", paid_at: now };
  }
  if (Date.now() > row.expires_at) {
    const upd = await env.DB.prepare("UPDATE bookings SET status = 'expired' WHERE id = ? AND status = 'pending_payment'").bind(row.id).run();
    if (upd.meta.changes) {
      if (row.sumup_checkout_id) await deactivateCheckout(env, row.sumup_checkout_id).catch((e) => console.error(e));
      for (const ev of events) await deleteEvent(env, ev).catch((e) => console.error(e));
      await notifyLitus(env, `⌛ Pre-reserva caducada ${row.id}`, `La pre-reserva ${row.id} de ${row.client_name} ha caducado sin pagar la señal. La fecha se ha liberado.`);
    }
    return { ...row, status: "expired" };
  }
  return row;
}

async function findBooking(env: Env, bookingId: string, email: string): Promise<BookingRow> {
  const row = await env.DB.prepare("SELECT * FROM bookings WHERE id = ? AND client_email = ?")
    .bind(bookingId.trim().toUpperCase(), normalizeEmail(email))
    .first<BookingRow>();
  if (!row || row.status === "failed") {
    throw new UserError("No booking matches that booking ID and email. Check both values exactly as given when the booking was requested.");
  }
  return row;
}

const STATUS_TEXT: Record<string, string> = {
  pending_payment: "Requested; waiting for the deposit payment.",
  confirmed: "Confirmed: the deposit is paid and the date is reserved.",
  expired: "Expired: the deposit was not paid in time and the date was released.",
  cancelled: "Cancelled.",
};

export async function getBookingStatus(env: Env, bookingId: string, email: string) {
  // ChatGPT requests never expose the payment link (Litus forwards it by email).
  const before = await findBooking(env, bookingId, email);
  const row = await syncBooking(env, before);
  if (row.status !== before.status) await pokeBooking(env, row.id);
  const q = JSON.parse(row.quote_json) as Quote;
  const sessions = await loadSessions(env, row.id);
  return {
    booking_id: row.id,
    status: row.status,
    status_text: STATUS_TEXT[row.status] ?? row.status,
    service: q.service_name,
    sessions: sessions.map((s) => `${WEEKDAY_NAMES[weekday(s.date)]} ${s.date}, ${epochToLocalTime(s.start_ms)}–${epochToLocalTime(s.end_ms)}`),
    timezone: "Europe/Madrid",
    city: row.city,
    quote: q,
    deposit: {
      amount: row.deposit,
      paid: row.status === "confirmed",
      payment_url: row.status === "pending_payment" && row.channel !== "chatgpt" ? row.payment_url : null,
    },
    hold_expires_at: row.status === "pending_payment" ? epochToLocalIso(row.expires_at) : null,
  };
}

/**
 * What the website's booking page shows. The booking ID is unguessable and only the client and Litus have it; even so,
 * it returns no contact details. ChatGPT bookings never expose the payment link.
 */
export async function publicBooking(env: Env, id: string) {
  const before = await bookingById(env, id);
  if (!before || before.status === "failed") return null;
  const row = await syncBooking(env, before);
  if (row.status !== before.status) await pokeBooking(env, row.id);
  const q = JSON.parse(row.quote_json) as Quote;
  const sessions = await loadSessions(env, row.id);
  return {
    booking_id: row.id,
    status: row.status,
    service: row.service,
    units: q.units,
    zone: q.travel.zone,
    city: row.city,
    sessions: sessions.map((s) => ({ date: s.date, start: epochToLocalTime(s.start_ms), end: epochToLocalTime(s.end_ms) })),
    total_excl_vat: q.total_excl_vat,
    performance_fee: q.performance_fee,
    unit_price: q.unit_price,
    travel_total: q.travel.total,
    deposit: row.deposit,
    payment_url: row.status === "pending_payment" && row.channel !== "chatgpt" ? row.payment_url : null,
    expires_at: row.status === "pending_payment" ? row.expires_at : null,
    emailed: mailEnabled(env, row.channel),
  };
}

export async function cancelBookingRequest(env: Env, bookingId: string, email: string, reason?: string) {
  const row = await syncBooking(env, await findBooking(env, bookingId, email));
  if (row.status === "confirmed") {
    throw new UserError(
      "This booking is already confirmed (deposit paid), so it cannot be cancelled automatically. Contact Litus through https://candlenightpiano.com; the refund follows the cancellation policy (full refund if cancelled more than 30 days before).",
    );
  }
  if (row.status !== "pending_payment") {
    return { booking_id: row.id, status: row.status, message: STATUS_TEXT[row.status] ?? row.status };
  }
  const upd = await env.DB.prepare("UPDATE bookings SET status = 'cancelled', cancelled_at = ? WHERE id = ? AND status = 'pending_payment'")
    .bind(Date.now(), row.id)
    .run();
  if (upd.meta.changes) {
    if (row.sumup_checkout_id) await deactivateCheckout(env, row.sumup_checkout_id).catch((e) => console.error(e));
    const events: string[] = row.calendar_event_ids ? JSON.parse(row.calendar_event_ids) : [];
    for (const ev of events) await deleteEvent(env, ev).catch((e) => console.error(e));
    await notifyLitus(
      env,
      `❌ Pre-reserva cancelada ${row.id}`,
      `El cliente ${row.client_name} ha cancelado la pre-reserva ${row.id} antes de pagar.${reason ? `\nMotivo: ${reason}` : ""}`,
    );
    await pokeBooking(env, row.id);
  }
  return { booking_id: row.id, status: "cancelled", message: "The booking request was cancelled and the payment link deactivated. Nothing was charged." };
}

/** Called by the booking's workflow at its privacy deadline. */
export async function purgeBooking(env: Env, id: string): Promise<void> {
  const row = await bookingById(env, id);
  if (!row) return;
  if (row.status === "confirmed") {
    // Keep the business record (dates, quote) for invoicing; drop the contact details.
    await env.DB.prepare(
      "UPDATE bookings SET client_name = 'anonymised', client_email = 'anonymised', client_phone = NULL, notes = NULL, venue_address = NULL WHERE id = ?",
    )
      .bind(id)
      .run();
    return;
  }
  if (row.status === "pending_payment") return;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM booking_sessions WHERE booking_id = ?").bind(id),
    env.DB.prepare("DELETE FROM bookings WHERE id = ?").bind(id),
  ]);
}

export async function bookingByCheckout(env: Env, checkoutId: string): Promise<BookingRow | null> {
  return env.DB.prepare("SELECT * FROM bookings WHERE sumup_checkout_id = ?").bind(checkoutId).first<BookingRow>();
}

export async function bookingById(env: Env, id: string): Promise<BookingRow | null> {
  return env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first<BookingRow>();
}

export { epochToLocalDate };
