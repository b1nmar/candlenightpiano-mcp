// Single source of truth for Litus Piano's business rules.
// Every price, zone, schedule and policy the MCP server quotes comes from here.
// Change a value, run `npm run deploy`, and every tool answers with the new value.

export const TIMEZONE = "Europe/Madrid";
export const CURRENCY = "EUR";

export const ARTIST = {
  name: "Litus Piano",
  show: "Candle Night Piano",
  base_city: "Barcelona, Spain",
  website: "https://candlenightpiano.com",
  booking_form: "https://candlenightpiano.com/#reservar",
  youtube: "https://www.youtube.com/@LitusPiano",
  tiktok: "https://www.tiktok.com/@litus_piano",
  whatsapp_username: "En_Litos",
  bio:
    "Litus is a Barcelona-born pianist who practises every day and shares his sessions openly on YouTube. " +
    "Candle Night Piano is his signature show: 45 minutes of live piano by candlelight, with well-known, " +
    "romantic and minimalist pieces in an intimate, warm atmosphere. He also plays as a resident pianist " +
    "for hotels, restaurants and venues that have their own piano, and as live background music for events.",
  repertoire: [
    "Frédéric Chopin",
    "Ludovico Einaudi",
    "Max Richter",
    "Wim Mertens",
    "Yiruma",
    "Yann Tiersen",
    "Richard Clayderman",
    "Film soundtracks",
    "Contemporary minimalism",
  ],
  occasions: [
    "Weddings and anniversaries",
    "Private and corporate events",
    "Hotels and restaurants",
    "Luxury brand launches and VIP experiences",
  ],
  coverage: "Based in Barcelona; travels all over Spain and Europe.",
} as const;

export type ServiceId = "candle_night" | "ambient" | "hourly" | "residency";

export interface Service {
  id: ServiceId;
  name: string;
  summary: string;
  /** Price in EUR per unit (performance, hour or session), before VAT and travel. */
  price: number;
  unit: "performance" | "hour" | "session";
  /** Fixed length in minutes; for `hourly` it is chosen by the client. */
  duration_minutes?: number;
  min_hours?: number;
  max_hours?: number;
  min_sessions?: number;
  max_sessions?: number;
  client_provides: string[];
}

export const SERVICES: Record<ServiceId, Service> = {
  candle_night: {
    id: "candle_night",
    name: "Candle Night Piano",
    summary:
      "The signature show: a 45-minute live piano performance by candlelight, with well-known, romantic and minimalist pieces.",
    price: 300,
    unit: "performance",
    duration_minutes: 45,
    client_provides: [
      "an acoustic or digital piano, tuned and in good condition",
      "the candles (real or LED) and a dark or dimmed room",
      "the venue or stage, plus sound and lighting if the room needs them",
    ],
  },
  ambient: {
    id: "ambient",
    name: "Live piano ambience (no candles)",
    summary:
      "45 minutes of live background piano for a dinner, reception or event, without candles or a darkened room.",
    price: 200,
    unit: "performance",
    duration_minutes: 45,
    client_provides: [
      "an acoustic or digital piano, tuned and in good condition",
      "the venue, plus sound if the room needs it",
    ],
  },
  hourly: {
    id: "hourly",
    name: "Live piano by the hour",
    summary:
      "Live piano for weddings, dinners or events, for as long as the client needs (1 to 4 hours, in half-hour steps).",
    price: 180,
    unit: "hour",
    min_hours: 1,
    max_hours: 4,
    client_provides: [
      "an acoustic or digital piano, tuned and in good condition",
      "the venue, plus sound if the room needs it",
    ],
  },
  residency: {
    id: "residency",
    name: "Resident pianist",
    summary:
      "Recurring one-hour sessions on the venue's own piano (hotel, restaurant, bar), one session a week on the same weekday and time, at least 4 sessions per booking.",
    price: 150,
    unit: "session",
    duration_minutes: 60,
    min_sessions: 4,
    max_sessions: 12,
    client_provides: ["the venue's own piano, tuned and in good condition"],
  },
};

export type TravelZoneId = "barcelona_city" | "barcelona_province" | "catalonia" | "spain" | "europe";

export interface TravelZone {
  id: TravelZoneId;
  name: string;
  description: string;
  /** Fee in EUR per trip (per session for residencies). null = quoted case by case. */
  fee: number | null;
  accommodation_extra: boolean;
}

export const TRAVEL_ZONES: Record<TravelZoneId, TravelZone> = {
  barcelona_city: {
    id: "barcelona_city",
    name: "Barcelona city",
    description: "Inside the municipality of Barcelona.",
    fee: 0,
    accommodation_extra: false,
  },
  barcelona_province: {
    id: "barcelona_province",
    name: "Province of Barcelona",
    description:
      "Rest of the province of Barcelona (e.g. L'Hospitalet, Badalona, Sabadell, Terrassa, Sitges, Mataró, Manresa, Vic).",
    fee: 40,
    accommodation_extra: false,
  },
  catalonia: {
    id: "catalonia",
    name: "Rest of Catalonia",
    description: "Provinces of Girona, Tarragona and Lleida (e.g. Girona, Tarragona, Reus, Lleida, Costa Brava).",
    fee: 90,
    accommodation_extra: false,
  },
  spain: {
    id: "spain",
    name: "Rest of Spain",
    description:
      "Anywhere in Spain outside Catalonia, islands included (e.g. Madrid, Valencia, Seville, Bilbao, Mallorca).",
    fee: 200,
    accommodation_extra: true,
  },
  europe: {
    id: "europe",
    name: "Rest of Europe",
    description: "Any European country other than Spain. Travel is quoted case by case.",
    fee: null,
    accommodation_extra: true,
  },
};

/** Weekly schedule in Europe/Madrid local time. 0 = Sunday ... 6 = Saturday. */
export const SCHEDULE: Record<number, { start: string; end: string }> = {
  0: { start: "11:00", end: "23:00" },
  1: { start: "18:00", end: "23:00" },
  2: { start: "18:00", end: "23:00" },
  3: { start: "18:00", end: "23:00" },
  4: { start: "18:00", end: "23:00" },
  5: { start: "18:00", end: "23:00" },
  6: { start: "11:00", end: "23:00" },
};

export const BOOKING_RULES = {
  /** Minimum notice between today and the first performance. */
  min_notice_days: 3,
  /** How far ahead bookings are accepted. */
  max_advance_days: 365,
  /** Free time kept before and after every performance (setup, travel). */
  buffer_minutes: 60,
  /** Start times are offered on this grid. */
  slot_step_minutes: 30,
  /** At most one engagement per day. */
  max_performances_per_day: 1,
  /** Unpaid booking requests are released after this many hours. */
  hold_hours: 48,
  /** Fixed deposit paid by card to lock the date; deducted from the final invoice. */
  deposit_eur: 100,
  /** Abuse limits. */
  max_open_requests_per_email: 3,
  max_open_requests_total: 40,
  /** Longest range accepted by check_availability. */
  max_range_days: 62,
};

export const VAT_NOTE =
  "All prices exclude VAT. The applicable VAT is added on the final invoice, depending on where the performance takes place and who the client is.";

export const CANCELLATION_POLICY = [
  "The booking request is non-binding and holds the date for 48 hours.",
  "The date is only confirmed once the 100 EUR deposit is paid; the deposit is deducted from the final invoice.",
  "If the client cancels more than 30 days before the performance, the deposit is refunded in full.",
  "If the client cancels 30 days or less before the performance, the deposit is not refunded.",
  "If Litus has to cancel, the deposit is always refunded in full.",
  "The rest of the fee (balance, travel and VAT) is invoiced by Litus directly, as usual.",
];

export const PAYMENT_NOTE =
  "The deposit is paid on a SumUp secure payment page (card, Apple Pay or Google Pay). The MCP server never sees card details.";
