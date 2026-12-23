// Client emails. Renders every email in every language and checks it; with a folder, also writes the HTML to look at.
//   node test/mail.mjs [out-dir]
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
const r = await build({ stdin: { contents: 'export { renderMail } from "./src/mail"; export { quote } from "./src/logic"; export { MAIL_TEXTS } from "./src/mail-i18n";', resolveDir: process.cwd(), loader: "ts" }, bundle: true, write: false, format: "esm", platform: "node", external: ["cloudflare:*"],
  plugins: [{ name: "cf", setup(b) { b.onResolve({ filter: /^cloudflare:/ }, (a) => ({ path: a.path, namespace: "cf" })); b.onLoad({ filter: /.*/, namespace: "cf" }, () => ({ contents: "export class EmailMessage{}; export class WorkflowEntrypoint{}" })); } }] });
const { renderMail, quote, MAIL_TEXTS } = await import("data:text/javascript;base64," + Buffer.from(r.outputFiles[0].text).toString("base64"));
let failures = 0;
const check = (c, m) => { if (!c) { failures++; console.log("✘ " + m); } };
const out = process.argv[2];
if (out) mkdirSync(out, { recursive: true });
const base = { id: "CNP-EJEMPLO234", client_name: "Marta", city: "Sitges", deposit: 100, expires_at: Date.UTC(2027, 3, 3, 16, 30), sessions: [{ date: "2027-05-08", start: "21:00" }] };
const cases = {
  candle: { ...base, quote: quote("candle_night", "barcelona_province") },
  residency: { ...base, quote: quote("residency", "spain", undefined, 3), sessions: ["2027-05-05", "2027-05-19", "2027-06-02"].map((date) => ({ date, start: "20:00" })) },
  europe: { ...base, quote: quote("hourly", "europe", 2.5) },
};
let n = 0;
for (const lang of Object.keys(MAIL_TEXTS)) for (const kind of ["booked", "reminder", "confirmed", "expired"]) for (const [c, b] of Object.entries(cases)) {
  const m = renderMail(kind, { ...b, lang }, "https://candlenightpiano.com");
  const all = m.subject + m.html + m.text;
  check(!/\bundefined\b|\bnull\b|\bNaN\b|\{\w+\}/.test(all), `${lang} ${kind} ${c}: placeholder left`);
  check(m.subject.length < 80 && !/[\r\n]/.test(m.subject), `${lang} ${kind}: subject ${m.subject.length}`);
  check(kind === "expired" ? !/[?&]ref=/.test(all) : all.includes(`ref=${b.id}`), `${lang} ${kind}: link`);
  if (out && c === "candle") writeFileSync(`${out}/${lang}-${kind}.html`, m.html);
  if (c === "candle") n++;
}
const spam = renderMail("booked", { ...cases.candle, lang: "xx", client_name: "Win now http://evil.example", city: "<b>evil.example</b>" }, "https://candlenightpiano.com");
check(!/evil/.test(spam.html + spam.text + spam.subject) && /Hello,/.test(spam.text), "free text from the form never reaches the email");
console.log(failures ? `${failures} check(s) failed` : `${n} emails OK`);
process.exit(failures ? 1 : 0);
