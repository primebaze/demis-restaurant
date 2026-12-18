import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { findClashes } from "@/lib/booking-clash";

export const dynamic = "force-dynamic";

/** POST { date, phone, email, exclude? (enquiry id) }: what this guest already has booked that day. Body, not URL, so contact details stay out of logs. */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  const clashes = await findClashes({ date: s(b.date), phone: s(b.phone), email: s(b.email), excludeEnquiryId: s(b.exclude) || undefined });
  return NextResponse.json({ clashes });
}
