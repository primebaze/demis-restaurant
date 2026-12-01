import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { prettyDate } from "@/lib/christmas-eve";
export const dynamic = "force-dynamic";

/** POST { token }: a guest confirms they're coming on Christmas Eve. Token-gated, no login. */
export async function POST(req: Request) {
  const { token } = await req.json().catch(() => ({ token: "" }));
  const t = String(token || "").trim();
  if (!t) return NextResponse.json({ error: "Invalid link" }, { status: 400 });

  const booking = await prisma.christmasEveBooking.findFirst({
    where: { confirmToken: t },
    select: { id: true, name: true, date: true, status: true, confirmedAt: true },
  });
  if (!booking || booking.status === "cancelled") {
    return NextResponse.json({ error: "This reservation could not be found." }, { status: 404 });
  }

  const already = !!booking.confirmedAt;
  if (!already) {
    // Guarded, so a double tap only stamps the first time.
    await prisma.christmasEveBooking.updateMany({ where: { id: booking.id, confirmedAt: null }, data: { confirmedAt: new Date() } });
  }
  return NextResponse.json({ ok: true, already, name: booking.name, prettyDate: prettyDate(booking.date) });
}
