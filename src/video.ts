// Serves the ChatGPT review video (public/review/). Same code as the website Worker.
import type { Env } from "./env";

/**
 * Video with byte ranges. Static assets ignore the Range header and always answer 200 with the whole file, and
 * Safari on iPhone will not play an MP4 served that way, so the Worker slices it (the clips are a few MB).
 */
export async function video(request: Request, env: Env): Promise<Response> {
  if (!env.ASSETS) return new Response("Not found", { status: 404 });
  const res = await env.ASSETS.fetch(new Request(request.url));
  if (!res.ok) return res;
  const headers = new Headers(res.headers);
  headers.set("x-robots-tag", "noindex, nofollow");
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", "public, max-age=3600");
  const range = request.headers.get("range");
  if (!range) return new Response(request.method === "HEAD" ? null : res.body, { status: 200, headers });

  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  const m = range.match(/^bytes=(\d*)-(\d*)$/);
  let start = NaN, end = NaN;
  if (m && (m[1] || m[2])) {
    if (m[1]) {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    } else {
      start = Math.max(size - Number(m[2]), 0); // suffix: the last N bytes
      end = size - 1;
    }
  }
  if (!(start >= 0 && start <= end && start < size)) {
    headers.set("content-range", `bytes */${size}`);
    headers.delete("content-length");
    return new Response(null, { status: 416, headers });
  }
  headers.set("content-range", `bytes ${start}-${end}/${size}`);
  headers.set("content-length", String(end - start + 1));
  return new Response(request.method === "HEAD" ? null : buf.slice(start, end + 1), { status: 206, headers });
}
