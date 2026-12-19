// Google Calendar access with a service account (JWT bearer flow, WebCrypto RS256).
// GOOGLE_CALENDAR_ID: a dedicated "Actuaciones" calendar shared with the service account ("Make changes to events").
// GOOGLE_BUSY_CALENDAR_IDS: Litus's own calendars, shared as "See only free/busy" (never read in detail).
import type { Env } from "./env";
import type { Interval } from "./time";

const SCOPE = "https://www.googleapis.com/auth/calendar";
const API = "https://www.googleapis.com/calendar/v3";

let cachedToken: { token: string; exp: number } | null = null;

export function calendarConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_SERVICE_ACCOUNT_JSON && env.GOOGLE_CALENDAR_ID);
}

function b64url(data: ArrayBuffer | Uint8Array | string): string {
  const bytes =
    typeof data === "string" ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToDer(pem: string): ArrayBuffer {
  const body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function accessToken(env: Env): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp - 60 > now) return cachedToken.token;
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON!) as { client_email: string; private_key: string };
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }),
  );
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToDer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${claims}`));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${b64url(sig)}`,
    }),
  });
  if (!res.ok) throw new Error(`Google token error ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { token: j.access_token, exp: now + j.expires_in };
  return j.access_token;
}

async function gcal(env: Env, path: string, init: RequestInit = {}): Promise<Response> {
  const token = await accessToken(env);
  return fetch(`${API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) },
  });
}

/** Busy intervals in Litus's calendar between two instants. Only free/busy is read, never event details. */
export async function busyIntervals(env: Env, from: number, to: number): Promise<Interval[]> {
  if (!calendarConfigured(env)) {
    if (env.ALLOW_NO_CALENDAR === "true") return [];
    throw new Error("Calendar is not configured");
  }
  // The bookings calendar (read/write) plus Litus's own calendars, shared as "See only free/busy".
  const ids = [env.GOOGLE_CALENDAR_ID!, ...(env.GOOGLE_BUSY_CALENDAR_IDS ?? "").split(",").map((x) => x.trim()).filter(Boolean)];
  const res = await gcal(env, "/freeBusy", {
    method: "POST",
    body: JSON.stringify({
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      items: ids.map((id) => ({ id })),
    }),
  });
  if (!res.ok) throw new Error(`Google freeBusy error ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as {
    calendars: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  };
  const out: Interval[] = [];
  for (const id of ids) {
    const cal = j.calendars[id];
    if (!cal || (cal.errors && cal.errors.length)) {
      throw new Error(`Google freeBusy cannot read calendar ${id.slice(0, 6)}…: ${JSON.stringify(cal?.errors ?? "missing")}`);
    }
    for (const b of cal.busy ?? []) out.push({ start: Date.parse(b.start), end: Date.parse(b.end) });
  }
  return out;
}

export interface CalendarEventInput {
  summary: string;
  description: string;
  location?: string;
  start: number;
  end: number;
  colorId?: string;
}

export async function insertEvent(env: Env, ev: CalendarEventInput): Promise<string | null> {
  if (!calendarConfigured(env)) return null;
  const res = await gcal(env, `/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID!)}/events`, {
    method: "POST",
    body: JSON.stringify({
      summary: ev.summary,
      description: ev.description,
      location: ev.location,
      start: { dateTime: new Date(ev.start).toISOString() },
      end: { dateTime: new Date(ev.end).toISOString() },
      colorId: ev.colorId,
      transparency: "opaque",
    }),
  });
  if (!res.ok) throw new Error(`Google insert event error ${res.status}: ${await res.text()}`);
  return ((await res.json()) as { id: string }).id;
}

export async function patchEvent(env: Env, id: string, patch: Partial<CalendarEventInput>): Promise<void> {
  if (!calendarConfigured(env)) return;
  const body: Record<string, unknown> = {};
  if (patch.summary) body.summary = patch.summary;
  if (patch.description) body.description = patch.description;
  if (patch.colorId) body.colorId = patch.colorId;
  const res = await gcal(env, `/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID!)}/events/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Google patch event error ${res.status}: ${await res.text()}`);
  }
}

export async function deleteEvent(env: Env, id: string): Promise<void> {
  if (!calendarConfigured(env)) return;
  const res = await gcal(env, `/calendars/${encodeURIComponent(env.GOOGLE_CALENDAR_ID!)}/events/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Google delete event error ${res.status}: ${await res.text()}`);
  }
}
