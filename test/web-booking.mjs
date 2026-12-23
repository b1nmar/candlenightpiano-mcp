// Web booking form API (15-minute hold → booking → payment) against a local server with FAKE_PAYMENTS.
//   node test/web-booking.mjs http://localhost:8790 http://localhost:8787
const [base = "http://localhost:8790", site = "http://localhost:8787"] = process.argv.slice(2);
if (!/localhost|127\.0\.0\.1/.test(base)) throw new Error("This test creates bookings: local server only.");
let failures = 0;
const check = (c, m) => { console.log(`${c ? "✔" : "✘"} ${m}`); if (!c) failures++; };
const post = async (path, body, origin = site) => {
  const r = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const free = async (date) => (await (await fetch(`${base}/api/availability?service=ambient&from=${date}&to=${date}&_=${Math.random()}`)).json()).available_days.length > 0;

const d = new Date(Date.now() + (60 + Math.floor(Math.random() * 200)) * 86400000);
while (d.getUTCDay() !== 6) d.setUTCDate(d.getUTCDate() + 1);
const sat = d.toISOString().slice(0, 10);
const next = (n) => new Date(d.getTime() + n * 7 * 86400000).toISOString().slice(0, 10);
const slot = { service: "ambient", date: sat, time: "20:00" };
const person = { zone: "barcelona_city", city: "Barcelona", name: "Test Client", email: `t${Date.now()}@example.com`, accept: "yes", lang: "fr" };

check((await post("/api/hold", slot, "https://evil.example")).status === 403, "hold from another website rejected");
const h1 = await post("/api/hold", slot);
check(h1.token && h1.seconds === 900, `hold ${sat} for 15 minutes`);
check(!(await free(sat)), "held day not offered to others");
check((await post("/api/hold", slot)).error === "taken", "second visitor cannot hold the same day");
check((await post("/api/book", { ...slot, ...person })).error === "taken", "nor book it");
const h2 = await post("/api/hold", { ...slot, time: "21:00", hold: h1.token });
check(h2.token && h2.token !== h1.token, "same visitor moves the hold to another time");
const race = await Promise.all([1, 2, 3].map(() => post("/api/hold", { ...slot, date: next(1) })));
check(race.filter((r) => r.token).length === 1, "three at once: only one gets the day");
const res = await post("/api/hold", { service: "residency", date: next(-1), time: "19:00", sessions: 3, every_weeks: 1, hold: race.find((r) => r.token).token });
check(res.error === "taken_series", "residency: a later session on a held day is reported");
check((await post("/api/hold", { ...slot, date: "2020-01-01" })).error === "taken", "past date rejected");
check((await post("/api/book", { ...slot, time: "21:00", ...person, email: "no", hold: h2.token })).error === "email", "bad email reported");
check((await post("/api/book", { ...slot, time: "21:00", ...person, accept: "", hold: h2.token })).status === 400, "policy must be accepted");
const b = await post("/api/book", { ...slot, time: "21:00", ...person, hold: h2.token });
check(/^CNP-/.test(b.booking_id), `booked with the hold: ${b.booking_id ?? JSON.stringify(b)}`);
const view = await (await fetch(`${base}/api/booking/${b.booking_id}`)).json();
check(view.status === "pending_payment" && view.payment_url && view.sessions[0].start === "21:00", "booking page data");
check(!JSON.stringify(view).includes("example.com") && !JSON.stringify(view).includes("Test Client"), "no contact details in it");
await fetch(view.payment_url, { redirect: "manual" });
const paid = await (await fetch(`${base}/api/booking/${b.booking_id}`)).json();
check(paid.status === "confirmed" && !paid.payment_url, "confirmed after paying");
check((await fetch(`${base}/api/booking/CNP-AAAAAAAAAA`)).status === 404, "unknown booking → 404");
const old = await (await fetch(`${base}/book?service=hourly&hours=2&city=%3C/script%3E`)).text();
check(old.includes("location.replace(") && !old.includes("city=</script>"), "/book sends people to the new page");
check(!(await (await fetch(`${base}/book?plain=1`)).text()).includes("location.replace("), "/book?plain=1 stays plain");
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
