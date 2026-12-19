// Date/time helpers in Europe/Madrid without external libraries.
import { TIMEZONE } from "./config";

export interface Interval {
  start: number; // epoch ms
  end: number; // epoch ms
}

const dtf = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parts(ms: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of dtf.formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

/** Offset (ms) of TIMEZONE relative to UTC at instant `ms`. */
function offsetAt(ms: number): number {
  const p = parts(ms);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** Epoch ms for a local wall-clock date ("YYYY-MM-DD") and time ("HH:MM") in TIMEZONE. */
export function localToEpoch(date: string, time: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let ms = guess - offsetAt(guess);
  // Second pass handles the DST transition edge.
  ms = guess - offsetAt(ms);
  return ms;
}

/** Local "YYYY-MM-DD" for an instant. */
export function epochToLocalDate(ms: number): string {
  const p = parts(ms);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Local "HH:MM" for an instant. */
export function epochToLocalTime(ms: number): string {
  const p = parts(ms);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** ISO 8601 with the local offset, e.g. 2027-03-12T20:00:00+01:00. */
export function epochToLocalIso(ms: number): string {
  const off = offsetAt(ms) / 60000;
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${epochToLocalDate(ms)}T${epochToLocalTime(ms)}:00${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Today in TIMEZONE. */
export function todayLocal(now = Date.now()): string {
  return epochToLocalDate(now);
}

/** Add days to a "YYYY-MM-DD" calendar date. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** Whole days from a to b (both "YYYY-MM-DD"). */
export function daysBetween(a: string, b: string): number {
  const [y1, m1, d1] = a.split("-").map(Number);
  const [y2, m2, d2] = b.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/** 0 = Sunday ... 6 = Saturday for a calendar date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function minutesOf(time: string): number {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

export function timeOf(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isValidTime(s: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}
