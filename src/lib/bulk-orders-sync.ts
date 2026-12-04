import { prisma } from "@/lib/prisma";
import { getCheckout } from "@/lib/bulk-stripe";
import { markOrderPaid } from "@/lib/bulk-orders-server";
import { sendPaidEmails } from "@/lib/bulk-orders-email";

/**
 * Asks Stripe about an unpaid order's latest Checkout Session and records the payment if it
 * went through. Used by the confirmation page, so the guest sees "confirmed" even if Stripe's
 * webhook is slow. Safe alongside the webhook: only the first to record it sends emails.
 */
export async function syncPaymentFromStripe(orderId: string): Promise<void> {
  const o = await prisma.bulkOrder.findUnique({ where: { id: orderId }, select: { id: true, paymentStatus: true, stripeSessionId: true, source: true } });
  if (!o || o.paymentStatus === "paid" || !o.stripeSessionId) return;
  const session = await getCheckout(o.stripeSessionId);
  if (!session || session.payment_status !== "paid" || session.metadata?.orderId !== o.id) return;
  const changed = await markOrderPaid(o.id, {
    sessionId: session.id,
    paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || "",
    amountPence: session.amount_total ?? 0,
    method: o.source === "phone" ? "card_link" : "card_online",
    by: "website",
  });
  if (changed) await sendPaidEmails(o.id);
}
