import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { prettyDate } from "@/lib/saturday-brunch";
import { bookableFeastDates, feastExtraDates, feastOpenableDates, setFeastExtraDate } from "@/lib/brunch-settings";
export const dynamic = "force-dynamic";

/** GET /api/admin/saturday-brunch/dates — availability for each bookable Sunday. */
export async function GET() {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // The upcoming Sunday, plus any later ones opened early.
  const [dates, extra, openable] = await Promise.all([bookableFeastDates(), feastExtraDates(), feastOpenableDates()]);
  const extraSet = new Set(extra);
  try {
    const [settings, bookings] = await Promise.all([
      prisma.brunchDate.findMany({ where: { date: { in: dates } } }),
      prisma.saturdayBrunchBooking.groupBy({
        by: ["date"],
        where: { date: { in: dates }, status: { not: "cancelled" } },
        _sum: { partySize: true },
      }),
    ]);
    const settingFor = new Map(settings.map((s) => [s.date, s]));
    const bookedFor = new Map(bookings.map((b) => [b.date, b._sum.partySize || 0]));

    return NextResponse.json({
      dates: dates.map((date) => {
        const s = settingFor.get(date);
        const booked = bookedFor.get(date) || 0;
        const capacity = s?.capacity ?? null;
        return {
          date,
          prettyDate: prettyDate(date),
          blocked: !!s?.blocked,
          hidden: !!s?.hidden,
          capacity,
          booked,
          soldOut: !!s?.blocked || (capacity !== null && booked >= capacity),
          note: s?.note || "",
          extra: extraSet.has(date), // opened early by an admin, can be taken off again
        };
      }),
      // Sundays that can be opened next, e.g. when the upcoming one sells out.
      openable: openable.map((date) => ({ date, prettyDate: prettyDate(date) })),
    });
  } catch {
    return NextResponse.json({ dates: [], notMigrated: true });
  }
}

/** PATCH /api/admin/saturday-brunch/dates — { date, blocked?, capacity?, note? } */
export async function PATCH(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const date = String(body.date || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  }

  // { date, open: true }: let guests book a later Sunday now. { date, open: false }: take it off again.
  if (typeof body.open === "boolean") {
    if (body.open && !(await feastOpenableDates()).includes(date)) {
      return NextResponse.json({ error: "That Sunday can't be opened" }, { status: 400 });
    }
    await setFeastExtraDate(date, body.open);
    return NextResponse.json({ ok: true });
  }

  const data: { blocked?: boolean; hidden?: boolean; capacity?: number | null; note?: string } = {};
  if (typeof body.blocked === "boolean") data.blocked = body.blocked;
  if (typeof body.hidden === "boolean") data.hidden = body.hidden;
  if (body.capacity === null || body.capacity === "") data.capacity = null;
  else if (body.capacity !== undefined) {
    const n = parseInt(body.capacity);
    if (!Number.isFinite(n) || n < 0) return NextResponse.json({ error: "Invalid capacity" }, { status: 400 });
    data.capacity = n;
  }
  if (typeof body.note === "string") data.note = body.note.slice(0, 200);

  const row = await prisma.brunchDate.upsert({
    where: { date },
    create: { date, ...data },
    update: data,
  });
  return NextResponse.json({ ok: true, date: row.date, blocked: row.blocked, hidden: row.hidden, capacity: row.capacity, note: row.note });
}
