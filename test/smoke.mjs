// End-to-end smoke test against a running server.
//   node test/smoke.mjs http://localhost:8787/mcp           (read tools + full booking flow, needs FAKE_PAYMENTS)
//   node test/smoke.mjs https://mcp.candlenightpiano.com/mcp --read-only
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] ?? "http://localhost:8787/mcp";
const readOnly = process.argv.includes("--read-only");
const client = new Client({ name: "smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));

let failures = 0;
function check(cond, msg) {
  console.log(`${cond ? "✔" : "✘"} ${msg}`);
  if (!cond) failures++;
}
async function call(name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? "";
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {}
  return { isError: Boolean(r.isError), text, data };
}

const { tools } = await client.listTools();
check(tools.length === 8, `8 tools listed (${tools.map((t) => t.name).join(", ")})`);
for (const t of tools) {
  const a = t.annotations ?? {};
  check(Boolean(t.title) && (a.readOnlyHint === true || typeof a.destructiveHint === "boolean"), `${t.name} has title + annotations`);
}

const info = await call("get_artist_info");
check(info.data?.name === "Litus Piano", "artist info");

const media = await call("get_media");
check(media.data?.photos?.length >= 5 && media.data?.demo_video?.url?.endsWith(".mp4"), "media: photos + demo video links");
const mediaImg = await client.callTool({ name: "get_media", arguments: { include_images: true } });
check(mediaImg.content.filter((c) => c.type === "image").length === 3, "media: 3 featured photos inline");

const rates = await call("list_services_and_rates");
check(rates.data?.public_holidays?.dates?.length === 13 && rates.data?.public_holidays?.movable?.length === 6, "public holidays listed (13 fixed + Easter-based)");
check(rates.data?.services?.find((s) => s.id === "candle_night")?.price === 300, "candle night = 300 EUR");

const q1 = await call("quote_performance", { service: "candle_night", travel_zone: "catalonia" });
check(q1.data?.total_excl_vat === 390 && q1.data?.balance_excl_vat === 290, `quote candle_night catalonia = 390 (${q1.data?.total_excl_vat})`);
const q2 = await call("quote_performance", { service: "residency", travel_zone: "barcelona_province", sessions: 6 });
check(q2.data?.total_excl_vat === 6 * 150 + 6 * 40, `quote residency x6 province = 1140 (${q2.data?.total_excl_vat})`);
const q3 = await call("quote_performance", { service: "hourly", travel_zone: "europe", hours: 2.5 });
check(q3.data?.total_excl_vat === null && q3.data?.performance_fee === 450, "quote hourly 2.5h europe = 450 + travel on request");
const q4 = await call("quote_performance", { service: "hourly", travel_zone: "spain", hours: 7 });
check(q4.isError, `hourly 7h rejected: ${q4.text.slice(0, 80)}`);

// Find a Saturday ~3 weeks ahead.
const d = new Date();
d.setUTCDate(d.getUTCDate() + 21);
while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
const sat = d.toISOString().slice(0, 10);
const mon = new Date(d.getTime() + 2 * 86400000).toISOString().slice(0, 10);

const av = await call("check_availability", { service: "candle_night", date_from: sat, date_to: mon });
check(av.data?.available_days?.length >= 1, `availability ${sat}..${mon}: ${JSON.stringify(av.data?.available_days)}`);
// 25 Dec is a public holiday: weekend hours (from 11:00) whatever the weekday.
const xmasYear = new Date().getUTCMonth() === 11 && new Date().getUTCDate() > 21 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear();
const xmas = await call("check_availability", { service: "ambient", date_from: `${xmasYear}-12-25` });
const xd = xmas.data?.available_days?.[0];
// Against production the real calendar may block part of the day, so only the holiday label is checked there.
check(!xd || (xd.holiday && (readOnly || xd.start_times.startsWith("11:00"))), `25 Dec uses holiday hours: ${JSON.stringify(xd)}`);
const past = await call("check_availability", { service: "ambient", date_from: "2020-01-01" });
check(!past.isError && past.data?.available_days?.length === 0, "past date → no availability with a note");

if (!readOnly) {
  const bad = await call("request_booking", {
    service: "candle_night", date: mon, start_time: "12:00", travel_zone: "barcelona_city", city: "Barcelona", country: "Spain",
    client_name: "Test Client", client_email: "test@example.com", accept_cancellation_policy: true,
  });
  check(bad.isError && /outside/.test(bad.text), `Monday 12:00 rejected: ${bad.text.slice(0, 100)}`);

  const noPolicy = await call("request_booking", {
    service: "candle_night", date: sat, start_time: "20:00", travel_zone: "barcelona_city", city: "Barcelona", country: "Spain",
    client_name: "Test Client", client_email: "test@example.com", accept_cancellation_policy: false,
  });
  check(noPolicy.isError, "booking without accepting policy rejected");

  const b = await call("request_booking", {
    service: "candle_night", date: sat, start_time: "20:00", travel_zone: "barcelona_city", city: "Barcelona", country: "Spain",
    venue_name: "Hotel Test", client_name: "Test Client", client_email: "Test@Example.com", accept_cancellation_policy: true,
  });
  check(!b.isError && b.data?.booking_id?.startsWith("CNP-"), `booking created ${b.data?.booking_id ?? b.text}`);
  const id = b.data?.booking_id;

  const again = await call("check_availability", { service: "candle_night", date_from: sat });
  check(again.data?.available_days?.length === 0, "same Saturday no longer available");

  const dup = await call("request_booking", {
    service: "ambient", date: sat, start_time: "12:00", travel_zone: "barcelona_city", city: "Barcelona", country: "Spain",
    client_name: "Other", client_email: "other@example.com", accept_cancellation_policy: true,
  });
  check(dup.isError, "second booking same day rejected");

  const wrongEmail = await call("get_booking_status", { booking_id: id, client_email: "nobody@example.com" });
  check(wrongEmail.isError, "status with wrong email rejected");

  const st = await call("get_booking_status", { booking_id: id, client_email: "test@example.com" });
  check(st.data?.status === "pending_payment" && st.data?.deposit?.payment_url, "status pending with payment link");

  if (b.data?.deposit?.payment_url?.includes("/fake-pay/")) {
    await fetch(b.data.deposit.payment_url, { redirect: "follow" });
    const st2 = await call("get_booking_status", { booking_id: id, client_email: "test@example.com" });
    check(st2.data?.status === "confirmed", `after fake payment: ${st2.data?.status}`);
    const c = await call("cancel_booking_request", { booking_id: id, client_email: "test@example.com" });
    check(c.isError, "confirmed booking cannot be cancelled automatically");
  }

  // Residency + cancellation.
  const r = await call("request_booking", {
    service: "residency", date: mon, start_time: "19:00", sessions: 4, travel_zone: "barcelona_city", city: "Barcelona", country: "Spain",
    venue_name: "Lobby Bar", client_name: "Hotel Manager", client_email: "manager@example.com", accept_cancellation_policy: true,
  });
  check(!r.isError && r.data?.sessions?.length === 4, `residency 4 sessions: ${JSON.stringify(r.data?.sessions ?? r.text)}`);
  const c2 = await call("cancel_booking_request", { booking_id: r.data?.booking_id, client_email: "manager@example.com", reason: "test" });
  check(!c2.isError && c2.data?.status === "cancelled", "unpaid residency cancelled");
}

await client.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
