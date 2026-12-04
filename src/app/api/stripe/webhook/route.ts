import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import Stripe from "stripe";
import { sendBookingConfirmation, sendAdminNewBooking } from "@/lib/email";
import { markOrderPaid } from "@/lib/bulk-orders-server";
import { sendPaidEmails } from "@/lib/bulk-orders-email";

export const dynamic = "force-dynamic";

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2026-03-25.dahlia" })
  : null;

const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;
if (!WEBHOOK_SECRET) {
  console.warn("⚠️  STRIPE_WEBHOOK_SECRET is not set — webhook verification will fail");
}

/** Convert 24h "13:30" → "1:30 PM" */
function formatTime24(t: string) {
  const [hh, mm] = t.split(":").map(Number);
  const ampm = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${ampm}`;
}

/**
 * POST /api/stripe/webhook — Stripe webhook handler.
 * Listens for checkout.session.completed to confirm bookings.
 */
export async function POST(req: Request) {
  if (!stripe) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 500 });
  }

  if (!WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Webhook not configured" }, { status: 500 });
  }

  const body = await req.text();
  const sig = req.headers.get("stripe-signature");

  if (!sig) {
    return NextResponse.json({ error: "Missing stripe-signature" }, { status: 400 });
  }

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(body, sig, WEBHOOK_SECRET);
  } catch (err) {
    console.error("[Stripe Webhook] Signature verification failed:", err);
    return NextResponse.json({ error: "Webhook signature verification failed" }, { status: 400 });
  }

  // ─── Christmas bulk orders (their own metadata type; never touch table bookings) ───
  if (
    (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded" || event.type === "checkout.session.expired") &&
    (event.data.object as Stripe.Checkout.Session).metadata?.type === "bulk_order"
  ) {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.orderId || "";
    try {
      if (event.type === "checkout.session.expired") {
        await prisma.bulkOrder.updateMany({
          where: { id: orderId, status: "pending_payment", stripeSessionId: session.id },
          data: { status: "expired" },
        });
      } else if (session.payment_status === "paid") {
        const order = await prisma.bulkOrder.findUnique({ where: { id: orderId }, select: { source: true } });
        const changed = await markOrderPaid(orderId, {
          sessionId: session.id,
          paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id || "",
          amountPence: session.amount_total ?? 0,
          method: order?.source === "phone" ? "card_link" : "card_online",
        });
        if (changed) await sendPaidEmails(orderId);
      }
    } catch (error) {
      console.error("[Stripe Webhook] Bulk order update failed:", orderId, error);
      return NextResponse.json({ error: "Bulk order update failed" }, { status: 500 }); // Stripe retries
    }
    return NextResponse.json({ received: true });
  }

  // ─── Handle checkout.session.completed ───
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const bookingId = session.metadata?.bookingId;

    if (!bookingId) {
      console.error("[Stripe Webhook] No bookingId in session metadata");
      return NextResponse.json({ received: true });
    }

    console.log(`[Stripe Webhook] Payment completed for booking ${bookingId}`);

    try {
      // Verify payment amount matches expected total
      const pendingBooking = await prisma.booking.findUnique({
        where: { id: bookingId },
        include: { addOns: { include: { addOn: true } } },
      });

      if (pendingBooking) {
        const expectedPence =
          pendingBooking.depositAmountPence +
          pendingBooking.addOns.reduce((sum, ba) => sum + ba.addOn.pricePence * ba.quantity, 0);
        const paidPence = session.amount_total ?? 0;

        if (paidPence < expectedPence) {
          console.error(
            `[Stripe Webhook] Amount mismatch for ${bookingId}: paid ${paidPence}, expected ${expectedPence}`
          );
          return NextResponse.json({ received: true });
        }
      }

      const booking = await prisma.booking.update({
        where: { id: bookingId },
        data: {
          status: "confirmed",
          depositStatus: "captured",
          stripePaymentIntentId: (session.payment_intent as string) || session.id,
        },
        include: {
          location: true,
          timeSlot: true,
          guest: true,
          addOns: { include: { addOn: true } },
        },
      });

      // Audit log
      await prisma.bookingChange.create({
        data: {
          bookingId: booking.id,
          changedBy: "stripe_webhook",
          fieldChanged: "status",
          oldValue: "pending_payment",
          newValue: "confirmed",
        },
      });

      // ─── Send confirmation email ───
      const manageUrl = `/booking/manage?code=${booking.confirmationCode}&token=${booking.managementToken}`;

      await Promise.allSettled([
        sendBookingConfirmation({
          guestName: booking.guest.name,
          guestEmail: booking.guest.email,
          confirmationCode: booking.confirmationCode,
          location: booking.location.name,
          locationAddress: booking.location.address,
          date: booking.date,
          time: booking.time,
          slot: formatTime24(booking.timeSlot.startTime),
          partySize: booking.partySize,
          depositRequired: booking.depositAmountPence > 0,
          depositAmountPence: booking.depositAmountPence,
          addOns: booking.addOns.map((ba) => ({
            name: ba.addOn.name,
            pricePence: ba.addOn.pricePence,
          })),
          manageUrl,
        }),
        sendAdminNewBooking({
          confirmationCode: booking.confirmationCode,
          guestName: booking.guest.name,
          guestEmail: booking.guest.email,
          guestPhone: booking.guest.phone || undefined,
          location: booking.location.name,
          date: booking.date,
          slot: formatTime24(booking.timeSlot.startTime),
          partySize: booking.partySize,
          notes: booking.notes,
          depositRequired: booking.depositAmountPence > 0,
          depositAmountPence: booking.depositAmountPence,
          addOns: booking.addOns.map((ba) => ({
            name: ba.addOn.name,
            pricePence: ba.addOn.pricePence,
            quantity: ba.quantity,
          })),
          source: booking.source,
        }),
      ]);

      console.log(`[Stripe Webhook] Booking ${booking.confirmationCode} confirmed & emails sent`);
    } catch (error) {
      console.error("[Stripe Webhook] Failed to process booking:", error);
    }
  }

  // ─── Handle checkout.session.expired (user didn't pay in time) ───
  if (event.type === "checkout.session.expired") {
    const session = event.data.object as Stripe.Checkout.Session;
    const bookingId = session.metadata?.bookingId;

    if (bookingId) {
      console.log(`[Stripe Webhook] Checkout expired for booking ${bookingId}`);

      try {
        await prisma.booking.update({
          where: { id: bookingId },
          data: {
            status: "cancelled_guest",
            depositStatus: "none",
          },
        });

        await prisma.bookingChange.create({
          data: {
            bookingId,
            changedBy: "stripe_webhook",
            fieldChanged: "status",
            oldValue: "pending_payment",
            newValue: "cancelled_guest",
          },
        });

        console.log(`[Stripe Webhook] Booking ${bookingId} auto-cancelled (payment expired)`);
      } catch (error) {
        console.error("[Stripe Webhook] Failed to cancel expired booking:", error);
      }
    }
  }

  return NextResponse.json({ received: true });
}
