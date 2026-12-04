import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { addHistory, getBulkSettings, historyOf, markOrderPaid, orderPayUrl, methodLabel } from "@/lib/bulk-orders-server";
import { sendPaymentLink, sendCustomerConfirmation } from "@/lib/bulk-orders-email";
import { expireCheckout, refundPayment, siteUrl } from "@/lib/bulk-stripe";
import { statusSteps, isEmail, type OrderLine } from "@/lib/bulk-orders";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function load(id: string) {
  const o = await prisma.bulkOrder.findUnique({ where: { id } });
  if (!o) return null;
  return {
    ...o,
    items: o.items as unknown as OrderLine[],
    history: historyOf(o.history),
    payUrl: siteUrl(orderPayUrl(o)),
    steps: statusSteps(o.fulfilment),
  };
}

export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const o = await load(params.id);
  if (!o) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  const s = await getBulkSettings();
  return NextResponse.json({ order: { ...o, viewToken: undefined }, windows: s.windows });
}

/** PATCH { action }: status, markPaid, resendLink, resendConfirmation, cancel, edit. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { admin, unauthorized } = await requireAdmin();
  if (unauthorized || !admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const by = admin.name || admin.email;
  const o = await prisma.bulkOrder.findUnique({ where: { id: params.id } });
  if (!o) return NextResponse.json({ error: "Order not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  switch (body.action) {
    case "status": {
      const step = statusSteps(o.fulfilment).find((s) => s.value === body.status);
      if (!step) return NextResponse.json({ error: "Unknown status" }, { status: 400 });
      if (o.status === "cancelled") return NextResponse.json({ error: "This order is cancelled." }, { status: 409 });
      await prisma.bulkOrder.update({ where: { id: o.id }, data: { status: step.value } });
      await addHistory(o.id, `Status: ${step.label}`, by);
      break;
    }
    case "markPaid": {
      if (o.status === "cancelled") return NextResponse.json({ error: "This order is cancelled." }, { status: 409 });
      const method = ["card_machine", "cash", "bank_transfer"].includes(body.method) ? body.method : "card_machine";
      const changed = await markOrderPaid(o.id, { amountPence: o.totalPence, method, by });
      if (!changed) return NextResponse.json({ error: "This order is already paid." }, { status: 409 });
      break;
    }
    case "resendLink": {
      if (o.paymentStatus === "paid") return NextResponse.json({ error: "This order is already paid." }, { status: 409 });
      if (!o.email) return NextResponse.json({ error: "There's no email on this order. Copy the link instead." }, { status: 400 });
      const ok = await sendPaymentLink(o, by);
      if (!ok) return NextResponse.json({ error: "The email didn't send. Copy the link instead." }, { status: 502 });
      break;
    }
    case "resendConfirmation": {
      if (!o.email) return NextResponse.json({ error: "There's no email on this order." }, { status: 400 });
      const ok = await sendCustomerConfirmation(o);
      await addHistory(o.id, ok ? `Confirmation emailed to ${o.email}` : "Confirmation email failed", by);
      if (!ok) return NextResponse.json({ error: "The email didn't send." }, { status: 502 });
      break;
    }
    case "cancel": {
      if (o.status === "cancelled") return NextResponse.json({ error: "Already cancelled." }, { status: 409 });
      let refunded = false;
      // An unpaid order's card page (or pay link page) is closed so it can't be paid after cancelling.
      if (o.paymentStatus !== "paid" && o.stripeSessionId) await expireCheckout(o.stripeSessionId);
      if (o.paymentStatus === "paid" && o.stripePaymentIntentId) {
        refunded = await refundPayment(o.stripePaymentIntentId);
        if (!refunded) return NextResponse.json({ error: "The card refund didn't go through, so the order is still active. Try again, or refund it in Stripe." }, { status: 502 });
      }
      await prisma.bulkOrder.update({ where: { id: o.id }, data: { status: "cancelled", ...(refunded ? { paymentStatus: "refunded" } : {}) } });
      const paidOther = o.paymentStatus === "paid" && !o.stripePaymentIntentId;
      await addHistory(o.id, refunded ? "Cancelled and refunded to the card" : paidOther ? `Cancelled (paid by ${methodLabel(o.paymentMethod)}: refund it the same way)` : "Cancelled", by);
      break;
    }
    case "edit": {
      const s = await getBulkSettings();
      const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
      const data: Record<string, string> = {};
      for (const [k, max] of [["name", 80], ["phone", 30], ["email", 120], ["address", 200], ["deliveryNotes", 300], ["notes", 500]] as const) {
        if (body[k] !== undefined) data[k] = k === "email" ? str(body[k], max).toLowerCase() : str(body[k], max);
      }
      if (data.name === "") return NextResponse.json({ error: "The name can't be empty." }, { status: 400 });
      if (data.email && !isEmail(data.email)) return NextResponse.json({ error: "Check the email address." }, { status: 400 });
      if (body.date !== undefined || body.windowStart !== undefined) {
        const date = String(body.date ?? o.date);
        const w = s.windows.find((x) => x.start === String(body.windowStart ?? o.windowStart));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !w) return NextResponse.json({ error: "Choose a day and a time." }, { status: 400 });
        Object.assign(data, { date, windowStart: w.start, windowEnd: w.end });
      }
      const changed = Object.keys(data).filter((k) => (o as Record<string, unknown>)[k] !== data[k]);
      if (!changed.length) break;
      await prisma.bulkOrder.update({ where: { id: o.id }, data });
      await addHistory(o.id, `Edited: ${changed.join(", ").replace("windowStart", "time").replace(", windowEnd", "").replace("deliveryNotes", "delivery notes")}`, by);
      break;
    }
    default:
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  const fresh = await load(o.id);
  return NextResponse.json({ order: { ...fresh, viewToken: undefined } });
}
