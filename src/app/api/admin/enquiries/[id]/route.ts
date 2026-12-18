import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import type { EnquiryNote } from "@/lib/enquiries";
import { toRow } from "@/lib/enquiries-server";
import { londonToday } from "@/lib/london-time";
export const dynamic = "force-dynamic";

/** GET one enquiry (used to fill in the booking or order form when confirming). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const e = await prisma.enquiry.findUnique({ where: { id: (await params).id } });
  if (!e) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ enquiry: toRow(e) });
}

/**
 * PATCH /api/admin/enquiries/[id]
 * { action: "note", text } | { action: "close", reason? } | { action: "confirm", ref? } | { action: "reopen" }
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { admin, unauthorized } = await requireAdmin();
  if (unauthorized || !admin) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const e = await prisma.enquiry.findUnique({ where: { id } });
  if (!e) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const by = admin.name || admin.email || "Admin";
  const notes = (Array.isArray(e.notes) ? e.notes : []) as EnquiryNote[];
  const add = (text: string) => [...notes, { at: new Date().toISOString(), by, text }];
  const text = typeof b.text === "string" ? b.text.trim().slice(0, 1000) : "";
  const ref = typeof b.ref === "string" ? b.ref.trim().slice(0, 80) : "";

  let data: Record<string, unknown>;
  if (b.action === "note") {
    if (!text) return NextResponse.json({ error: "Write a note first." }, { status: 400 });
    data = { notes: add(text) };
  } else if (b.action === "close") {
    data = { status: "closed", closedReason: text || "Not going ahead", doneAt: new Date(), notes: add(`Not going ahead${text ? `: ${text}` : "."}`) };
  } else if (b.action === "confirm") {
    data = { status: "confirmed", confirmedRef: ref, doneAt: new Date(), notes: add(ref ? `Confirmed as ${ref}.` : "Confirmed.") };
  } else if (b.action === "reopen") {
    if (e.date < londonToday()) return NextResponse.json({ error: "That day has passed, so it can't be reopened." }, { status: 400 });
    data = { status: "open", closedReason: "", confirmedRef: "", doneAt: null, notes: add("Reopened.") };
  } else {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }
  const updated = await prisma.enquiry.update({ where: { id }, data });
  return NextResponse.json({ enquiry: toRow(updated) });
}
