import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Env } from "./env";
import { bookingByCheckout, bookingById, housekeeping, syncBooking } from "./logic";
import { landingPage, paidPage, privacyPage, termsPage } from "./pages";
import { createServer } from "./tools";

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

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    },
  });
}

async function handleMcp(request: Request, env: Env): Promise<Response> {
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
  const server = createServer(env);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return withCors(await transport.handleRequest(request));
  } finally {
    // Response is fully buffered (enableJsonResponse), so it is safe to close.
    void server.close();
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (path === "/mcp") return handleMcp(request, env);

    if (path === "/sumup/webhook" && request.method === "POST") {
      // Never trust the payload: look the checkout up and ask SumUp for its real status.
      let id: string | undefined;
      try {
        id = ((await request.json()) as { id?: string }).id;
      } catch {
        /* ignore */
      }
      if (id) {
        const row = await bookingByCheckout(env, id);
        if (row) ctx.waitUntil(syncBooking(env, row).then(() => undefined));
      }
      return new Response(null, { status: 200 });
    }

    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", { status: 405 });

    if (path === "/") return html(landingPage(env));
    if (path === "/privacy") return html(privacyPage());
    if (path === "/terms") return html(termsPage());
    if (path === "/health") return Response.json({ ok: true });

    const paid = path.match(/^\/paid\/(CNP-[A-Z0-9]{6,12})$/);
    if (paid) {
      const row = await bookingById(env, paid[1]);
      const synced = row ? await syncBooking(env, row) : null;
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

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(housekeeping(env));
  },
} satisfies ExportedHandler<Env>;
