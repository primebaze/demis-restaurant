import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { getCheckout, refundPayment } from "@/lib/bulk-stripe";
import { addHistory, historyOf, markOrderPaid } from "@/lib/bulk-orders-server";
import { sendPaidEmails } from "@/lib/bulk-orders-email";
import { money } from "@/lib/bulk-orders";

/**
 * Records a paid Stripe Checkout Session against its Christmas order. Used by the webhook and
 * by the confirmation page, and safe to run twice: only the first call marks it paid and sends
 * the emails.
 *
 * A payment that shouldn't have happened is refunded straight away and noted on the order:
 * a second payment for an order that's already paid (two pay link tabs), or a payment for an
 * order that was cancelled.
 */
export async function recordBulkPayment(session: Stripe.Checkout.Session, by?: string): Promise<void> {
  if (session.payment_status !== "paid") return;
  const orderId = session.metadata?.orderId || "";
  const order = await prisma.bulkOrder.findUnique({ where: { id: orderId } });
  if (!order) return;
  const pi = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || "";
  const amount = session.amount_total ?? 0;

  const alreadySettled = order.paymentStatus === "paid" || order.paymentStatus === "refunded" || order.status === "cancelled";
  if (alreadySettled) {
    // The payment this order already holds (a repeat of the same event) needs nothing.
    if (!pi || pi === order.stripePaymentIntentId) return;
    // Noted once, however many times Stripe sends the event.
    if (historyOf(order.history).some((h) => h.text.includes(pi))) return;
    const why = order.status === "cancelled" ? "for a cancelled order" : "for an order that was already paid";
    const ok = await refundPayment(pi);
    await addHistory(
      order.id,
      ok
        ? `An extra card payment of ${money(amount)} came in ${why} and was refunded automatically (Stripe ${pi})`
        : `An extra card payment of ${money(amount)} came in ${why}, but the automatic refund failed. Refund it in Stripe (${pi})`,
      by || "stripe"
    );
    console.error(`[Bulk orders] ${order.code}: extra payment ${pi} ${why}, refund ${ok ? "done" : "FAILED"}`);
    return;
  }

  const changed = await markOrderPaid(order.id, {
    sessionId: session.id,
    paymentIntentId: pi,
    amountPence: amount,
    method: order.source === "phone" ? "card_link" : "card_online",
    by,
  });
  if (changed) await sendPaidEmails(order.id);
}

/**
 * Asks Stripe about an unpaid order's latest Checkout Session and records the payment if it
 * went through. Used by the confirmation page, so the guest sees "confirmed" even if Stripe's
 * webhook is slow.
 */
export async function syncPaymentFromStripe(orderId: string): Promise<void> {
  const o = await prisma.bulkOrder.findUnique({ where: { id: orderId }, select: { id: true, paymentStatus: true, stripeSessionId: true } });
  if (!o || o.paymentStatus === "paid" || !o.stripeSessionId) return;
  const session = await getCheckout(o.stripeSessionId);
  if (!session || session.metadata?.orderId !== o.id) return;
  await recordBulkPayment(session, "website");
}
