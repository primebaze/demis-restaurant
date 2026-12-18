import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
export const dynamic = "force-dynamic";


/**
 * GET /api/admin/calendar?month=2026-04&location=cricklewood
 * Returns booking counts per date for a given month
 */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const month = searchParams.get("month"); // "2026-04"
  const locationSlug = searchParams.get("location");

  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json({ error: "Missing or invalid month (YYYY-MM)" }, { status: 400 });
  }

  const [year, mon] = month.split("-").map(Number);
  const startDate = `${year}-${String(mon).padStart(2, "0")}-01`;
  const endDay = new Date(year, mon, 0).getDate();
  const endDate = `${year}-${String(mon).padStart(2, "0")}-${String(endDay).padStart(2, "0")}`;

  // Every status, so a booking stays on its day after it is completed, a no-show or cancelled.
  const where: Record<string, unknown> = {
    date: { gte: startDate, lte: endDate },
  };

  if (locationSlug) {
    const location = await prisma.location.findUnique({ where: { slug: locationSlug } });
    if (location) where.locationId = location.id;
  }

  const bookings = await prisma.booking.findMany({
    where,
    select: {
      id: true,
      date: true,
      time: true,
      partySize: true,
      status: true,
      notes: true,
      confirmationCode: true,
      guest: { select: { name: true } },
      location: { select: { name: true, slug: true } },
      timeSlot: { select: { startTime: true, endTime: true } },
    },
    orderBy: [{ date: "asc" }, { time: "asc" }],
  });

  // Christmas Eve Set Menu tables and Christmas bulk orders sit on the same calendar.
  // Wrapped so a table that isn't in the database yet can't break the calendar.
  const branchWhere = locationSlug ? { branch: locationSlug } : {};
  const [xmas, bulk, enq] = await Promise.all([
    prisma.christmasEveBooking
      .findMany({ where: { date: { gte: startDate, lte: endDate }, status: { not: "cancelled" }, ...branchWhere }, orderBy: [{ date: "asc" }, { arrivalTime: "asc" }] })
      .catch(() => []),
    prisma.bulkOrder
      .findMany({ where: { date: { gte: startDate, lte: endDate }, status: { in: ["new", "cooking", "ready", "done"] }, ...branchWhere }, orderBy: [{ date: "asc" }, { windowStart: "asc" }] })
      .catch(() => []),
    // Open enquiries: shown on their day, but they hold no table and don't count as bookings.
    prisma.enquiry
      .findMany({ where: { date: { gte: startDate, lte: endDate }, status: "open", ...branchWhere }, orderBy: [{ date: "asc" }, { createdAt: "asc" }] })
      .catch(() => []),
  ]);
  const BRANCH: Record<string, string> = { cricklewood: "Cricklewood", streatham: "Streatham Hill" };

  // Group by date
  const byDate: Record<string, typeof bookings> = {};
  for (const b of bookings) {
    if (!byDate[b.date]) byDate[b.date] = [];
    byDate[b.date].push(b);
  }
  const allDates = Array.from(new Set([...Object.keys(byDate), ...xmas.map((x) => x.date), ...bulk.map((o) => o.date), ...enq.map((e) => e.date)])).sort();

  // Summary per date. Cancelled table bookings are listed but get no dot and don't count.
  // Dots: "active" (still to happen), "done" (completed, green), "missed" (no-show).
  const dates = allDates.map((date) => {
    const all = byDate[date] || [];
    // "cancelled" (admin dropdown), "cancelled_guest" (guest's link, unpaid deposit) and "cancelled_admin".
    const items = all.filter((b) => !b.status.startsWith("cancelled"));
    const eve = xmas.filter((x) => x.date === date);
    const orders = bulk.filter((o) => o.date === date);
    const enquiries = enq.filter((e) => e.date === date);
    const kind = (st: string) => (st === "completed" ? "done" : st === "no_show" ? "missed" : "active");
    const order = { active: 0, done: 1, missed: 2 } as const;
    const dots = [
      ...items.map((b) => kind(b.status)),
      ...eve.map(() => "active" as const),
      ...orders.map((o) => (o.status === "done" ? "done" : "active") as "done" | "active"),
    ].sort((a, b) => order[a] - order[b]);
    // Enquiry dots go last, so a busy day still shows its bookings first.
    const allDots = [...dots, ...enquiries.map(() => "enquiry" as const)];
    return {
    date,
    count: items.length + eve.length + orders.length,
    dots: allDots,
    enquiryCount: enquiries.length,
    enquiries: enquiries.map((e) => ({ id: e.id, name: e.name, kind: e.kind, timeText: e.timeText, partySize: e.partySize, branch: e.branch })),
    tableCount: items.length,
    totalCovers: items.filter((b) => b.status !== "no_show").reduce((sum, b) => sum + b.partySize, 0) + eve.reduce((sum, b) => sum + b.partySize, 0),
    christmasEve: eve.map((x) => ({ id: x.id, guest: x.name, partySize: x.partySize, time: x.arrivalTime, location: BRANCH[x.branch] || x.branch, status: x.status })),
    christmasOrders: orders.map((o) => ({
      id: o.id,
      code: o.code,
      guest: o.name,
      windowStart: o.windowStart,
      windowEnd: o.windowEnd,
      packages: (o.items as { name: string; qty: number }[]).map((l) => `${l.name}${l.qty > 1 ? ` × ${l.qty}` : ""}`).join(", "),
      where: o.fulfilment === "delivery" ? `delivery ${o.postcode.split(" ")[0]}` : `pick up, ${BRANCH[o.branch] || o.branch}`,
      paymentStatus: o.paymentStatus,
    })),
    bookings: all.map((b) => ({
      id: b.id,
      code: b.confirmationCode,
      guest: b.guest.name,
      partySize: b.partySize,
      time: b.timeSlot ? b.timeSlot.startTime : b.time,
      location: b.location.name,
      status: b.status,
      notes: b.notes,
    })),
  };
  });

  return NextResponse.json({ month, dates });
}
