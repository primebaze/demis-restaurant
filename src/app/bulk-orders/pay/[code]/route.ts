import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { checkoutLines, orderViewUrl } from "@/lib/bulk-orders-server";
import { createBulkCheckout, expireCheckout, siteUrl } from "@/lib/bulk-stripe";
export const dynamic = "force-dynamic";

function sameToken(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * GET /bulk-orders/pay/XM-1234?t=…: the card payment link staff send for a phone order.
 * Opens a fresh Stripe Checkout each time, so the link keeps working until it's paid. The
 * previous page is closed first, so two open tabs can't both take a payment.
 * Only phone orders have a pay link; website orders are paid in their own checkout.
 */
export async function GET(req: Request, props: { params: Promise<{ code: string }> }) {
  const params = await props.params;
  const token = new URL(req.url).searchParams.get("t") || "";
  const order = await prisma.bulkOrder.findUnique({ where: { code: decodeURIComponent(params.code) } });
  if (!order || !token || !sameToken(token, order.viewToken) || order.source !== "phone") {
    return NextResponse.redirect(siteUrl("/bulk-orders?link=invalid"), 303);
  }
  if (order.paymentStatus === "paid" || order.status === "cancelled") {
    return NextResponse.redirect(siteUrl(orderViewUrl(order)), 303);
  }
  try {
    if (order.stripeSessionId) await expireCheckout(order.stripeSessionId);
    const session = await createBulkCheckout({
      orderId: order.id,
      code: order.code,
      email: order.email,
      lines: checkoutLines(order),
      successPath: orderViewUrl(order),
      cancelPath: orderViewUrl(order),
      expiresMinutes: 60,
    });
    await prisma.bulkOrder.update({ where: { id: order.id }, data: { stripeSessionId: session.id } });
    return NextResponse.redirect(session.url, 303);
  } catch (e) {
    console.error("[Bulk orders] pay link failed", order.code, e);
    return NextResponse.redirect(siteUrl(`${orderViewUrl(order)}&payerror=1`), 303);
  }
}
