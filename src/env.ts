import type { BookingFlowParams } from "./workflow";

export interface Env {
  DB: D1Database;
  /** One durable workflow per booking request (payment event or 48 h expiry, then privacy purge). */
  BOOKING_FLOW?: Workflow<BookingFlowParams>;
  /** Cloudflare Email Routing binding; can only send to verified destination addresses. */
  EMAIL?: SendEmail;
  /** Service binding to the website Worker (candlenightpiano-site), used to read its images. */
  SITE?: Fetcher;

  /** Static files in public/. */
  ASSETS?: Fetcher;

  PUBLIC_BASE_URL: string; // e.g. https://mcp.candlenightpiano.com
  /** The website, whose /reservar/ page is the booking form for people. */
  SITE_URL: string; // e.g. https://candlenightpiano.com
  NOTIFY_FROM: string; // e.g. reservas@candlenightpiano.com

  // Secrets (wrangler secret put ...). Never committed.
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  GOOGLE_CALENDAR_ID?: string; // bookings calendar (read/write)
  GOOGLE_BUSY_CALENDAR_IDS?: string; // comma-separated, free/busy only
  SUMUP_API_KEY?: string;
  SUMUP_MERCHANT_CODE?: string;
  NOTIFY_TO?: string;
  /** Emails to clients (src/mail.ts). Without the key none is sent. */
  RESEND_API_KEY?: string;
  CLIENT_REPLY_TO?: string; // where clients' replies go
  RESEND_API_URL?: string; // tests only

  /** Domain-verification token for the ChatGPT plugin directory (public value). */
  OPENAI_APPS_CHALLENGE?: string;

  // Local development only.
  ALLOW_NO_CALENDAR?: string;
  FAKE_PAYMENTS?: string;
  DEV_HOLD_SECONDS?: string; // shortens the 48 h hold to test expiry
}
