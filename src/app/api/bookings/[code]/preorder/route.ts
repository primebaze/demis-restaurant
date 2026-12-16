import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { sendAdminPreOrder, sendPreOrderConfirmation } from "@/lib/email";
import {
  MAX_NOTE,
  canPreOrder,
  cleanPreOrder,
  preOrderClosesAt,
  readPreOrder,
} from "@/lib/preorder";
export const dynamic = "force-dynamic";

const LIMIT = { maxRequests: 30, windowMs: 60 * 1000 };

async function load(code: string, token: string) {
  const booking = await prisma.booking.findUnique({
    where: { confirmationCode: code },
    include: { location: true, guest: true },
  });
  if (!booking || !token || booking.managementToken !== token) return null;
  return booking;
}

function summary(b: NonNullable<Awaited<ReturnType<typeof load>>>) {
  return {
    confirmationCode: b.confirmationCode,
    guestName: b.guest.name,
    location: b.location.name,
    date: b.date,
    time: b.time,
    partySize: b.partySize,
    status: b.status,
    preOrder: readPreOrder(b.preOrder),
    preOrderNote: b.preOrderNote,
    preOrderAt: b.preOrderAt,
    canOrder: canPreOrder(b),
    closesAt: preOrderClosesAt(b.date, b.time).toISOString(),
  };
}

/** GET /api/bookings/[code]/preorder?token=… — the guest's booking and any food already ordered. */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const ip = getClientIp(req);
  if (!rateLimit(`preorder:${ip}`, LIMIT).success) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { code } = await params;
  const token = new URL(req.url).searchParams.get("token") || "";
  const booking = await load(code, token);
  if (!booking) return NextResponse.json({ error: "Booking not found. Please use the link from your email." }, { status: 404 });
  return NextResponse.json({ booking: summary(booking) });
}

/** POST /api/bookings/[code]/preorder { token, lines: [{ name, qty, note }], note } — save the food order. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const ip = getClientIp(req);
  if (!rateLimit(`preorder:${ip}`, LIMIT).success) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  const { code } = await params;

  let body: { token?: string; lines?: unknown; note?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const booking = await load(code, String(body.token || ""));
  if (!booking) return NextResponse.json({ error: "Booking not found. Please use the link from your email." }, { status: 404 });
  if (!canPreOrder(booking)) {
    return NextResponse.json(
      { error: "Food orders for this booking have closed. Please order when you arrive.", booking: summary(booking) },
      { status: 400 }
    );
  }

  const lines = cleanPreOrder(body.lines);
  const note = String(body.note || "").trim().slice(0, MAX_NOTE * 3);
  const had = readPreOrder(booking.preOrder).length > 0;
  if (!lines.length && !had) return NextResponse.json({ error: "Pick at least one dish." }, { status: 400 });

  const updated = await prisma.booking.update({
    where: { id: booking.id },
    data: { preOrder: lines, preOrderNote: lines.length ? note : "", preOrderAt: new Date() },
    include: { location: true, guest: true },
  });
  await prisma.bookingChange
    .create({
      data: {
        bookingId: booking.id,
        changedBy: "guest",
        fieldChanged: "preOrder",
        oldValue: `${readPreOrder(booking.preOrder).length} lines`,
        newValue: `${lines.length} lines`,
      },
    })
    .catch(() => {});

  const orderPath = `/booking/order?code=${encodeURIComponent(booking.confirmationCode)}&token=${encodeURIComponent(booking.managementToken)}`;
  const common = {
    confirmationCode: booking.confirmationCode,
    date: booking.date,
    time: booking.time,
    location: booking.location.name,
    partySize: booking.partySize,
    lines,
    note: lines.length ? note : "",
  };
  // Emails never block or fail the save.
  await Promise.allSettled([
    sendAdminPreOrder({ ...common, guestName: booking.guest.name, guestEmail: booking.guest.email, guestPhone: booking.guest.phone, changed: had }),
    lines.length && booking.guest.email
      ? sendPreOrderConfirmation({ ...common, guestName: booking.guest.name, guestEmail: booking.guest.email, orderPath })
      : Promise.resolve(true),
  ]);

  return NextResponse.json({ ok: true, booking: summary(updated) });
}
