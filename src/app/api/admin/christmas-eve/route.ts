import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { XMAS_DATE, XMAS_PRICE, XMAS_BRANCHES, XMAS_START, XMAS_END, isXmasBranch, prettyDate } from "@/lib/christmas-eve";
import { xmasAvailability, setXmasOpen, setXmasCapacity } from "@/lib/christmas-eve-settings";
import { HEARD_FROM_OPTIONS, heardFromLabel } from "@/lib/heard-from";
export const dynamic = "force-dynamic";

/**
 * GET ?branch=cricklewood|streatham (or none for both): Christmas Eve reservations,
 * totals, and the settings (bookings on/off, the most covers per branch).
 */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = new URL(req.url).searchParams.get("branch");
  const branch = isXmasBranch(raw) ? raw : null;
  const avail = await xmasAvailability();

  try {
    const rows = await prisma.christmasEveBooking.findMany({
      where: { date: XMAS_DATE, ...(branch ? { branch } : {}) },
      orderBy: [{ arrivalTime: "asc" }, { createdAt: "asc" }],
    });
    const active = rows.filter((b) => b.status !== "cancelled");
    return NextResponse.json({
      date: XMAS_DATE,
      prettyDate: prettyDate(XMAS_DATE),
      price: XMAS_PRICE,
      hours: `${XMAS_START} to ${XMAS_END}`,
      branch,
      open: avail.open,
      over: avail.over,
      branches: avail.branches,
      bookings: rows.map((b) => ({
        id: b.id,
        branch: b.branch,
        branchName: isXmasBranch(b.branch) ? XMAS_BRANCHES[b.branch].name : b.branch,
        name: b.name,
        email: b.email,
        phone: b.phone,
        partySize: b.partySize,
        arrivalTime: b.arrivalTime,
        pricePerHead: b.pricePerHead || XMAS_PRICE,
        heardFrom: heardFromLabel(b.heardFrom),
        status: b.status,
        confirmSentAt: b.confirmSentAt,
        confirmedAt: b.confirmedAt,
        createdAt: b.createdAt,
      })),
      summary: {
        reservations: active.length,
        people: active.reduce((s, b) => s + b.partySize, 0),
        confirmed: active.filter((b) => b.confirmedAt).length,
        cancelled: rows.length - active.length,
        // Expected takings at the booked price; paid at the door.
        revenue: active.reduce((s, b) => s + (b.pricePerHead || XMAS_PRICE) * b.partySize, 0),
      },
      heardFrom: [
        ...HEARD_FROM_OPTIONS.map((o) => ({ label: o.label, count: active.filter((b) => b.heardFrom === o.key).length })),
        { label: "Not said", count: active.filter((b) => !b.heardFrom).length },
      ],
    });
  } catch {
    // Table not created yet (npx prisma db push not run).
    return NextResponse.json({
      date: XMAS_DATE, prettyDate: prettyDate(XMAS_DATE), price: XMAS_PRICE, branch, open: avail.open, over: avail.over,
      branches: avail.branches, bookings: [], heardFrom: [],
      summary: { reservations: 0, people: 0, confirmed: 0, cancelled: 0, revenue: 0 }, notMigrated: true,
    });
  }
}

/**
 * POST { action: "open", open: boolean }                 bookings on or off (both branches)
 * POST { action: "capacity", branch, capacity: n|null }  most covers at a branch; null = no limit
 */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (body.action === "open") {
    if (typeof body.open !== "boolean") return NextResponse.json({ error: "Send open: true or false" }, { status: 400 });
    await setXmasOpen(body.open);
    return NextResponse.json({ ok: true });
  }
  if (body.action === "capacity") {
    if (!isXmasBranch(body.branch)) return NextResponse.json({ error: "Which branch?" }, { status: 400 });
    const cap = body.capacity === null || body.capacity === "" ? null : Number(body.capacity);
    if (cap !== null && (!Number.isInteger(cap) || cap < 0 || cap > 1000)) {
      return NextResponse.json({ error: "Enter a whole number, or leave it empty for no limit" }, { status: 400 });
    }
    await setXmasCapacity(body.branch, cap);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
