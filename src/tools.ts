import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CfWorkerJsonSchemaValidator } from "@modelcontextprotocol/sdk/validation/cfworker";
import { z } from "zod";
import {
  ARTIST,
  BOOKING_RULES,
  CANCELLATION_POLICY,
  HOLIDAY_HOURS,
  HOLIDAYS,
  MEDIA,
  PAYMENT_NOTE,
  PAYMENT_NOTE_CHATGPT,
  SCHEDULE,
  SERVICES,
  TRAVEL_ZONES,
  VAT_NOTE,
} from "./config";
import type { Env } from "./env";
import {
  type Channel,
  cancelBookingRequest,
  checkAvailability,
  getBookingStatus,
  easterHolidays,
  holidayLabel,
  quote,
  requestBooking,
  UserError,
} from "./logic";
import { WEEKDAY_NAMES } from "./time";

export const SERVER_VERSION = "1.3.0";

const serviceEnum = z
  .enum(["candle_night", "ambient", "hourly", "residency"])
  .describe(
    "candle_night = Candle Night Piano, 45 min by candlelight (300 EUR); ambient = 45 min live background piano without candles (200 EUR); hourly = live piano by the hour, 1–4 h (180 EUR/h); residency = resident pianist with piano included (Litus installs his digital grand piano at the venue while the residency lasts, no cost for moving it), 1-hour sessions every week or every two weeks, minimum 2 a month, no fixed term (150 EUR/session).",
  );

const zoneEnum = z
  .enum(["barcelona_city", "barcelona_province", "catalonia", "spain", "europe"])
  .describe(
    "Where the performance takes place: barcelona_city (Barcelona municipality, +0 EUR); barcelona_province (rest of the province of Barcelona, +40 EUR); catalonia (Girona, Tarragona or Lleida provinces, +90 EUR); spain (rest of Spain incl. islands, +200 EUR + accommodation); europe (outside Spain, travel quoted case by case).",
  );

const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function fail(e: unknown) {
  const msg = e instanceof UserError ? e.message : "Something went wrong on the booking server. Please try again in a few minutes, or contact Litus through https://candlenightpiano.com.";
  if (!(e instanceof UserError)) console.error(e);
  return { isError: true, content: [{ type: "text" as const, text: msg }] };
}

type Content =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** The featured photos as inline images, fetched from the website (cached at the edge for a day). */
async function featuredImages(env: Env): Promise<Content[]> {
  const out: Content[] = [];
  for (const p of MEDIA.photos.filter((x) => x.featured)) {
    try {
      // Same-account Worker-to-Worker fetches over the public hostname fail: go through the service binding.
      const r = env.SITE ? await env.SITE.fetch(p.url) : await fetch(p.url);
      if (!r.ok) throw new Error(`${p.url}: HTTP ${r.status}`);
      const data = toBase64(new Uint8Array(await r.arrayBuffer()));
      out.push({ type: "text", text: `Photo "${p.id}": ${p.caption}` });
      out.push({ type: "image", data, mimeType: r.headers.get("content-type") ?? "image/jpeg" });
    } catch (e) {
      console.error(e);
    }
  }
  return out;
}

async function run<T>(fn: () => Promise<T> | T) {
  try {
    return ok(await fn());
  } catch (e) {
    return fail(e);
  }
}

export function createServer(env: Env, channel: Channel = "claude"): McpServer {
  const chatgpt = channel === "chatgpt";
  const server = new McpServer(
    {
      name: "candle-night-piano",
      title: "Candle Night Piano",
      version: SERVER_VERSION,
      websiteUrl: "https://mcp.candlenightpiano.com",
      icons: [
        { src: "https://mcp.candlenightpiano.com/icon.png", mimeType: "image/png", sizes: ["512x512"] },
        { src: "https://mcp.candlenightpiano.com/icon.svg", mimeType: "image/svg+xml", sizes: ["any"] },
      ],
    },
    {
      jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
      instructions:
        "Booking assistant for Litus Piano, a Barcelona-based pianist (Candle Night Piano). Use list_services_and_rates for prices and policies, check_availability for free dates and times (Europe/Madrid), quote_performance for an exact quote, and request_booking only after the client has confirmed the details and accepted the cancellation policy. " +
        (chatgpt
          ? "A booking request holds the date for 48 hours and notifies Litus, who emails the client a link to pay a 100 EUR deposit; the date is confirmed when the deposit is paid. "
          : "A booking request holds the date for 48 hours and returns a SumUp link to pay a 100 EUR deposit; the date is confirmed when the deposit is paid. ") +
        "Never invent prices, dates or policies: always take them from the tools.",
    },
  );

  server.registerTool(
    "get_artist_info",
    {
      title: "Get artist info",
      description:
        "Biography, repertoire, occasions, coverage and official links of Litus Piano, the pianist behind Candle Night Piano.",
      inputSchema: {},
      annotations: { title: "Get artist info", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    // ChatGPT plugins may not link to a page that starts a purchase: no booking form there.
    async () => run(() => (chatgpt ? { ...ARTIST, booking_form: undefined } : ARTIST)),
  );

  server.registerTool(
    "get_media",
    {
      title: "Get photos and demo video",
      description:
        "Photos of real Candle Night performances and of Litus, and a short demo video with sound, as public links from candlenightpiano.com (with captions and sizes). Use it when the client wants to see or hear what the show is like. Set include_images to also get the 3 featured photos inline.",
      inputSchema: {
        include_images: z
          .boolean()
          .optional()
          .describe("true to also receive the 3 featured photos inline as images (a larger response). Default false: links only."),
      },
      annotations: { title: "Get photos and demo video", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ include_images }) => {
      const result = ok(MEDIA);
      if (!include_images) return result;
      return { content: [...result.content, ...(await featuredImages(env))] as Content[] };
    },
  );

  server.registerTool(
    "list_services_and_rates",
    {
      title: "List services and rates",
      description:
        "All services Litus offers with their prices (EUR, excluding VAT), what the client must provide, travel fees by zone, working hours, booking rules, deposit and cancellation policy.",
      inputSchema: {},
      annotations: { title: "List services and rates", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async () =>
      run(() => ({
        currency: "EUR",
        services: Object.values(SERVICES),
        travel_zones: Object.values(TRAVEL_ZONES),
        working_hours: Object.entries(SCHEDULE).map(([d, w]) => ({ weekday: WEEKDAY_NAMES[Number(d)], from: w.start, until: w.end })),
        public_holidays: {
          note: "These dates follow the weekend hours, whatever the weekday.",
          from: HOLIDAY_HOURS.start,
          until: HOLIDAY_HOURS.end,
          dates: Object.entries(HOLIDAYS).map(([d, name]) => ({ date: holidayLabel(d), name })),
          movable: [new Date().getUTCFullYear(), new Date().getUTCFullYear() + 1].flatMap((y) =>
            Object.entries(easterHolidays(y)).map(([date, name]) => ({ date, name })),
          ),
        },
        timezone: "Europe/Madrid",
        booking_rules: {
          min_notice_days: BOOKING_RULES.min_notice_days,
          max_advance_days: BOOKING_RULES.max_advance_days,
          max_engagements_per_day: BOOKING_RULES.max_performances_per_day,
          hold_hours: BOOKING_RULES.hold_hours,
          deposit_eur: BOOKING_RULES.deposit_eur,
        },
        vat: VAT_NOTE,
        payment: chatgpt ? PAYMENT_NOTE_CHATGPT : PAYMENT_NOTE,
        cancellation_policy: CANCELLATION_POLICY,
      })),
  );

  server.registerTool(
    "check_availability",
    {
      title: "Check availability",
      description:
        "Free dates and start times (Europe/Madrid) for a service, read live from Litus's calendar. Give one date, or a range of up to 62 days. For the hourly service, give the number of hours.",
      inputSchema: {
        service: serviceEnum,
        date_from: dateStr.describe("First date to check, YYYY-MM-DD."),
        date_to: dateStr.optional().describe("Last date to check, YYYY-MM-DD. Omit to check a single day."),
        hours: z.number().min(1).max(4).optional().describe("Only for service=hourly: length in hours (1–4, steps of 0.5)."),
      },
      annotations: { title: "Check availability", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ service, date_from, date_to, hours }) => run(() => checkAvailability(env, service, date_from, date_to, hours)),
  );

  server.registerTool(
    "quote_performance",
    {
      title: "Quote a performance",
      description:
        "Exact price breakdown for a service: performance fee, travel fee for the zone, total excluding VAT, the 100 EUR deposit and the balance. Does not check availability or book anything.",
      inputSchema: {
        service: serviceEnum,
        travel_zone: zoneEnum,
        hours: z.number().min(1).max(4).optional().describe("Only for service=hourly: length in hours (1–4, steps of 0.5)."),
        sessions: z.number().int().min(2).max(12).optional().describe("Only for service=residency: number of sessions in the first block (2–12). Defaults to 2."),
      },
      annotations: { title: "Quote a performance", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ service, travel_zone, hours, sessions }) => run(() => quote(service, travel_zone, hours, sessions)),
  );

  server.registerTool(
    "request_booking",
    {
      title: "Request a booking",
      description:
        chatgpt
          ? "Creates a non-binding booking request: re-checks availability, holds the date(s) in Litus's calendar for 48 hours and notifies Litus, who then emails the client to confirm the details and the deposit. Only call it after the client has confirmed service, date, start time, place and contact details, and has explicitly accepted the cancellation policy. This tool never charges anything."
          : "Creates a non-binding booking request: re-checks availability, holds the date(s) in Litus's calendar for 48 hours, notifies Litus and returns a SumUp payment link for the 100 EUR deposit that confirms the date. Only call it after the client has confirmed service, date, start time, place and contact details, and has explicitly accepted the cancellation policy. The client pays on SumUp's own page; this tool never charges anything by itself.",
      inputSchema: {
        service: serviceEnum,
        date: dateStr.describe("Performance date (first session for a residency), YYYY-MM-DD."),
        start_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe("Start time, HH:MM 24-hour, Europe/Madrid, on the hour or half hour."),
        hours: z.number().min(1).max(4).optional().describe("Only for service=hourly: length in hours (1–4, steps of 0.5)."),
        sessions: z.number().int().min(2).max(12).optional().describe("Only for service=residency: number of sessions in the first block (2–12), same weekday and time. Later months are arranged with Litus."),
        every_weeks: z.number().int().min(1).max(2).optional().describe("Only for service=residency: 1 = every week, 2 = every two weeks (default)."),
        piano: z.enum(["litus", "venue"]).optional().describe("Only for service=residency: litus = Litus brings and leaves his digital grand piano at the venue (default, included); venue = use the venue's own piano."),
        travel_zone: zoneEnum,
        city: z.string().min(1).max(100).describe("City or town of the venue."),
        country: z.string().min(1).max(60).describe("Country of the venue."),
        venue_name: z.string().max(120).optional().describe("Name of the venue, hotel or restaurant, if any."),
        venue_address: z.string().max(200).optional().describe("Street address of the venue."),
        client_name: z.string().min(2).max(100).describe("Full name of the person booking."),
        client_email: z.string().email().max(200).describe("Email of the person booking. Needed to check or cancel the request later."),
        client_phone: z.string().max(40).optional().describe("Phone number, optional, so Litus can call about the details."),
        organization: z.string().max(120).optional().describe("Company, hotel or organisation, if booking on its behalf."),
        event_type: z.string().max(100).optional().describe("Type of event, e.g. wedding, corporate dinner, hotel lounge."),
        notes: z.string().max(1000).optional().describe("Anything Litus should know: piano available (except residencies, where Litus brings his), room size, indoor or outdoor, audience size, requests."),
        accept_cancellation_policy: z.boolean().describe("true only if the client has read and explicitly accepted the cancellation policy."),
      },
      annotations: { title: "Request a booking", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    async (args) => run(() => requestBooking(env, args, channel)),
  );

  server.registerTool(
    "get_booking_status",
    {
      title: "Get booking status",
      description:
        chatgpt
          ? "Status of a booking request (waiting for deposit, confirmed, expired or cancelled), with its dates and quote. Needs the booking ID and the client's email."
          : "Status of a booking request (waiting for deposit, confirmed, expired or cancelled), with its dates, quote and payment link if still unpaid. Needs the booking ID and the client's email.",
      inputSchema: {
        booking_id: z.string().min(5).max(20).describe("Booking ID returned by request_booking, e.g. CNP-7K3M9QX2PA."),
        client_email: z.string().email().describe("Email used in the booking request."),
      },
      annotations: { title: "Get booking status", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ booking_id, client_email }) => run(() => getBookingStatus(env, booking_id, client_email)),
  );

  server.registerTool(
    "cancel_booking_request",
    {
      title: "Cancel a booking request",
      description:
        "Cancels a booking request that has not been paid yet: releases the date and deactivates the payment link. Confirmed (paid) bookings cannot be cancelled here; the client must contact Litus. Only call it when the client asks to cancel.",
      inputSchema: {
        booking_id: z.string().min(5).max(20).describe("Booking ID returned by request_booking."),
        client_email: z.string().email().describe("Email used in the booking request."),
        reason: z.string().max(500).optional().describe("Optional reason, passed on to Litus."),
      },
      annotations: { title: "Cancel a booking request", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
    },
    async ({ booking_id, client_email, reason }) => run(() => cancelBookingRequest(env, booking_id, client_email, reason)),
  );

  return server;
}
