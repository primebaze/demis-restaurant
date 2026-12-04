import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  getBulkSettings, parseBasket, validateOrder, uniqueOrderCode, newViewToken, checkoutLines, orderViewUrl, OrderError,
} from "@/lib/bulk-orders-server";
import { bulkStripe, createBulkCheckout } from "@/lib/bulk-stripe";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Checkouts started from one device per hour (stops scripted floods).
const CHECKOUT_LIMIT = { maxRequests: 12, windowMs: 60 * 60 * 1000 };

/**
 * POST: check the order again on the server (prices, day and time, notice, postcode), save it
 * as waiting for payment, and return a Stripe Checkout link. The order only becomes real when
 * Stripe confirms the payment (webhook, or the confirmation page).
 */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (String(body.website || "").trim()) return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 400 });

  const ip = getClientIp(req);
  const limit = rateLimit(`bulk-checkout:${ip}`, CHECKOUT_LIMIT);
  if (!limit.success) {
    return NextResponse.json({ error: "Too many attempts from this device. Please try again later, or call us." }, { status: 429, headers: { "Retry-After": String(Math.ceil(limit.resetMs / 1000)) } });
  }

  const s = await getBulkSettings();
  if (!s.open) return NextResponse.json({ error: "Christmas bulk orders are closed. Please call us on 020 3904 6977." }, { status: 403 });
  if (!bulkStripe()) return NextResponse.json({ error: "Online payment isn't available right now. Please call us to order." }, { status: 503 });

  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    const token = String(body.turnstileToken || "");
    if (!token) return NextResponse.json({ error: "Please complete the verification and try again." }, { status: 400 });
    try {
      const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ secret: turnstileSecret, response: token, remoteip: ip }),
      });
      const outcome = (await verify.json()) as { success?: boolean };
      if (!outcome.success) return NextResponse.json({ error: "Verification failed. Please try again." }, { status: 400 });
    } catch {
      return NextResponse.json({ error: "Could not verify. Please try again." }, { status: 400 });
    }
  }

  let v;
  try {
    v = await validateOrder(
      {
        basket: parseBasket(body.basket),
        fulfilment: body.fulfilment,
        branch: body.branch,
        postcode: body.postcode,
        address: body.address,
        deliveryNotes: body.deliveryNotes,
        date: String(body.date || ""),
        windowStart: String(body.windowStart || ""),
        name: body.name,
        email: body.email,
        phone: body.phone,
        notes: body.notes,
      },
      s
    );
  } catch (e) {
    if (e instanceof OrderError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[Bulk orders] checkout validation failed", e);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }

  const code = await uniqueOrderCode();
  const viewToken = newViewToken();
  const order = await prisma.bulkOrder.create({
    data: {
      code, viewToken, source: "web", status: "pending_payment", paymentStatus: "unpaid",
      fulfilment: v.fulfilment, branch: v.branch, date: v.date, windowStart: v.windowStart, windowEnd: v.windowEnd,
      name: v.name, email: v.email, phone: v.phone, postcode: v.postcode, address: v.address, deliveryNotes: v.deliveryNotes,
      notes: v.notes, distanceMiles: v.distanceMiles, items: v.lines, subtotalPence: v.subtotalPence, deliveryPence: v.deliveryPence,
      totalPence: v.totalPence, ip, history: [{ at: new Date().toISOString(), by: "website", text: "Checkout started on the website" }],
    },
  });

  try {
    const session = await createBulkCheckout({
      orderId: order.id,
      code,
      email: v.email,
      lines: checkoutLines(order),
      successPath: orderViewUrl(order),
      cancelPath: "/bulk-orders/checkout?cancelled=1",
    });
    await prisma.bulkOrder.update({ where: { id: order.id }, data: { stripeSessionId: session.id } });
    return NextResponse.json({ url: session.url, code });
  } catch (e) {
    console.error("[Bulk orders] Stripe checkout failed", code, e);
    await prisma.bulkOrder.update({ where: { id: order.id }, data: { status: "expired" } }).catch(() => {});
    return NextResponse.json({ error: "We couldn't open the payment page. Please try again in a moment." }, { status: 502 });
  }
}
