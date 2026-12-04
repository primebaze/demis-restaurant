import Stripe from "stripe";

/*
 * Stripe for Christmas bulk orders: one Checkout Session per payment attempt.
 * Web orders open it straight from checkout; phone orders get a link (/bulk-orders/pay/...)
 * that opens a fresh session each time, so it never goes stale.
 *
 * STRIPE_API_BASE (optional, e.g. http://127.0.0.1:12111) points the client at a local
 * fake Stripe for testing. Leave it unset in production.
 */

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

let client: Stripe | null | undefined;

export function bulkStripe(): Stripe | null {
  if (client !== undefined) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return (client = null);
  const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
  client = new Stripe(key, {
    apiVersion: "2026-03-25.dahlia",
    ...(base ? { host: base.hostname, port: base.port || (base.protocol === "https:" ? 443 : 80), protocol: base.protocol === "https:" ? "https" : "http" } : {}),
  });
  return client;
}

export type CheckoutLine = { name: string; description?: string; pricePence: number; qty: number };

export function siteUrl(path: string): string {
  return `${SITE_URL}${path}`;
}

/** Creates a Checkout Session for an order. Sessions last 30 minutes (Stripe allows 30 min to 24 h). */
export async function createBulkCheckout(o: {
  orderId: string;
  code: string;
  email: string;
  lines: CheckoutLine[];
  successPath: string;
  cancelPath: string;
  expiresMinutes?: number;
}): Promise<{ id: string; url: string }> {
  const stripe = bulkStripe();
  if (!stripe) throw new Error("Stripe is not configured");
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer_email: o.email || undefined,
    line_items: o.lines
      .filter((l) => l.qty > 0 && l.pricePence > 0)
      .map((l) => ({
        quantity: l.qty,
        price_data: { currency: "gbp", unit_amount: l.pricePence, product_data: { name: l.name, ...(l.description ? { description: l.description.slice(0, 480) } : {}) } },
      })),
    metadata: { type: "bulk_order", orderId: o.orderId, code: o.code },
    payment_intent_data: { metadata: { type: "bulk_order", orderId: o.orderId, code: o.code }, description: `Demi's Christmas order ${o.code}` },
    success_url: siteUrl(o.successPath),
    cancel_url: siteUrl(o.cancelPath),
    expires_at: Math.floor(Date.now() / 1000) + (o.expiresMinutes ?? 30) * 60,
  });
  if (!session.url) throw new Error("Stripe returned no checkout link");
  return { id: session.id, url: session.url };
}

export async function getCheckout(sessionId: string): Promise<Stripe.Checkout.Session | null> {
  const stripe = bulkStripe();
  if (!stripe || !sessionId) return null;
  try {
    return await stripe.checkout.sessions.retrieve(sessionId);
  } catch (e) {
    console.error("[Bulk orders] Could not read checkout session", sessionId, e);
    return null;
  }
}

/**
 * Closes a Checkout Session that's still open, so it can't be paid any more (an older pay link
 * page, or an order that was cancelled). Already paid or expired sessions are left alone.
 */
export async function expireCheckout(sessionId: string): Promise<void> {
  const stripe = bulkStripe();
  if (!stripe || !sessionId) return;
  try {
    const s = await stripe.checkout.sessions.retrieve(sessionId);
    if (s.status === "open") await stripe.checkout.sessions.expire(sessionId);
  } catch (e) {
    console.error("[Bulk orders] Could not close checkout session", sessionId, e);
  }
}

/** Full refund of a card payment. The idempotency key means a repeat call never refunds twice. */
export async function refundPayment(paymentIntentId: string): Promise<boolean> {
  const stripe = bulkStripe();
  if (!stripe || !paymentIntentId) return false;
  try {
    await stripe.refunds.create({ payment_intent: paymentIntentId }, { idempotencyKey: `bulk-refund-${paymentIntentId}` });
    return true;
  } catch (e) {
    console.error("[Bulk orders] Refund failed", paymentIntentId, e);
    return false;
  }
}
