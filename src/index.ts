import { video } from "./video";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Env } from "./env";
import { bookingByCheckout, bookingById, publicBooking, syncBooking, type Channel } from "./logic";
import { aiCatalog, apiCatalog, LINK_HEADER, llmsTxt, openApi, robotsTxt, serverCard, sitemapXml, skillMd, skillsIndex } from "./agent";
import { landingPage, paidPage, privacyPage, termsPage } from "./pages";
import { todayLocal } from "./time";
import {
  availabilityJson,
  availabilityMarkdown,
  availabilityPage,
  availabilityQuery,
  bookFormValues,
  bookJson,
  bookPage,
  holdJson,
  quoteJson,
  quoteMarkdown,
  quotePage,
  quoteQuery,
  submitBooking,
} from "./web";
import { UserError } from "./logic";
import { createServer } from "./tools";
import { pokeBooking } from "./workflow";

export { BookingFlow } from "./workflow";

const CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "content-type, accept, authorization, mcp-session-id, mcp-protocol-version, last-event-id",
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
  "access-control-max-age": "86400",
};

function withCors(res: Response): Response {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v);
  return r;
}

function html(body: string, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'self'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      link: LINK_HEADER,
      vary: "Accept",
      ...extra,
    },
  });
}

function markdown(body: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: { "content-type": "text/markdown; charset=utf-8", vary: "Accept", link: LINK_HEADER, "access-control-allow-origin": "*", ...extra },
  });
}

function text(body: string, type: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    headers: { "content-type": type, "access-control-allow-origin": "*", "cache-control": "public, max-age=3600", ...extra },
  });
}

function json(data: unknown, type = "application/json", status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": `${type}; charset=utf-8`, "access-control-allow-origin": "*", "cache-control": "public, max-age=3600", ...extra },
  });
}

const wantsMarkdown = (r: Request) => /text\/markdown/i.test(r.headers.get("accept") ?? "");

/** Live pages read Google Calendar: cache them 5 minutes at the edge so crawlers do not hammer the API. */
async function cached(request: Request, ctx: ExecutionContext, variant: string, make: () => Promise<Response>): Promise<Response> {
  const key = new Request(`${request.url}${request.url.includes("?") ? "&" : "?"}__v=${variant}`, { method: "GET" });
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await make();
  if (res.status === 200) {
    const copy = new Response(res.clone().body, res);
    copy.headers.set("cache-control", "public, max-age=300");
    ctx.waitUntil(cache.put(key, copy));
  }
  return res;
}

async function handleMcp(request: Request, env: Env, channel: Channel = "claude"): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return withCors(
      new Response(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed: use POST." }, id: null }), {
        status: 405,
        headers: { "content-type": "application/json", allow: "POST, OPTIONS" },
      }),
    );
  }
  const server = createServer(env, channel);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return withCors(await transport.handleRequest(request));
  } finally {
    // Response is fully buffered (enableJsonResponse), so it is safe to close.
    void server.close();
  }
}

/** Writes from the website's booking page. Only that page may call them from a browser. */
async function siteApi(request: Request, env: Env, run: (body: Record<string, unknown>) => Promise<unknown>): Promise<Response> {
  const headers = { "access-control-allow-origin": env.SITE_URL, vary: "Origin", "cache-control": "no-store" };
  if (request.headers.get("origin") !== env.SITE_URL) return Response.json({ error: "forbidden" }, { status: 403, headers });
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new UserError("Invalid request.");
    return Response.json(await run(body as Record<string, unknown>), { headers });
  } catch (e) {
    if (e instanceof UserError) return Response.json({ error: e.code, message: e.message }, { status: e.code === "unavailable" ? 503 : 400, headers });
    console.error("site api", e);
    return Response.json({ error: "unavailable", message: "The booking service is not responding." }, { status: 503, headers });
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path.startsWith("/review/") && (request.method === "GET" || request.method === "HEAD")) return video(request, env);
    if (path === "/mcp") return handleMcp(request, env);
    // ChatGPT plugins may not link to a checkout page: same tools, but the deposit link is emailed by Litus.
    if (path === "/chatgpt/mcp") return handleMcp(request, env, "chatgpt");

    if (path === "/sumup/webhook" && request.method === "POST") {
      // Event driven: wake the booking's workflow, which asks SumUp for the real status (never trusts the payload).
      let id: string | undefined;
      try {
        id = ((await request.json()) as { id?: string }).id;
      } catch {
        /* ignore */
      }
      if (id) {
        const row = await bookingByCheckout(env, id);
        if (row) ctx.waitUntil(pokeBooking(env, row.id));
      }
      return new Response(null, { status: 200 });
    }

    const base = env.PUBLIC_BASE_URL;

    if (path === "/book" && request.method === "POST") {
      const r = await submitBooking(env, await request.formData());
      return html(r.html, r.ok ? 200 : 400, { "cache-control": "no-store" });
    }
    if (path === "/api/hold" && request.method === "POST") {
      return siteApi(request, env, (body) => holdJson(env, body, request.headers.get("cf-connecting-ip") ?? "local"));
    }
    if (path === "/api/book" && request.method === "POST") return siteApi(request, env, (body) => bookJson(env, body));
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });

    // ---- discovery documents for agents and crawlers
    if (path === "/robots.txt") return text(robotsTxt(base), "text/plain; charset=utf-8");
    if (path === "/sitemap.xml") return text(sitemapXml(base, todayLocal()), "application/xml; charset=utf-8");
    if (path === "/llms.txt") return text(llmsTxt(base), "text/markdown; charset=utf-8");
    if (path === "/mcp/server-card" || path === "/.well-known/mcp/server-card.json" || path === "/.well-known/mcp.json") {
      return json(serverCard(base), "application/mcp-server-card+json");
    }
    if (path === "/.well-known/ai-catalog.json" || path === "/.well-known/ard.json") return json(aiCatalog(base), "application/ai-catalog+json");
    if (path === "/.well-known/api-catalog") return json(apiCatalog(base), "application/linkset+json");
    if (path === "/openapi.json") return json(openApi(base), "application/openapi+json");
    if (path === "/.well-known/agent-skills/index.json") return json(await skillsIndex(base));
    if (path === "/.well-known/agent-skills/book-litus-piano/SKILL.md") return text(skillMd(base), "text/markdown; charset=utf-8");

    // ---- live pages and JSON API for assistants that browse (no MCP needed)
    if (path === "/api/availability") {
      return cached(request, ctx, "json", async () => {
        try {
          return json(await availabilityJson(env, base, availabilityQuery(url.searchParams)), "application/json", 200, { "cache-control": "public, max-age=300" });
        } catch (e) {
          return json({ error: e instanceof UserError ? e.message : "Availability is temporarily unavailable." }, "application/json", e instanceof UserError ? 400 : 503);
        }
      });
    }
    if (path === "/api/quote") {
      try {
        return json(quoteJson(base, quoteQuery(url.searchParams)));
      } catch (e) {
        return json({ error: e instanceof UserError ? e.message : "Could not compute the quote." }, "application/json", 400);
      }
    }
    const booking = path.match(/^\/api\/booking\/(CNP-[A-Z0-9]{6,12})$/);
    if (booking) {
      const b = await publicBooking(env, booking[1]);
      return json(b ?? { error: "not_found" }, "application/json", b ? 200 : 404, { "cache-control": "no-store" });
    }
    if (path === "/availability" || path === "/disponibilidad") {
      const q = availabilityQuery(url.searchParams);
      return wantsMarkdown(request)
        ? cached(request, ctx, "md", async () => markdown(await availabilityMarkdown(env, base, q)))
        : cached(request, ctx, "html", async () => html(await availabilityPage(env, base, q)));
    }
    if (path === "/quote" || path === "/presupuesto") {
      const q = quoteQuery(url.searchParams);
      const asked = url.searchParams.has("service");
      return wantsMarkdown(request) ? markdown(quoteMarkdown(base, q, asked)) : html(quotePage(base, q, asked));
    }
    if (path === "/book" || path === "/reservar") {
      // People go on to the website's form; assistants without JavaScript (or with ?plain=1) stay on this one.
      const nonce = crypto.randomUUID();
      const forward = url.searchParams.has("plain") ? undefined : { url: `${env.SITE_URL}/reservar/${url.search}`, nonce };
      return html(bookPage(bookFormValues(url.searchParams), undefined, forward), 200, {
        "cache-control": "no-store",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'self'`,
      });
    }

    if (path === "/") return wantsMarkdown(request) ? markdown(llmsTxt(base)) : html(landingPage(env));
    if (path === "/privacy") return html(privacyPage());
    if (path === "/terms") return html(termsPage());
    if (path === "/health") return Response.json({ ok: true });

    const paid = path.match(/^\/paid\/(CNP-[A-Z0-9]{6,12})$/);
    if (paid) {
      const row = await bookingById(env, paid[1]);
      const synced = row ? await syncBooking(env, row) : null;
      if (row && synced && synced.status !== row.status) ctx.waitUntil(pokeBooking(env, row.id));
      return html(paidPage(synced?.status ?? "unknown", paid[1]));
    }

    const fake = path.match(/^\/fake-pay\/(CNP-[A-Z0-9]{6,12})$/);
    if (fake && env.FAKE_PAYMENTS === "true") {
      await env.DB.prepare("UPDATE bookings SET fake_paid = 1 WHERE id = ?").bind(fake[1]).run();
      return Response.redirect(`${url.origin}/paid/${fake[1]}`, 302);
    }

    if (path === "/.well-known/openai-apps-challenge" && env.OPENAI_APPS_CHALLENGE) {
      return new Response(env.OPENAI_APPS_CHALLENGE, { headers: { "content-type": "text/plain" } });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
