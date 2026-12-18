import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { findClashes, clashSummary } from "@/lib/booking-clash";
import { londonToday } from "@/lib/london-time";
import { sendAdminNewEnquiry } from "@/lib/email";
import { ENQUIRY_KIND_VALUES, ENQUIRY_VIA, BRANCH_NAMES } from "@/lib/enquiries";
import { closePastEnquiries, toRow } from "@/lib/enquiries-server";
export const dynamic = "force-dynamic";

/** GET /api/admin/enquiries?show=open|done — the list plus the headline numbers. */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  await closePastEnquiries();

  const show = new URL(req.url).searchParams.get("show") === "done" ? "done" : "open";
  const monthStart = new Date(`${londonToday().slice(0, 8)}01T00:00:00Z`);
  const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
  const [list, open, late, confirmed, closed] = await Promise.all([
    prisma.enquiry.findMany({
      where: show === "open" ? { status: "open" } : { status: { in: ["confirmed", "closed"] } },
      orderBy: show === "open" ? { createdAt: "asc" } : { doneAt: "desc" },
      take: 200,
    }),
    prisma.enquiry.count({ where: { status: "open" } }),
    prisma.enquiry.count({ where: { status: "open", createdAt: { lt: dayAgo } } }),
    prisma.enquiry.count({ where: { status: "confirmed", doneAt: { gte: monthStart } } }),
    prisma.enquiry.count({ where: { status: "closed", doneAt: { gte: monthStart } } }),
  ]);
  return NextResponse.json({ enquiries: list.map(toRow), stats: { open, late, confirmed, closed } });
}

/** POST /api/admin/enquiries — save a new enquiry and alert the admin address. Nothing goes to the guest. */
export async function POST(req: Request) {
  const { admin, unauthorized } = await requireAdmin();
  if (unauthorized || !admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (!b) return NextResponse.json({ error: "Bad request" }, { status: 400 });

  const s = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const kind = ENQUIRY_KIND_VALUES.includes(b.kind) ? b.kind : "other";
  const via = ENQUIRY_VIA.some((x) => x.value === b.via) ? b.via : "phone";
  const branch = BRANCH_NAMES[b.branch] ? b.branch : "";
  const date = s(b.date, 10);
  const name = s(b.name);
  const phone = s(b.phone, 40);
  const email = s(b.email);
  const note = s(b.note, 1000);
  const partySize = Math.max(1, Math.min(1000, Math.round(Number(b.partySize) || 0)));

  if (!branch) return NextResponse.json({ error: "Choose a branch." }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Choose a day." }, { status: 400 });
  if (date < londonToday()) return NextResponse.json({ error: "That day has passed." }, { status: 400 });
  if (!name) return NextResponse.json({ error: "Add the guest's name." }, { status: 400 });
  if (!phone && !email) return NextResponse.json({ error: "Add a phone number or an email, so we can reach them." }, { status: 400 });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "That email doesn't look right. Fix it or leave it empty." }, { status: 400 });

  // Date clash: this guest already has a booking or an open enquiry on this day.
  if (b.allowClash !== true) {
    const clashes = await findClashes({ date, phone, email });
    if (clashes.length) return NextResponse.json({ error: clashSummary(clashes), clashes }, { status: 409 });
  }

  const by = admin.name || admin.email || "Admin";
  const e = await prisma.enquiry.create({
    data: {
      kind, via, branch, date, timeText: s(b.timeText, 80), partySize, name, phone, email, createdBy: by,
      notes: note ? [{ at: new Date().toISOString(), by, text: note }] : [],
    },
  });
  await sendAdminNewEnquiry({ kind, via, branch, date, timeText: e.timeText, partySize, name, phone, email, note, createdBy: by }).catch(() => {});
  return NextResponse.json({ enquiry: toRow(e) });
}
