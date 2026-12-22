# Candle Night Piano · MCP server

Official [Model Context Protocol](https://modelcontextprotocol.io) server of **Litus Piano**, a pianist based in
Barcelona ([candlenightpiano.com](https://candlenightpiano.com)). It lets anyone ask Claude, ChatGPT or any MCP
client for his rates, his free dates and times, an exact quote, and book a performance by paying a 100 € deposit on
SumUp.

**Server URL:** `https://mcp.candlenightpiano.com/mcp` (Streamable HTTP, no sign-in)

**ChatGPT URL:** `https://mcp.candlenightpiano.com/chatgpt/mcp`: same tools, but `request_booking` never returns the
payment link, because ChatGPT plugins may not link to a checkout page or sell services. The SumUp link is written in the
calendar event (which Google emails to Litus) and Litus forwards it to the client; the SumUp webhook then confirms
the booking exactly as in the Claude flow. Plugin package in [`chatgpt/`](chatgpt/) (`chatgpt/build.sh`).

Listing texts for the Claude connectors directory: [`docs/directory-claude.md`](docs/directory-claude.md).

```bash
claude mcp add --transport http candle-night-piano https://mcp.candlenightpiano.com/mcp
```

Listed in the [official MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=com.candlenightpiano)
as `com.candlenightpiano/booking` (domain-verified: the public key is served at
`https://candlenightpiano.com/.well-known/mcp-registry-auth`; the private key stays out of git). To publish a new
version: bump `version` in `server.json`, then
`mcp-publisher login http --domain candlenightpiano.com --private-key-file secrets/mcp-registry-ed25519.hex && mcp-publisher publish`.

## Without MCP: live web pages

Any assistant (or person) that can open a web page gets the same live data, no connector needed:

- Free dates and prices: <https://mcp.candlenightpiano.com/availability>
  (`?service=candle_night|ambient|hourly|residency&hours=1-4&from=YYYY-MM-DD&to=YYYY-MM-DD`)
- Exact quote: <https://mcp.candlenightpiano.com/quote>
  (`?service=hourly&hours=2&zone=barcelona_city|barcelona_province|catalonia|spain|europe`)
- Booking form: <https://mcp.candlenightpiano.com/book> · JSON API: [`/openapi.json`](https://mcp.candlenightpiano.com/openapi.json)

Text to paste into your assistant:

> I want to hire Litus Piano, a pianist in Barcelona. Check his free dates and prices at
> https://mcp.candlenightpiano.com/availability?service=hourly&hours=2 and tell me whether he is free on [date] for
> [2 hours] of piano in [city], and what the total cost would be.

In Claude, add the [Candle Night Piano MCP connector](https://claude.ai/directory/connectors/candle-night-piano) to book without
leaving the chat.

## Tools

| Tool | Kind | What it does |
|---|---|---|
| `get_artist_info` | read | Bio, repertoire, occasions, links |
| `get_media` | read | Photos of real performances and the demo video (links; featured photos inline on request) |
| `list_services_and_rates` | read | Services, prices, travel zones, hours (public holidays use weekend hours), deposit, cancellation policy |
| `check_availability` | read | Free dates and start times, live from Litus's Google Calendar |
| `quote_performance` | read | Deterministic price breakdown |
| `request_booking` | write | Holds the date 48 h in the calendar (Google emails Litus), returns a SumUp payment link for the deposit |
| `get_booking_status` | read | Status of a request (booking ID + email) |
| `cancel_booking_request` | write, destructive | Cancels an unpaid request and deactivates its payment link |

## Business rules

All of them live in [`src/config.ts`](src/config.ts): the single source of truth.

| Service | Price (excl. VAT) |
|---|---|
| Candle Night Piano, 45 min by candlelight | 300 € |
| Live piano ambience, 45 min, no candles | 200 € |
| Live piano by the hour, 1–4 h | 180 €/h |
| Resident pianist, Litus's digital grand piano included: 1 h sessions, weekly or every two weeks, at least 2 a month, 2–12 per booking, no fixed term | 150 €/session |

Travel: Barcelona city +0 € · province of Barcelona +40 € · rest of Catalonia +90 € · rest of Spain +200 € +
accommodation · rest of Europe quoted case by case (per session for residencies).

Hours (Europe/Madrid): Mon–Fri 18:00–23:00, Sat–Sun and Barcelona public holidays 11:00–23:00. At least 3 days' notice, up to 365 days ahead, one
engagement per day, 60 min free before and after every performance.

Deposit 100 €, deducted from the invoice. Refunded if the client cancels more than 30 days ahead or if Litus cancels.

## How it works

```
Claude / ChatGPT ──MCP──▶ Cloudflare Worker ──▶ Google Calendar (free/busy of the main calendar; events in Actuaciones)
                                │            ──▶ SumUp Hosted Checkout (deposit)
                                ├── D1 (booking requests)
                                └── one Workflow per booking: waits for the payment event (48 h timeout), then the privacy purge
```

Event driven, no polling and no cron. A booking request is non-binding: it creates yellow `⏳ PENDIENTE` events in
the calendar, a SumUp checkout and a durable **Cloudflare Workflow** for that booking. The workflow sleeps on
`waitForEvent` until SumUp's webhook (or the client's return page, a status query or a cancellation) wakes it; it then
asks SumUp for the real status. Paid → the events turn green `✅ CONFIRMADA`. If no payment
arrives within 48 h, the workflow's own timeout releases the date. Afterwards it sleeps until the privacy deadline and
deletes (unpaid) or anonymises (confirmed) the personal data.

## Development

```bash
npm install
npx wrangler d1 execute candlenightpiano-mcp --local --file schema.sql
npm run dev                                  # .dev.vars: ALLOW_NO_CALENDAR=true, FAKE_PAYMENTS=true
node test/smoke.mjs http://localhost:8787/mcp
```

## Deployment (one-off)

1. `npx wrangler login`
2. `npx wrangler d1 create candlenightpiano-mcp` → put the `database_id` in `wrangler.jsonc`, then
   `npx wrangler d1 execute candlenightpiano-mcp --remote --file schema.sql`
3. Notifications: in the settings of the *Actuaciones* calendar → *Other notifications*, set *New events*, *Changed
   events* and *Canceled events* to *Email*. Google then emails Litus on every new request, payment and expiry
   (event driven, no email service needed).
4. Google Cloud: project → enable the Google Calendar API → service account → JSON key. In Google Calendar, create an
   *Actuaciones* calendar and share it with the service account email with *Make changes to events*; share the main
   calendar with *See only free/busy (hide details)*.
5. SumUp: create an API key (Developers → API keys) and note the merchant code.
6. Secrets (typed by the owner, never committed):
   ```bash
   npx wrangler secret put GOOGLE_SERVICE_ACCOUNT_JSON < key.json
   npx wrangler secret put GOOGLE_CALENDAR_ID          # the Actuaciones calendar ID
   npx wrangler secret put GOOGLE_BUSY_CALENDAR_IDS    # main calendar ID(s), comma-separated
   npx wrangler secret put SUMUP_API_KEY
   npx wrangler secret put SUMUP_MERCHANT_CODE
   ```
7. `npm run deploy` → `node test/smoke.mjs https://mcp.candlenightpiano.com/mcp --read-only`

## Privacy

Only what `request_booking` needs is stored (name, email, optional phone, venue, notes). Unpaid requests are deleted
after 30 days; confirmed bookings are anonymised 12 months after the performance. No cookies, analytics or
conversation data. See [/privacy](https://mcp.candlenightpiano.com/privacy).

## License

MIT
