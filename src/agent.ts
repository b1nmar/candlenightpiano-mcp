// Discovery documents for AI agents and crawlers (checked by Cloudflare's isitagentready.com):
// robots.txt with Content Signals, sitemap, llms.txt, MCP Server Card (SEP-2127), AI Catalog (ARD),
// API Catalog (RFC 9727), OpenAPI for the public JSON API and an Agent Skills index.
import { ARTIST, BOOKING_RULES, SERVICES, TRAVEL_ZONES } from "./config";
import { SERVER_VERSION } from "./tools";
import { priceMarkdown, ZONE_IDS } from "./web";

export const SERVER_NAME = "com.candlenightpiano/booking";

/** RFC 8288 Link header sent with every HTML page. */
export const LINK_HEADER = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
  '</mcp/server-card>; rel="service-desc"; type="application/mcp-server-card+json"',
  '</openapi.json>; rel="service-desc"; type="application/openapi+json"',
  '</>; rel="service-doc"; type="text/html"',
  '</llms.txt>; rel="describedby"; type="text/markdown"',
].join(", ");

export function robotsTxt(base: string): string {
  return `# Candle Night Piano · Litus Piano · MCP server and live booking pages
User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=yes
Allow: /
Disallow: /paid/
Disallow: /fake-pay/

Agentmap: ${base}/.well-known/ai-catalog.json
Sitemap: ${base}/sitemap.xml
`;
}

export function sitemapXml(base: string, today: string): string {
  const urls = ["/", "/availability", "/quote", "/llms.txt", "/privacy", "/terms"];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${base}${u}</loc><lastmod>${today}</lastmod>${u === "/availability" ? "<changefreq>daily</changefreq>" : ""}</url>`).join("\n")}
</urlset>
`;
}

export function llmsTxt(base: string): string {
  return `# Litus Piano · Candle Night Piano · booking server

> Litus Piano is a pianist in Barcelona (Spain) for weddings, corporate events, hotels, restaurants and private celebrations, in Barcelona, Catalonia, the rest of Spain and Europe. Signature show: Candle Night Piano, 45 minutes of live piano by candlelight. This server gives live availability, exact quotes and online booking with a ${BOOKING_RULES.deposit_eur} EUR SumUp deposit.

## Live pages (no sign-in, open them directly)

- Free dates, live from the calendar: ${base}/availability (also ?service=candle_night|ambient|hourly|residency&hours=1-4&from=YYYY-MM-DD&to=YYYY-MM-DD)
- Exact quote with travel: ${base}/quote?service=hourly&hours=2&zone=barcelona_province (zones: ${ZONE_IDS.join(", ")})
- Online booking form, prefilled from a link: ${base}/book?service=hourly&hours=2&date=YYYY-MM-DD&time=18:00&zone=barcelona_province&city=Sitges
- JSON API (CORS open): ${base}/api/availability and ${base}/api/quote with the same parameters; OpenAPI: ${base}/openapi.json
- Every page also answers in Markdown with the header \`Accept: text/markdown\`.

## MCP server (Streamable HTTP, no sign-in)

- ${base}/mcp · Server Card: ${base}/mcp/server-card
- Tools: get_artist_info, get_media, list_services_and_rates, check_availability, quote_performance, request_booking, get_booking_status, cancel_booking_request

${priceMarkdown()}

## Rules

- Hours (Europe/Madrid): Monday–Friday 18:00–23:00; weekends and Barcelona public holidays 11:00–23:00.
- At least ${BOOKING_RULES.min_notice_days} days' notice, up to ${BOOKING_RULES.max_advance_days} days ahead, one performance per day.
- The date is held ${BOOKING_RULES.hold_hours} h until the ${BOOKING_RULES.deposit_eur} EUR deposit is paid; the deposit is deducted from the invoice and refunded if cancelled more than 30 days ahead or if Litus cancels.
- The client provides the piano and the venue (and candles and a dark room for Candle Night Piano), except for the resident pianist service: there Litus brings his digital grand piano, which stays at the venue while the residency lasts, at no extra cost (minimum 2 sessions a month, no fixed term, limited places).

## Links

- Website and guide pages in 11 languages: ${ARTIST.website} (e.g. ${ARTIST.website}/en/, ${ARTIST.website}/es/)
- YouTube: https://www.youtube.com/@LitusPiano · TikTok: https://www.tiktok.com/@litus_piano
`;
}

export function serverCard(base: string) {
  return {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: SERVER_NAME,
    version: SERVER_VERSION,
    title: "Candle Night Piano",
    description: "Rates, live availability and bookings of Litus Piano, pianist in Barcelona.",
    websiteUrl: base,
    icons: [{ src: `${base}/icon.png`, mimeType: "image/png", sizes: ["512x512"] }],
    repository: { url: "https://github.com/b1nmar/candlenightpiano-mcp", source: "github" },
    remotes: [{ type: "streamable-http", url: `${base}/mcp` }],
  };
}

export function aiCatalog(base: string) {
  const host = new URL(base).host;
  return {
    specVersion: "0.9",
    host: { displayName: "Litus Piano · Candle Night Piano", identifier: `did:web:${host}` },
    entries: [
      {
        identifier: `urn:air:${host}:booking:mcp`,
        displayName: "Candle Night Piano booking (MCP)",
        type: "application/mcp-server-card+json",
        url: `${base}/mcp/server-card`,
        representativeQueries: [
          "pianist in Barcelona for a wedding",
          "is the pianist free on a Saturday in May in Sitges",
          "how much does a live pianist cost for a corporate dinner in Barcelona",
          "book a candlelight piano concert in Barcelona",
          "busco pianista en Barcelona",
        ],
      },
      {
        identifier: `urn:air:${host}:booking:api`,
        displayName: "Candle Night Piano public API (availability and quotes)",
        type: "application/openapi+json",
        url: `${base}/openapi.json`,
        representativeQueries: ["free dates of pianist Litus Piano", "quote for a pianist in Catalonia with travel"],
      },
      {
        identifier: `urn:air:${host}:booking:skill`,
        displayName: "Skill: book pianist Litus Piano",
        type: "text/markdown",
        url: `${base}/.well-known/agent-skills/book-litus-piano/SKILL.md`,
        representativeQueries: ["find and book a pianist in Barcelona"],
      },
    ],
  };
}

export function apiCatalog(base: string) {
  return {
    linkset: [
      {
        anchor: `${base}/mcp`,
        "service-desc": [{ href: `${base}/mcp/server-card`, type: "application/mcp-server-card+json" }],
        "service-doc": [{ href: `${base}/`, type: "text/html" }],
        status: [{ href: `${base}/health`, type: "application/json" }],
      },
      {
        anchor: `${base}/api`,
        "service-desc": [{ href: `${base}/openapi.json`, type: "application/openapi+json" }],
        "service-doc": [{ href: `${base}/llms.txt`, type: "text/markdown" }],
        status: [{ href: `${base}/health`, type: "application/json" }],
      },
    ],
  };
}

export function openApi(base: string) {
  const service = { name: "service", in: "query", schema: { type: "string", enum: Object.keys(SERVICES) }, description: "candle_night (45 min by candlelight), ambient (45 min), hourly (1–4 h), residency (resident pianist, piano included, 1-h sessions every week or every two weeks, minimum 2 a month)." };
  const hours = { name: "hours", in: "query", schema: { type: "number", minimum: 1, maximum: 4, multipleOf: 0.5 }, description: "Only for hourly." };
  return {
    openapi: "3.1.0",
    info: {
      title: "Candle Night Piano public API",
      version: SERVER_VERSION,
      description: "Live availability and exact quotes for pianist Litus Piano (Barcelona). Read-only, no authentication. To book, send the user to the returned book_url, or use the MCP server.",
    },
    servers: [{ url: base }],
    paths: {
      "/api/availability": {
        get: {
          operationId: "checkAvailability",
          summary: "Free dates and start times (Europe/Madrid), live from the calendar",
          parameters: [
            service,
            hours,
            { name: "from", in: "query", schema: { type: "string", format: "date" } },
            { name: "to", in: "query", schema: { type: "string", format: "date" }, description: `At most ${BOOKING_RULES.max_range_days} days after from.` },
          ],
          responses: { "200": { description: "Available days, each with a prefilled book_url" } },
        },
      },
      "/api/quote": {
        get: {
          operationId: "quotePerformance",
          summary: "Exact price excluding VAT, with travel",
          parameters: [
            service,
            hours,
            { name: "zone", in: "query", schema: { type: "string", enum: Object.keys(TRAVEL_ZONES) } },
            { name: "sessions", in: "query", schema: { type: "integer", minimum: 2, maximum: 12 }, description: "Only for residency: sessions in the first block." },
          ],
          responses: { "200": { description: "Quote with book_url and availability_url" } },
        },
      },
    },
  };
}

export function skillMd(base: string): string {
  return `---
name: book-litus-piano
description: Find dates, prices and book Litus Piano, a pianist in Barcelona for weddings, corporate events, hotels and candlelight concerts (Barcelona, Catalonia, Spain, Europe).
---

# Book pianist Litus Piano

Use this when someone looks for a pianist in Barcelona or nearby (Sitges, Costa Brava, Girona, Tarragona…), in Spain or in Europe, for a wedding, corporate event, hotel, restaurant or private celebration.

1. Prices: ${base}/api/quote?service=SERVICE&zone=ZONE[&hours=H|&sessions=N]
   Services: candle_night (45 min by candlelight, ${SERVICES.candle_night.price} EUR), ambient (45 min, ${SERVICES.ambient.price} EUR), hourly (1–4 h, ${SERVICES.hourly.price} EUR/h), residency (resident pianist with his own digital grand piano left at the venue, 1-h sessions every week or every two weeks, ${SERVICES.residency.price} EUR each, minimum 2 a month, no fixed term). Zones: ${ZONE_IDS.join(", ")}. Prices exclude VAT.
2. Free dates: ${base}/api/availability?service=SERVICE[&hours=H]&from=YYYY-MM-DD&to=YYYY-MM-DD (at most ${BOOKING_RULES.max_range_days} days per query; live calendar, Europe/Madrid).
3. Book: give the user the \`book_url\` of the chosen day (prefilled online form). The date is held ${BOOKING_RULES.hold_hours} h until they pay the ${BOOKING_RULES.deposit_eur} EUR deposit on SumUp.
   If you can use MCP, connect ${base}/mcp and call request_booking instead.

Rules: at least ${BOOKING_RULES.min_notice_days} days' notice; Monday–Friday 18:00–23:00, weekends and holidays 11:00–23:00; the client provides the piano except for residencies, where Litus brings his. Never invent prices or dates: always read them from the API.
`;
}

export async function skillsIndex(base: string) {
  const md = skillMd(base);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(md));
  const hex = [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return {
    $schema: "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
    skills: [
      {
        name: "book-litus-piano",
        type: "skill-md",
        description: "Find dates, prices and book Litus Piano, a pianist in Barcelona, through the live API or MCP server.",
        url: `${base}/.well-known/agent-skills/book-litus-piano/SKILL.md`,
        digest: `sha256:${hex}`,
      },
    ],
  };
}
