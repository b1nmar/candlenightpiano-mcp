// One durable Workflow per booking request: event driven, no polling.
//
//   request_booking ──create──▶ BookingFlow(id)
//                                 │ waitForEvent("booking-update", timeout = until hold expiry)
//   SumUp webhook ──sendEvent──▶  │   → sync with SumUp → confirmed? done waiting
//   cancel / status ──sendEvent─▶ │   → state changed? done waiting
//                                 │ 12 h left → reminder email
//                                 │ timeout → final check with SumUp, then expire and release the date
//                                 │ sleep until the privacy deadline → delete or anonymise the personal data
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import type { Env } from "./env";
import { bookingById, purgeBooking, syncBooking } from "./logic";
import { mailClient, type MailKind } from "./mail";

export interface BookingFlowParams {
  bookingId: string;
}

export const BOOKING_EVENT = "booking-update";
const DAY = 86400000;
const MAX_SLEEP = 300 * DAY; // stay well under the platform's maximum sleep

export class BookingFlow extends WorkflowEntrypoint<Env, BookingFlowParams> {
  async run(event: Readonly<WorkflowEvent<BookingFlowParams>>, step: WorkflowStep): Promise<string> {
    const id = event.payload.bookingId;
    const { expiresAt, remindAt } = await step.do("read deadlines", async () => {
      const row = await bookingById(this.env, id);
      if (!row) return { expiresAt: 0, remindAt: 0 };
      return { expiresAt: row.expires_at, remindAt: row.expires_at - (row.expires_at - row.created_at) / 4 }; // 12 h before the 48 h end
    });
    const mail = async (kind: MailKind) => {
      try {
        await step.do(`email ${kind}`, { retries: { limit: 5, delay: "1 minute", backoff: "exponential" } }, () => mailClient(this.env, id, kind));
      } catch (e) {
        console.error("client email failed", id, kind, e); // the booking goes on without it
      }
    };
    await mail("booked");

    // 1. Wait for events until the booking leaves pending_payment or the hold expires.
    let status = "pending_payment";
    let reminded = false;
    for (let i = 0; status === "pending_payment"; i++) {
      const deadline = expiresAt + 60000;
      const remaining = (!reminded && Date.now() < remindAt ? remindAt : deadline) - Date.now();
      let timedOut = false;
      if (remaining > 0) {
        try {
          await step.waitForEvent(`event ${i}`, { type: BOOKING_EVENT, timeout: remaining });
        } catch {
          timedOut = true;
        }
      } else {
        timedOut = true;
      }
      status = await step.do(`sync ${i}`, { retries: { limit: 5, delay: "1 minute", backoff: "exponential" } }, async () => {
        const row = await bookingById(this.env, id);
        return row ? (await syncBooking(this.env, row)).status : "missing";
      });
      if (status !== "pending_payment") break;
      if (!reminded && Date.now() >= remindAt && Date.now() < expiresAt) {
        reminded = true;
        await mail("reminder");
      } else if (timedOut && Date.now() >= deadline) {
        // syncBooking only expires after the deadline; give the clock a minute and try once more.
        await step.sleep(`grace ${i}`, "1 minute");
      }
    }

    if (status === "confirmed" || status === "expired") await mail(status);

    // 2. Privacy: unpaid requests are deleted after 30 days; confirmed ones anonymised 12 months after the performance.
    const target = await step.do("privacy deadline", async () => {
      const row = await bookingById(this.env, id);
      if (!row) return 0;
      return row.status === "confirmed" ? row.last_end + 365 * DAY : row.created_at + 30 * DAY;
    });
    for (let i = 0; target && Date.now() < target; i++) {
      await step.sleepUntil(`privacy wait ${i}`, Math.min(target, Date.now() + MAX_SLEEP));
    }
    if (target) await step.do("purge personal data", async () => purgeBooking(this.env, id));
    return status;
  }
}

/** Wakes the booking's workflow so it re-checks the booking now. Safe to call at any time. */
export async function pokeBooking(env: Env, bookingId: string): Promise<void> {
  if (!env.BOOKING_FLOW) return;
  try {
    const instance = await env.BOOKING_FLOW.get(bookingId);
    await instance.sendEvent({ type: BOOKING_EVENT, payload: { at: Date.now() } });
  } catch (e) {
    console.error("poke", bookingId, e);
  }
}

export async function startBookingFlow(env: Env, bookingId: string): Promise<void> {
  if (!env.BOOKING_FLOW) return;
  await env.BOOKING_FLOW.create({ id: bookingId, params: { bookingId } });
}
