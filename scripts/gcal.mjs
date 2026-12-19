// Google Calendar checks with the service account key (kept in secrets/, never committed).
//   node scripts/gcal.mjs selftest            → inserts, recolours and deletes a test event in Actuaciones
//   node scripts/gcal.mjs delete <eventId>    → deletes one event from Actuaciones (clean-up after a test booking)
// Env (optional): GCAL_KEY (path to the JSON key), GCAL_ID (Actuaciones calendar ID; default secrets/calendar-id.txt).
import { readFileSync, readdirSync } from "node:fs";
import { createSign } from "node:crypto";

const keyPath = process.env.GCAL_KEY ?? `secrets/${readdirSync("secrets").find((f) => f.startsWith("candlenightpiano-mcp-") && f.endsWith(".json"))}`;
const cal = encodeURIComponent(process.env.GCAL_ID ?? readFileSync("secrets/calendar-id.txt", "utf8").trim());
const sa = JSON.parse(readFileSync(keyPath, "utf8"));
const b64 = (x) => Buffer.from(x).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = `${b64(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64(
  JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/calendar", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 600 }),
)}`;
const sig = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
const tok = (await (await fetch("https://oauth2.googleapis.com/token", { method: "POST", body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${sig}` }) })).json()).access_token;
const H = { authorization: `Bearer ${tok}`, "content-type": "application/json" };
const base = `https://www.googleapis.com/calendar/v3/calendars/${cal}/events`;

const [cmd, arg] = process.argv.slice(2);
if (cmd === "delete" && arg) {
  console.log("delete:", (await fetch(`${base}/${arg}`, { method: "DELETE", headers: H })).status);
} else if (cmd === "selftest") {
  const ev = await (await fetch(base, { method: "POST", headers: H, body: JSON.stringify({ summary: "TEST MCP (se borra solo)", start: { dateTime: "2027-06-01T18:00:00+02:00" }, end: { dateTime: "2027-06-01T18:45:00+02:00" }, colorId: "5" }) })).json();
  console.log("insert:", ev.id ? "ok" : JSON.stringify(ev).slice(0, 200));
  console.log("patch:", (await fetch(`${base}/${ev.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ colorId: "10" }) })).status);
  console.log("delete:", (await fetch(`${base}/${ev.id}`, { method: "DELETE", headers: H })).status);
} else {
  console.error("usage: node scripts/gcal.mjs selftest | delete <eventId>");
  process.exit(2);
}
