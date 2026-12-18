import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendBookingReminder } from "@/lib/email";
import { runEnquiryDaily } from "@/lib/enquiries-server";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Tomorrow's date in London, YYYY-MM-DD. */
function londonTomorrow(now = new Date()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);
  const [y, m, d] = today.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + 1));
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`;
}

/**
 * GET /api/cron/booking-reminders — once a day (also runs the daily enquiry nudge) at 10:00 UTC (vercel.json: 10am in winter, 11am in summer). Sends the "getting ready for your
 * visit" email to every table booking for tomorrow that hasn't had one: booking details and the menu link.
 * Protected by CRON_SECRET (Vercel sends it as a Bearer token). Safe to run twice: each booking
 * is marked as sent, so nobody gets it twice.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const date = londonTomorrow();
  const bookings = await prisma.booking.findMany({
    where: { date, status: { in: ["confirmed", "modified"] }, reminderSent: false },
    include: { guest: true, location: true },
    orderBy: { time: "asc" },
    take: 300,
  });

  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const b of bookings) {
    if (!b.guest.email) {
      skipped++;
      continue;
    }
    const q = `code=${encodeURIComponent(b.confirmationCode)}&token=${encodeURIComponent(b.managementToken)}`;
    const ok = await sendBookingReminder({
      guestName: b.guest.name,
      guestEmail: b.guest.email,
      confirmationCode: b.confirmationCode,
      date: b.date,
      time: b.time,
      location: b.location.name,
      address: b.location.address,
      partySize: b.partySize,
      manageUrl: `/booking/manage?${q}`,
    }).catch(() => false);
    if (ok) {
      sent++;
      await prisma.booking.update({ where: { id: b.id }, data: { reminderSent: true } });
    } else failed++;
  }

  // Same morning run: close enquiries whose date has passed and email the admin address what's still open.
  const enquiries = await runEnquiryDaily().catch((e) => ({ error: String(e) }));

  return NextResponse.json({ date, found: bookings.length, sent, failed, skipped, enquiries });
}
