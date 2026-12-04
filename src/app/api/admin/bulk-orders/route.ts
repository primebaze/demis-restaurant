import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import {
  getBulkSettings, parseBasket, validateOrder, uniqueOrderCode, newViewToken, orderPayUrl, OrderError, availability,
} from "@/lib/bulk-orders-server";
import { sendPaymentLink, sendCustomerConfirmation, sendAdminAlert } from "@/lib/bulk-orders-email";
import { allDays, kitchenTotals, shortDay, CHECKOUT_HOLD_MIN, type OrderLine } from "@/lib/bulk-orders";
import { siteUrl } from "@/lib/bulk-stripe";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const LIVE = ["new", "cooking", "ready", "done"];

function londonToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}

/** GET ?date=: the day's orders, the kitchen list, and the days that have orders. */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const s = await getBulkSettings();
  const holdSince = new Date(Date.now() - CHECKOUT_HOLD_MIN * 60_000);
  const visible = { OR: [{ status: { in: [...LIVE, "cancelled"] } }, { status: "pending_payment", createdAt: { gte: holdSince } }] };

  const perDay = await prisma.bulkOrder.groupBy({ by: ["date"], where: { status: { in: LIVE } }, _count: { _all: true } });
  const counts = new Map(perDay.map((d) => [d.date, d._count._all]));
  const dates = Array.from(new Set([...allDays(s), ...Array.from(counts.keys())])).sort();

  const requested = new URL(req.url).searchParams.get("date") || "";
  const today = londonToday();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : dates.find((d) => d >= today && counts.get(d)) || dates.find((d) => d >= today) || dates[0] || today;

  const orders = await prisma.bulkOrder.findMany({ where: { date, ...visible }, orderBy: [{ windowStart: "asc" }, { createdAt: "asc" }] });
  const live = orders.filter((o) => LIVE.includes(o.status));
  const lines = (o: { items: unknown }) => o.items as OrderLine[];

  return NextResponse.json({
    open: s.open,
    date,
    days: dates.map((d) => ({ date: d, label: shortDay(d), count: counts.get(d) || 0, closed: s.closedDays.includes(d) })),
    stats: {
      orders: live.length,
      packages: live.reduce((n, o) => n + lines(o).reduce((m, l) => m + l.qty, 0), 0),
      valuePence: live.reduce((n, o) => n + o.totalPence, 0),
      paidPence: live.filter((o) => o.paymentStatus === "paid").reduce((n, o) => n + o.totalPence, 0),
      onTheDayPence: live.filter((o) => o.paymentStatus === "on_the_day").reduce((n, o) => n + o.totalPence, 0),
      awaitingPence: live.filter((o) => o.paymentStatus === "unpaid").reduce((n, o) => n + o.totalPence, 0),
    },
    kitchen: kitchenTotals(live.map((o) => ({ items: lines(o) }))),
    orders: orders.map((o) => ({
      id: o.id, code: o.code, source: o.source, status: o.status, paymentStatus: o.paymentStatus, fulfilment: o.fulfilment, branch: o.branch,
      windowStart: o.windowStart, windowEnd: o.windowEnd, name: o.name, phone: o.phone, postcode: o.postcode, totalPence: o.totalPence,
      packages: lines(o).map((l) => `${l.name}${l.qty > 1 ? ` × ${l.qty}` : ""}`).join(", "), notes: o.notes,
    })),
  });
}

/** POST: a phone (or walk-in) order taken by staff. */
export async function POST(req: Request) {
  const { admin, unauthorized } = await requireAdmin();
  if (unauthorized || !admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const s = await getBulkSettings();
  const payment = body.payment === "paid" || body.payment === "on_the_day" ? body.payment : "link";
  const paidMethod = ["card_machine", "cash", "bank_transfer"].includes(body.paidMethod) ? body.paidMethod : "card_machine";

  let v;
  try {
    v = await validateOrder(
      {
        basket: parseBasket(body.basket), fulfilment: body.fulfilment, branch: body.branch, postcode: body.postcode, address: body.address,
        deliveryNotes: body.deliveryNotes, date: String(body.date || ""), windowStart: String(body.windowStart || ""),
        name: body.name, email: body.email, phone: body.phone, notes: body.notes,
      },
      s,
      { staff: true, requireEmail: false }
    );
  } catch (e) {
    if (e instanceof OrderError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error("[Bulk orders] phone order failed", e);
    return NextResponse.json({ error: "Something went wrong saving the order." }, { status: 500 });
  }
  if (payment === "link" && !v.email && body.sendEmail) return NextResponse.json({ error: "Add an email to send the payment link, or untick it and copy the link instead." }, { status: 400 });

  // Warn (don't block) when the time window is already full.
  const day = (await availability(s, new Date(), { ignoreNotice: true, allDays: [v.date] }))[0];
  const full = day?.windows.find((w) => w.start === v.windowStart)?.full;

  const by = admin.name || admin.email;
  const now = new Date().toISOString();
  const history = [{ at: now, by, text: "Created (phone order)" }];
  if (v.noticeShort) history.push({ at: now, by, text: `Taken with less than ${s.noticeHours} hours' notice` });
  if (full) history.push({ at: now, by, text: "Added to a time that was already full" });
  if (payment === "paid") history.push({ at: now, by, text: `Marked paid (${paidMethod.replace("_", " ")})` });
  if (payment === "on_the_day") history.push({ at: now, by, text: "To pay on the day" });

  const order = await prisma.bulkOrder.create({
    data: {
      code: await uniqueOrderCode(), viewToken: newViewToken(), source: "phone", status: "new",
      paymentStatus: payment === "paid" ? "paid" : payment === "on_the_day" ? "on_the_day" : "unpaid",
      paymentMethod: payment === "paid" ? paidMethod : "", paidAt: payment === "paid" ? new Date() : null,
      fulfilment: v.fulfilment, branch: v.branch, date: v.date, windowStart: v.windowStart, windowEnd: v.windowEnd,
      name: v.name, email: v.email, phone: v.phone, postcode: v.postcode, address: v.address, deliveryNotes: v.deliveryNotes, notes: v.notes,
      distanceMiles: v.distanceMiles, items: v.lines, subtotalPence: v.subtotalPence, deliveryPence: v.deliveryPence, totalPence: v.totalPence,
      noticeOverride: v.noticeShort, createdBy: by, history,
    },
  });

  if (body.sendEmail && order.email) {
    if (payment === "link") await sendPaymentLink(order, by);
    else await sendCustomerConfirmation(order);
  }
  await sendAdminAlert(order);
  return NextResponse.json({ id: order.id, code: order.code, payUrl: siteUrl(orderPayUrl(order)) });
}
