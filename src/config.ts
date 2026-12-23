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
  booking_form: "https://candlenightpiano.com/#fechas",
  youtube: "https://www.youtube.com/@LitusPiano",
  tiktok: "https://www.tiktok.com/@litus_piano",
  whatsapp_username: "En_Litos",
  bio:
    "Litus is a Barcelona-born pianist who practises every day and shares his sessions openly on YouTube. " +
    "Candle Night Piano is his signature show: 45 minutes of live piano by candlelight, with well-known, " +
    "romantic and minimalist pieces in an intimate, warm atmosphere. He also plays as a resident pianist " +
    "for hotels, restaurants and bars, bringing his own digital grand piano, which stays at the venue while the " +
    "residency lasts, and as live background music for events.",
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
    "International Christmas carols",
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
  /** What the price includes besides the performance itself. */
  includes?: string[];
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
    name: "Resident pianist, piano included",
    summary:
      "Litus installs his black lacquered digital grand piano at the hotel, restaurant or bar and plays recurring one-hour sessions there; the piano stays at the venue for as long as the residency lasts. Minimum 2 sessions a month, no fixed term: either side can end it at any time. Limited places.",
    price: 150,
    unit: "session",
    duration_minutes: 60,
    min_sessions: 2,
    max_sessions: 12,
    includes: [
      "a black lacquered digital grand piano, 135 cm wide and only 1 m deep, so it fits almost anywhere; it stays at the venue while the residency lasts",
      "moving the piano in and out at no extra cost: free in Barcelona city, and covered by the travel fee already charged elsewhere",
      "3 built-in speakers, enough for a small or medium room without a PA system",
    ],
    client_provides: [
      "a power socket and a spot for the piano",
      "a PA system, only for a large indoor space or a medium-to-large outdoor one",
    ],
  },
};

/** How the resident pianist service works beyond its price. */
export const RESIDENCY = {
  commitment:
    "Minimum 2 sessions a month, with no fixed term: the venue or Litus can end the residency at any time, and Litus then takes the piano back at no cost.",
  frequency_weeks: [1, 2] as const,
  default_every_weeks: 2,
  frequency:
    "Sessions on the same weekday and time, every week or every two weeks. A booking covers the first block of 2 to 12 sessions; the following months are arranged directly with Litus.",
  venue_piano_option:
    "If the venue already has its own piano (acoustic or digital, tuned and in good condition), the residency can use it instead, at the same price.",
  availability: "Limited places: Litus confirms each residency personally.",
} as const;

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

/**
 * Public holidays in Barcelona (Spain + Catalonia + the city), as MM-DD every year. They follow the weekend hours
 * whatever the weekday. Add or remove a date here and availability, booking checks and list_services_and_rates follow.
 */
export const HOLIDAYS: Record<string, string> = {
  "01-01": "New Year's Day",
  "01-06": "Epiphany (Reis)",
  "05-01": "Labour Day",
  "06-24": "St John's Day (Sant Joan)",
  "08-15": "Assumption Day",
  "09-11": "National Day of Catalonia (Diada)",
  "09-24": "La Mercè (Barcelona)",
  "10-12": "Spanish National Day",
  "11-01": "All Saints' Day",
  "12-06": "Constitution Day",
  "12-08": "Immaculate Conception",
  "12-25": "Christmas Day",
  "12-26": "St Stephen's Day (Sant Esteve)",
};

/** Holidays that move with Easter Sunday: days from Easter Sunday → name. */
export const EASTER_HOLIDAYS: Record<number, string> = {
  [-2]: "Good Friday",
  1: "Easter Monday",
  50: "Whit Monday (Segona Pasqua, Barcelona)",
};

/** Hours on the HOLIDAYS above: the weekend ones. */
export const HOLIDAY_HOURS = SCHEDULE[6];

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
  /** The web form keeps the chosen date this long for the visitor who is filling it in; then the 48 h hold follows. */
  form_hold_minutes: 15,
  max_holds_per_visitor: 3,
  max_holds_total: 40,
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

/** ChatGPT channel: nothing is paid or linked there. */
export const PAYMENT_NOTE_CHATGPT =
  "Nothing is paid in ChatGPT. Litus agrees the deposit with the client by email after the request.";

// Photos and demo video served by the website (repo b1nmar/LitusPiano, folder assets/).
// Only media of real performances or of Litus himself; the AI-generated hero clips are left out on purpose.
const SITE = "https://candlenightpiano.com";

export interface Photo {
  id: string;
  url: string;
  caption: string;
  width: number;
  height: number;
  /** Sent inline as an image when get_media is asked for images. */
  featured: boolean;
}

export const MEDIA = {
  note:
    "Photos of real Candle Night performances. The audience is artistically treated so nobody can be recognised; Litus appears as himself.",
  photos: [
    { id: "venue-candles", url: `${SITE}/assets/img/venue-candles.jpg`, caption: "The room, minutes before", width: 2000, height: 1500, featured: true },
    { id: "first-notes", url: `${SITE}/assets/img/artist-1.jpg`, caption: "The first notes", width: 1125, height: 1500, featured: false },
    { id: "concert-live", url: `${SITE}/assets/img/concert-live.jpg`, caption: "The magic, live", width: 1900, height: 1425, featured: true },
    { id: "audience-full", url: `${SITE}/assets/img/audience-full.jpg`, caption: "The audience, spellbound", width: 1900, height: 1425, featured: false },
    { id: "audience-night", url: `${SITE}/assets/img/audience-2.jpg`, caption: "A night no one forgets", width: 1900, height: 1425, featured: false },
    { id: "artist-portrait", url: `${SITE}/assets/img/artist-portrait.jpg`, caption: "Litus at the piano", width: 900, height: 1200, featured: false },
    { id: "artist-closeup", url: `${SITE}/assets/img/artist-closeup.jpg`, caption: "Litus, portrait by candlelight", width: 1000, height: 1302, featured: true },
  ] satisfies Photo[],
  demo_video: {
    title: "Candle Night Piano: what it sounds like",
    description: "A few seconds of a real Candle Night: Litus playing live by candlelight, with sound.",
    url: `${SITE}/assets/video/candle-teaser.mp4`,
    poster: `${SITE}/assets/video/candle-poster.jpg`,
    mime_type: "video/mp4",
    duration_seconds: 7.6,
    width: 900,
    height: 900,
    has_sound: true,
  },
  more_videos: "https://www.youtube.com/@LitusPiano",
  website_gallery: `${SITE}/#galeria`,
};
