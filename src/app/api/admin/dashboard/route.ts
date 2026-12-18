import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { closePastEnquiries, toRow } from "@/lib/enquiries-server";
import { upcomingSunday, BUFFET_LOCATION, BUFFET_START, BUFFET_END } from "@/lib/sunday-buffet";
import { upcomingFeastDate, BRUNCH_LOCATION, BRUNCH_START, BRUNCH_END } from "@/lib/saturday-brunch";
export const dynamic = "force-dynamic";


/**
 * GET /api/admin/dashboard — Dashboard stats
 */
// UK service date (server runs in UTC, so derive London date)
function ukToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}

// Shift a YYYY-MM-DD string by n days, timezone-safe
function shiftDate(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().split("T")[0];
}

export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // The admin shell only needs to know the session is valid.
  if (new URL(req.url).searchParams.get("check") === "1") return NextResponse.json({ ok: true });

  const today = ukToday();

  // Selected day for the bookings list — defaults to today, navigable via ?date=
  const { searchParams } = new URL(req.url);
  const dateParam = searchParams.get("date");
  const targetDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : today;

  // Location slug → display name (set-menu / buffet store slug, not a relation)
  const locations = await prisma.location.findMany({ select: { slug: true, name: true } });
  const slugToName: Record<string, string> = {};
  for (const l of locations) slugToName[l.slug] = l.name;
  const locName = (slug: string) => slugToName[slug] || slug;

  type TodayRow = {
    id: string;
    confirmationCode: string;
    guest: string;
    phone: string;
    email: string;
    location: string;
    time: string;
    slot: string;
    partySize: number;
    status: string;
    notes: string;
    type: string;
    sortKey: string;
    href?: string; // where the row opens in admin, when it isn't a table booking
    packages?: string; // Christmas orders: what was ordered
  };

  // Build the merged, sorted bookings (website + set-menu + buffet) for one date.
  // Buffet is wrapped defensively: if the table isn't migrated yet it must not break the dashboard.
  async function buildDayRows(date: string): Promise<TodayRow[]> {
    const [websiteBookings, setMenu, buffet, xmasEve, bulk] = await Promise.all([
      // Completed and no-show bookings stay on the day (marked), only cancelled ones drop off.
      prisma.booking.findMany({
        where: { date, status: { in: ["confirmed", "modified", "pending_payment", "completed", "no_show"] } },
        include: { location: true, guest: true, timeSlot: true },
        orderBy: { time: "asc" },
      }),
      prisma.setMenuGroup.findMany({
        where: { date, status: { in: ["active", "completed"] } },
        include: { selections: true },
      }),
      prisma.buffetBooking
        .findMany({ where: { date, status: "confirmed" } })
        .catch(() => []),
      prisma.christmasEveBooking
        .findMany({ where: { date, status: { not: "cancelled" } }, orderBy: { arrivalTime: "asc" } })
        .catch(() => []),
      prisma.bulkOrder
        .findMany({ where: { date, status: { in: ["new", "cooking", "ready", "done"] } }, orderBy: { windowStart: "asc" } })
        .catch(() => []),
    ]);

    const websiteRows: TodayRow[] = websiteBookings.map((b) => ({
      id: b.id,
      confirmationCode: b.confirmationCode,
      guest: b.guest.name,
      phone: b.guest.phone || "",
      email: b.guest.email || "",
      location: b.location.name,
      time: b.time,
      slot: `${b.timeSlot.startTime} – ${b.timeSlot.endTime}`,
      partySize: b.partySize,
      status: b.status,
      notes: b.notes || "",
      type: "Website",
      sortKey: b.time,
    }));

    const setMenuRows: TodayRow[] = setMenu.map((g) => ({
      id: g.id,
      confirmationCode: g.groupCode,
      guest: g.organizerName,
      phone: g.organizerPhone || "",
      email: g.organizerEmail || "",
      location: locName(g.locationSlug),
      time: "",
      slot: "All day",
      partySize: g.selections.length || g.partySize,
      status: g.status === "completed" ? "completed" : "confirmed",
      notes: g.notes || "",
      type: "Set Menu",
      sortKey: "99:98",
    }));

    const buffetRows: TodayRow[] = buffet.map((b) => ({
      id: b.id,
      confirmationCode: b.bookingCode,
      guest: b.name,
      phone: b.phone || "",
      email: b.email || "",
      location: locName(b.locationSlug),
      time: b.time,
      slot: b.time,
      partySize: b.partySize,
      status: b.status,
      notes: b.notes || "",
      type: "Buffet",
      sortKey: b.time || "99:99",
    }));

    // The Christmas Eve Set Menu (its own booking table).
    const xmasRows: TodayRow[] = xmasEve.map((x) => ({
      id: x.id,
      confirmationCode: x.id.slice(-6).toUpperCase(),
      guest: x.name,
      phone: x.phone || "",
      email: x.email || "",
      location: locName(x.branch),
      time: x.arrivalTime,
      slot: x.arrivalTime,
      partySize: x.partySize,
      status: x.status === "arrived" ? "arrived" : "confirmed",
      notes: "",
      type: "Christmas Eve",
      sortKey: x.arrivalTime || "99:97",
      href: "/admin/christmas-eve",
    }));

    // Christmas bulk orders: delivered or collected in a time window, no table.
    const fmt = (t: string) => {
      const [h, m] = t.split(":").map(Number);
      return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h >= 12 ? "pm" : "am"}`;
    };
    const bulkRows: TodayRow[] = bulk.map((o) => {
      const lines = o.items as { name: string; qty: number }[];
      return {
        id: o.id,
        confirmationCode: o.code,
        guest: o.name,
        phone: o.phone || "",
        email: o.email || "",
        location: o.fulfilment === "delivery" ? `Delivery ${o.postcode.split(" ")[0]}` : `Pick up, ${locName(o.branch)}`,
        time: o.windowStart,
        slot: `${fmt(o.windowStart)} to ${fmt(o.windowEnd)}`,
        partySize: 0,
        status: o.paymentStatus === "paid" ? "confirmed" : o.paymentStatus === "on_the_day" ? "pay on the day" : "not paid yet",
        notes: o.notes || "",
        type: "Christmas order",
        sortKey: o.windowStart,
        href: `/admin/bulk-orders/${o.id}`,
        packages: lines.map((l) => `${l.name}${l.qty > 1 ? ` × ${l.qty}` : ""}`).join(", "),
      };
    });

    return [...websiteRows, ...setMenuRows, ...buffetRows, ...xmasRows, ...bulkRows].sort((a, b) =>
      a.sortKey.localeCompare(b.sortKey)
    );
  }

  // Selected-day rows for the table; actual-today rows for the stat cards.
  const targetRows = await buildDayRows(targetDate);
  const actualTodayRows = targetDate === today ? targetRows : await buildDayRows(today);
  // Counts leave out no-shows (they didn't come); completed ones still count.
  const came = (b: TodayRow) => b.status !== "no_show";
  const targetCovers = targetRows.filter(came).reduce((sum, b) => sum + b.partySize, 0);
  const todayCovers = actualTodayRows.filter(came).reduce((sum, b) => sum + b.partySize, 0);

  // Stats for last 30 days
  const thirtyDaysAgoStr = shiftDate(today, -30);

  const recentBookings = await prisma.booking.findMany({
    where: { date: { gte: thirtyDaysAgoStr } },
    select: { status: true, partySize: true, depositAmountPence: true, depositStatus: true },
  });

  const totalBookings30d = recentBookings.length;
  const confirmedBookings30d = recentBookings.filter((b) =>
    ["confirmed", "modified", "completed"].includes(b.status)
  ).length;
  const noShows30d = recentBookings.filter((b) => b.status === "no_show").length;
  const noShowRate = totalBookings30d > 0 ? ((noShows30d / totalBookings30d) * 100).toFixed(1) : "0";
  const totalCovers30d = recentBookings
    .filter((b) => ["confirmed", "modified", "completed"].includes(b.status))
    .reduce((sum, b) => sum + b.partySize, 0);
  const depositsCaptured = recentBookings
    .filter((b) => b.depositStatus === "captured")
    .reduce((sum, b) => sum + b.depositAmountPence, 0);

  // Upcoming bookings (next 7 days)
  const sevenDaysStr = shiftDate(today, 7);

  const [upcomingBookingCount, upcomingSetMenuCount, upcomingBuffetCount] = await Promise.all([
    prisma.booking.count({
      where: {
        date: { gte: today, lte: sevenDaysStr },
        status: { in: ["confirmed", "modified", "pending_payment", "completed"] },
      },
    }),
    prisma.setMenuGroup.count({
      where: { date: { gte: today, lte: sevenDaysStr }, status: { in: ["active", "completed"] } },
    }),
    prisma.buffetBooking
      .count({ where: { date: { gte: today, lte: sevenDaysStr }, status: "confirmed" } })
      .catch(() => 0),
  ]);
  const upcomingCount = upcomingBookingCount + upcomingSetMenuCount + upcomingBuffetCount;

  // Total guests
  const totalGuests = await prisma.guest.count();

  // Enquiries still waiting for a follow-up, oldest first (past ones close themselves first).
  await closePastEnquiries().catch(() => 0);
  const [openEnquiries, enquiryCount] = await Promise.all([
    prisma.enquiry.findMany({ where: { status: "open" }, orderBy: { createdAt: "asc" }, take: 4 }).catch(() => []),
    prisma.enquiry.count({ where: { status: "open" } }).catch(() => 0),
  ]);
  const enquiries = { count: enquiryCount, items: openEnquiries.map(toRow) };

  // This Sunday's experiences: bookings and people, cancelled left out.
  const feastDate = upcomingFeastDate();
  const buffetDate = upcomingSunday();
  const [feastRows, buffetRows] = await Promise.all([
    prisma.saturdayBrunchBooking
      .findMany({ where: { date: feastDate, status: { not: "cancelled" } }, select: { partySize: true } })
      .catch(() => []),
    prisma.sundayBuffetBooking
      .findMany({ where: { date: buffetDate, status: { not: "cancelled" } }, select: { partySize: true } })
      .catch(() => []),
  ]);
  const people = (rows: { partySize: number }[]) => rows.reduce((s, r) => s + r.partySize, 0);
  const events = {
    feast: { date: feastDate, location: BRUNCH_LOCATION, hours: `${BRUNCH_START} to ${BRUNCH_END}`, bookings: feastRows.length, people: people(feastRows) },
    buffet: { date: buffetDate, location: BUFFET_LOCATION, hours: `${BUFFET_START} to ${BUFFET_END}`, bookings: buffetRows.length, people: people(buffetRows) },
  };

  return NextResponse.json({
    today: {
      date: targetDate,
      isToday: targetDate === today,
      bookings: targetRows.map((r) => ({
        id: r.id,
        confirmationCode: r.confirmationCode,
        guest: r.guest,
        phone: r.phone,
        email: r.email,
        location: r.location,
        time: r.time,
        slot: r.slot,
        partySize: r.partySize,
        status: r.status,
        notes: r.notes,
        type: r.type,
        ...(r.href ? { href: r.href } : {}),
        ...(r.packages ? { packages: r.packages } : {}),
      })),
      totalCovers: targetCovers,
      totalBookings: targetRows.filter(came).length,
    },
    stats: {
      todayBookings: actualTodayRows.filter(came).length,
      todayCovers,
      totalBookings30d,
      confirmedBookings30d,
      noShows30d,
      noShowRate: `${noShowRate}%`,
      totalCovers30d,
      depositsCapturedPence: depositsCaptured,
      upcomingNext7Days: upcomingCount,
      totalGuests,
    },
    serviceDate: today,
    enquiries,
    events,
  });
}
