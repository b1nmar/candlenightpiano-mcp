import { ARTIST, BOOKING_RULES, CANCELLATION_POLICY, SERVICES, TRAVEL_ZONES, VAT_NOTE } from "./config";
import type { Env } from "./env";

const LAST_UPDATED = "2026-12-23";

export function layout(title: string, body: string, opts: { noindexForm?: boolean } = {}): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>${opts.noindexForm ? '\n<meta name="robots" content="noindex">' : ""}
<link rel="ai-catalog" href="/.well-known/ai-catalog.json"><link rel="alternate" type="text/markdown" href="/llms.txt">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" type="image/svg+xml" href="/icon.svg"><link rel="apple-touch-icon" href="/icon-192.png">
<style>
  :root{color-scheme:dark}
  body{margin:0;background:#0d0a07;color:#efe6d8;font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  main{max-width:760px;margin:0 auto;padding:48px 22px 80px}
  h1{font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:2.2rem;color:#e8b463;margin:.2em 0 .4em}
  h2{font-family:Georgia,serif;font-weight:400;color:#e8b463;margin-top:2em}
  a{color:#e8b463}
  code,pre{background:#1d1610;border:1px solid #3a2c1c;border-radius:6px;padding:2px 6px;font-size:.92em}
  pre{padding:14px;overflow:auto}
  table{border-collapse:collapse;width:100%;margin:1em 0}
  th,td{border-bottom:1px solid #3a2c1c;padding:8px 6px;text-align:left;vertical-align:top}
  .eyebrow{letter-spacing:.2em;text-transform:uppercase;font-size:.78rem;color:#b89b72}
  .muted{color:#b3a48f;font-size:.92rem}
  footer{margin-top:60px;color:#8f826f;font-size:.85rem}
  form.row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:1.2em 0}
  form.book{display:grid;gap:12px;margin:1.4em 0}
  label{font-size:.9rem;color:#b3a48f}
  input,select,textarea,button{font:inherit;background:#1d1610;color:#efe6d8;border:1px solid #3a2c1c;border-radius:8px;padding:8px 10px;max-width:100%}
  form.book input,form.book select,form.book textarea{width:100%}
  button,.btn{background:#e8b463;color:#1a1208;border:0;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;padding:10px 18px;border-radius:999px}
  .check{display:flex;gap:8px;align-items:center}
  .check input{width:auto}
  .hp{position:absolute;left:-9999px}
  .error{color:#ffb4a0}
</style></head><body><main>${body}
<footer>${ARTIST.name} · Barcelona · <a href="${ARTIST.website}">candlenightpiano.com</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>
</main></body></html>`;
}

export function landingPage(env: Env): string {
  const mcp = `${env.PUBLIC_BASE_URL}/mcp`;
  const services = Object.values(SERVICES)
    .map((s) => `<tr><td><b>${s.name}</b><br><span class="muted">${s.summary}</span></td><td>${s.price} € / ${s.unit}</td></tr>`)
    .join("");
  const zones = Object.values(TRAVEL_ZONES)
    .map((z) => `<tr><td>${z.name}</td><td>${z.fee === null ? "quoted case by case" : `+${z.fee} €`}${z.accommodation_extra ? " + accommodation" : ""}</td></tr>`)
    .join("");
  return layout(
    "Candle Night Piano · MCP server",
    `<p class="eyebrow">Litus Piano presents</p>
<img src="/icon.png" alt="" width="72" height="72" style="border-radius:16px;margin:6px 0 2px">
<h1>Book Candle Night Piano from your AI assistant</h1>
<p>This is the official <a href="https://modelcontextprotocol.io">Model Context Protocol</a> server of <b>${ARTIST.name}</b>, a pianist based in Barcelona.
Connect it to Claude, ChatGPT or any MCP client to check his rates, see his free dates and times, get an exact quote and book a performance, paying a ${BOOKING_RULES.deposit_eur} € deposit on SumUp.</p>

<h2>Connect</h2>
<p>Server URL (Streamable HTTP, no sign-in needed):</p>
<pre>${mcp}</pre>
<ul>
<li><b>Claude</b> (claude.ai or the desktop app): Settings → Connectors → <i>Add custom connector</i> → paste the URL.</li>
<li><b>Claude Code</b>: <code>claude mcp add --transport http candle-night-piano ${mcp}</code></li>
<li><b>ChatGPT</b>: Settings → Apps → Advanced → Developer mode → <i>Create</i> → paste the URL, no authentication.</li>
</ul>
<p>Then just ask, for example: <i>“Is Litus Piano free on a Saturday evening in May for a wedding in Sitges? How much would it cost?”</i></p>

<h2>No MCP? Open these pages</h2>
<ul>
<li><a href="/availability">Free dates, live</a> (also in Markdown with <code>Accept: text/markdown</code>, or JSON at <a href="/api/availability">/api/availability</a>)</li>
<li><a href="/quote">Exact quote with travel</a> (JSON at <a href="/api/quote?service=hourly&amp;hours=2&amp;zone=barcelona_province">/api/quote</a>)</li>
<li><a href="/book">Book online</a>: the same booking flow in a web form, which can be prefilled from a link such as <code>/book?service=hourly&amp;hours=2&amp;date=YYYY-MM-DD&amp;time=18:00&amp;zone=barcelona_province&amp;city=Sitges</code></li>
</ul>

<h2>Tools</h2>
<table>
<tr><th>Tool</th><th>What it does</th></tr>
<tr><td><code>get_artist_info</code></td><td>Biography, repertoire and links.</td></tr>
<tr><td><code>get_media</code></td><td>Photos of real performances and a short demo video.</td></tr>
<tr><td><code>list_services_and_rates</code></td><td>Services, prices, travel fees, hours, deposit and cancellation policy.</td></tr>
<tr><td><code>check_availability</code></td><td>Free dates and start times, read live from Litus's calendar.</td></tr>
<tr><td><code>quote_performance</code></td><td>Exact price breakdown for a service and place.</td></tr>
<tr><td><code>request_booking</code></td><td>Holds the date for ${BOOKING_RULES.hold_hours} h and returns the SumUp link to pay the deposit.</td></tr>
<tr><td><code>get_booking_status</code></td><td>Status of a booking request (needs booking ID + email).</td></tr>
<tr><td><code>cancel_booking_request</code></td><td>Cancels an unpaid booking request.</td></tr>
</table>

<h2>Rates</h2>
<table>${services}</table>
<p class="muted">${VAT_NOTE} The client provides the piano and the venue (and the candles for Candle Night), except for the resident pianist: Litus brings his digital grand piano and leaves it at the venue while the residency lasts, at no extra cost.</p>
<h2>Travel</h2>
<table>${zones}</table>
<h2>Hours</h2>
<p>Monday to Friday 18:00–23:00 · Saturday and Sunday 11:00–23:00 (Europe/Madrid). At least ${BOOKING_RULES.min_notice_days} days' notice.</p>
<h2>How booking works</h2>
<ol>
<li>The assistant checks availability and gives you the quote.</li>
<li>You confirm the details and accept the cancellation policy; the date is held for ${BOOKING_RULES.hold_hours} hours.</li>
<li>You pay the ${BOOKING_RULES.deposit_eur} € deposit on SumUp's secure page (card, Apple Pay, Google Pay). The date is then confirmed.</li>
<li>Litus contacts you for the details and invoices the balance as usual.</li>
</ol>
<h2>Cancellation policy</h2>
<ul>${CANCELLATION_POLICY.map((c) => `<li>${c}</li>`).join("")}</ul>
<h2>Support</h2>
<p>Questions or problems: the contact options at <a href="${ARTIST.website}/#reserva">candlenightpiano.com</a>. Source code: <a href="https://github.com/b1nmar/candlenightpiano-mcp">github.com/b1nmar/candlenightpiano-mcp</a>.</p>`,
  );
}

export function privacyPage(): string {
  return layout(
    "Privacy policy · Candle Night Piano MCP",
    `<p class="eyebrow">Candle Night Piano · MCP server</p>
<h1>Privacy policy</h1>
<p class="muted">Last updated ${LAST_UPDATED}</p>
<p>This policy covers the Candle Night Piano MCP server at <code>mcp.candlenightpiano.com</code>, which lets AI assistants (such as Claude or ChatGPT) check the rates and availability of the pianist Litus Piano and request bookings on behalf of their users.</p>

<h2>Who is responsible</h2>
<p>${ARTIST.name}, pianist based in Barcelona, Spain. Contact: through the options at <a href="${ARTIST.website}/#reserva">candlenightpiano.com</a>.</p>

<h2>What data we receive</h2>
<ul>
<li><b>Questions about rates, availability and quotes</b>: only the parameters the assistant sends (service, dates, travel zone). They contain no personal data and are not stored.</li>
<li><b>Choosing a date on the website's booking form</b>: the date is kept for you for ${BOOKING_RULES.form_hold_minutes} minutes, together with a shortened hash of your network address, used only to stop one visitor from blocking many dates. Both are deleted when the booking is made or shortly after the time is up.</li>
<li><b>Booking requests</b>: the name, email and (optionally) phone number of the person booking, the organisation, the venue and its address, the event type and any notes you choose to add. This is what is needed to hold the date and contact you.</li>
<li><b>Payments</b>: the deposit is paid on SumUp's own page. We never receive or store card numbers; we only ask SumUp whether the payment was completed.</li>
</ul>
<p>We do not receive your conversation with the assistant, only the data the assistant passes to each tool. We do not use cookies, analytics or advertising, and we never sell or share data for marketing.</p>

<h2>What we use it for</h2>
<p>Only to manage your booking: hold and confirm the date, notify Litus, let you check or cancel the request, and contact you about the performance. Legal basis: taking steps at your request before entering into a contract, and performing it (GDPR art. 6(1)(b)).</p>

<h2>Who processes it</h2>
<ul>
<li><b>Cloudflare</b> (hosting and database).</li>
<li><b>Google</b> (Litus's Google Calendar, where the booking is noted and which notifies Litus by email).</li>
<li><b>SumUp</b> (payment of the deposit, under its own privacy policy).</li>
<li><b>Resend</b> (sends you the emails about your own booking: the hold, one reminder, and its confirmation or expiry; it keeps a log for 30 days).</li>
</ul>
<p>Some of these providers may process data outside the European Economic Area under the safeguards required by the GDPR.</p>

<h2>How long we keep it</h2>
<ul>
<li>Unpaid, expired or cancelled booking requests: deleted 30 days after they were created.</li>
<li>Confirmed bookings: contact details are anonymised 12 months after the performance. Invoices are kept as required by tax law.</li>
</ul>

<h2>Your rights</h2>
<p>You can ask for access to, correction or deletion of your data, or object to its use, through the contact options at <a href="${ARTIST.website}/#reserva">candlenightpiano.com</a>. You can also complain to the Spanish data protection authority (<a href="https://www.aepd.es">AEPD</a>).</p>`,
  );
}

export function termsPage(): string {
  return layout(
    "Terms · Candle Night Piano MCP",
    `<p class="eyebrow">Candle Night Piano · MCP server</p>
<h1>Terms of use</h1>
<p class="muted">Last updated ${LAST_UPDATED}</p>
<ul>
<li>The server is provided free of charge to let AI assistants consult the rates and availability of ${ARTIST.name} and request bookings.</li>
<li>Rates are in euros and exclude VAT. ${VAT_NOTE}</li>
<li>Availability is read live from Litus's calendar but a date is only guaranteed once the ${BOOKING_RULES.deposit_eur} € deposit of a booking request is paid.</li>
<li>A booking request is non-binding and holds the date for ${BOOKING_RULES.hold_hours} hours. Paying the deposit confirms the booking under the cancellation policy below.</li>
<li>Details of the performance (piano, room, repertoire, schedule on the day) are agreed directly with Litus, who invoices the balance.</li>
<li>Requests that are abusive or contain false data may be cancelled.</li>
</ul>
<h2>Cancellation policy</h2>
<ul>${CANCELLATION_POLICY.map((c) => `<li>${c}</li>`).join("")}</ul>`,
  );
}

export function paidPage(status: string, id: string): string {
  const msg: Record<string, [string, string]> = {
    confirmed: ["Thank you! Your date is confirmed", "The deposit has been received. Litus will contact you soon to prepare the performance."],
    pending_payment: [
      "Payment being processed",
      "We have not received the payment confirmation from SumUp yet. If you completed the payment, it will be confirmed in a few minutes; you can check it by asking your assistant for the booking status.",
    ],
    expired: ["This booking request has expired", "The deposit was not paid in time and the date was released. You can make a new request."],
    cancelled: ["This booking request was cancelled", "Nothing was charged."],
  };
  const [t, b] = msg[status] ?? ["Booking not found", "Check the link or ask your assistant for the booking status."];
  return layout(`${t} · Candle Night Piano`, `<p class="eyebrow">Booking ${id}</p><h1>${t}</h1><p>${b}</p><p><a href="${ARTIST.website}">Back to candlenightpiano.com</a></p>`);
}
