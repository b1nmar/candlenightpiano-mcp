// candlenightpiano.com edge: GitHub Pages is the origin; this Worker never changes the pages themselves.
const SITE = "https://candlenightpiano.com";
const MCP = "https://mcp.candlenightpiano.com";

const LINK = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
  `<${MCP}/mcp/server-card>; rel="service-desc"; type="application/mcp-server-card+json"`,
  `<${MCP}/openapi.json>; rel="service-desc"; type="application/openapi+json"`,
  `<${SITE}/en/>; rel="service-doc"; type="text/html"`,
  '</llms.txt>; rel="describedby"; type="text/markdown"',
].join(", ");

interface Env {
  AI?: { toMarkdown(files: { name: string; blob: Blob }[]): Promise<{ data?: string; format?: string }[]> };
}

function withAgentHeaders(res: Response, extra: Record<string, string> = {}): Response {
  const r = new Response(res.body, res);
  r.headers.set("link", LINK);
  r.headers.set("vary", "Accept");
  for (const [k, v] of Object.entries(extra)) r.headers.set(k, v);
  return r;
}

function markdown(body: string, status = 200): Response {
  return withAgentHeaders(new Response(body, { status }), {
    "content-type": "text/markdown; charset=utf-8",
    "cache-control": "public, max-age=600",
    "access-control-allow-origin": "*",
  });
}

async function originText(url: string): Promise<Response> {
  return fetch(url, { headers: { accept: "text/html,text/markdown,*/*" }, cf: { cacheTtl: 300 } } as RequestInit);
}

/** Markdown version of a page: curated index.md for the guide pages, llms.txt for the home page, else converted HTML. */
async function toMarkdown(url: URL, env: Env): Promise<Response> {
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const r = await originText(`${SITE}/llms.txt`);
    if (r.ok) return markdown(await r.text());
  }
  if (url.pathname.endsWith("/")) {
    const r = await originText(`${SITE}${url.pathname}index.md`);
    if (r.ok && (r.headers.get("content-type") ?? "").includes("markdown")) return markdown(await r.text());
  }
  const page = await originText(`${SITE}${url.pathname}${url.search}`);
  const type = page.headers.get("content-type") ?? "";
  if (!page.ok || !type.includes("text/html")) return withAgentHeaders(page); // not a page: return it unchanged
  const html = await page.text();
  if (env.AI) {
    try {
      const [res] = await env.AI.toMarkdown([{ name: "page.html", blob: new Blob([html], { type: "text/html" }) }]);
      if (res?.data) return markdown(res.data);
    } catch (e) {
      console.error("toMarkdown failed", e);
    }
  }
  // Last resort: plain text of the page.
  const text = html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<\/(p|div|section|li|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return markdown(text);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.hostname === "www.candlenightpiano.com") {
      return Response.redirect(`${SITE}${url.pathname}${url.search}`, 301);
    }
    if (request.method !== "GET" && request.method !== "HEAD") return fetch(request);

    // RFC 9727 API Catalog: same document as the MCP server's (its anchors point there).
    if (url.pathname === "/.well-known/api-catalog") {
      const r = await fetch(`${MCP}/.well-known/api-catalog`);
      return new Response(r.body, {
        status: r.status,
        headers: { "content-type": "application/linkset+json; charset=utf-8", "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" },
      });
    }

    if (/text\/markdown/i.test(request.headers.get("accept") ?? "")) return toMarkdown(url, env);

    const res = await fetch(request);
    if (!(res.headers.get("content-type") ?? "").includes("text/html")) return res;
    return withAgentHeaders(res);
  },
} satisfies ExportedHandler<Env>;
