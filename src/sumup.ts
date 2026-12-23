// SumUp Hosted Checkout: one checkout per booking request for the deposit.
// The API key lives only in Worker secrets. Card data never touches this server.
import type { Env } from "./env";

const API = "https://api.sumup.com/v0.1";

export interface Checkout {
  id: string;
  url: string;
}

export type CheckoutStatus = "PENDING" | "PAID" | "FAILED" | "EXPIRED" | "UNKNOWN";

export function paymentsConfigured(env: Env): boolean {
  return Boolean(env.SUMUP_API_KEY && env.SUMUP_MERCHANT_CODE) || env.FAKE_PAYMENTS === "true";
}

export async function createCheckout(
  env: Env,
  opts: { reference: string; amount: number; description: string; validUntil: number; returnUrl?: string },
): Promise<Checkout> {
  if (env.FAKE_PAYMENTS === "true") {
    return { id: `fake_${opts.reference}`, url: `${env.PUBLIC_BASE_URL}/fake-pay/${opts.reference}` };
  }
  const res = await fetch(`${API}/checkouts`, {
    method: "POST",
    headers: { authorization: `Bearer ${env.SUMUP_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      checkout_reference: opts.reference,
      amount: opts.amount,
      currency: "EUR",
      merchant_code: env.SUMUP_MERCHANT_CODE,
      description: opts.description,
      valid_until: new Date(opts.validUntil).toISOString(),
      return_url: `${env.PUBLIC_BASE_URL}/sumup/webhook`,
      redirect_url: opts.returnUrl ?? `${env.PUBLIC_BASE_URL}/paid/${opts.reference}`,
      hosted_checkout: { enabled: true },
    }),
  });
  if (!res.ok) throw new Error(`SumUp create checkout error ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as { id: string; hosted_checkout_url?: string };
  if (!j.hosted_checkout_url) throw new Error("SumUp did not return a hosted checkout URL");
  return { id: j.id, url: j.hosted_checkout_url };
}

export async function checkoutStatus(env: Env, id: string): Promise<CheckoutStatus> {
  if (env.FAKE_PAYMENTS === "true") {
    const row = await env.DB.prepare("SELECT fake_paid FROM bookings WHERE sumup_checkout_id = ?").bind(id).first<{ fake_paid: number }>();
    return row?.fake_paid ? "PAID" : "PENDING";
  }
  const res = await fetch(`${API}/checkouts/${encodeURIComponent(id)}`, {
    headers: { authorization: `Bearer ${env.SUMUP_API_KEY}` },
  });
  if (res.status === 404) return "UNKNOWN";
  if (!res.ok) throw new Error(`SumUp get checkout error ${res.status}: ${await res.text()}`);
  const j = (await res.json()) as { status?: string };
  const s = (j.status || "").toUpperCase();
  return s === "PAID" || s === "PENDING" || s === "FAILED" || s === "EXPIRED" ? s : "UNKNOWN";
}

/** Deactivates an unpaid checkout so the link stops working. */
export async function deactivateCheckout(env: Env, id: string): Promise<void> {
  if (env.FAKE_PAYMENTS === "true") return;
  const res = await fetch(`${API}/checkouts/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${env.SUMUP_API_KEY}` },
  });
  if (!res.ok && res.status !== 404 && res.status !== 409) {
    throw new Error(`SumUp deactivate checkout error ${res.status}: ${await res.text()}`);
  }
}
