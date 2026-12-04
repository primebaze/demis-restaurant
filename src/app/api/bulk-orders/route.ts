import { NextResponse } from "next/server";
import { getBulkSettings, listPackages, availability } from "@/lib/bulk-orders-server";
import { BULK_BRANCHES, BULK_BRANCH_KEYS } from "@/lib/bulk-orders";
export const dynamic = "force-dynamic";

/** GET: what the shop and checkout need: packages, order days and times, delivery and pick-up options. */
export async function GET() {
  const s = await getBulkSettings();
  const [packages, days] = await Promise.all([listPackages({ activeOnly: true }), availability(s)]);
  return NextResponse.json(
    {
      open: s.open,
      packages: packages.map((p) => ({ id: p.id, name: p.name, serves: p.serves, pricePence: p.pricePence, items: p.items, photo: p.photo })),
      days: days.map((d) => ({ date: d.date, label: d.label, short: d.short, weekday: d.weekday, day: d.day, available: d.available, windows: d.windows.map((w) => ({ start: w.start, end: w.end, label: w.label, full: w.full, tooSoon: w.tooSoon, available: w.available })) })),
      noticeHours: s.noticeHours,
      delivery: { on: s.delivery.on },
      pickup: BULK_BRANCH_KEYS.filter((b) => s.collection[b]).map((b) => ({ key: b, name: BULK_BRANCHES[b].name, address: BULK_BRANCHES[b].address })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
