import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { alertManagers } from "@/lib/alert-cc";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/booking-alerts: who gets new booking emails.
 * The main address, plus the active managers from the clock-in app (copied in).
 */
export async function GET() {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const main = process.env.ADMIN_NOTIFICATION_EMAIL || "bookings@demisrestaurant.co.uk";
  try {
    return NextResponse.json({ main, managers: await alertManagers() });
  } catch {
    return NextResponse.json({ main, managers: null, error: "Couldn't reach the clock-in app just now." });
  }
}
