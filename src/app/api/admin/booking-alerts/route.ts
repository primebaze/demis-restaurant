import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { ALERT_CC_KEY, ALERT_CC_MAX, cleanEmails, isEmail, readAlertCc } from "@/lib/alert-cc";
export const dynamic = "force-dynamic";

function mainAddress() {
  return process.env.ADMIN_NOTIFICATION_EMAIL || "bookings@demisrestaurant.co.uk";
}

/** GET /api/admin/booking-alerts: who gets booking alerts (main address + managers CC'd). */
export async function GET() {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ main: mainAddress(), cc: await readAlertCc() });
  } catch {
    return NextResponse.json({ main: mainAddress(), cc: [] });
  }
}

/** POST /api/admin/booking-alerts { cc: string[] }: replace the managers CC'd on booking alerts. */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { cc?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  if (!Array.isArray(body.cc)) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const bad = body.cc.map((v) => String(v ?? "").trim()).filter((e) => e && !isEmail(e.toLowerCase()));
  if (bad.length) return NextResponse.json({ error: `That doesn't look like an email address: ${bad[0]}` }, { status: 400 });
  const cc = cleanEmails(body.cc);
  if (body.cc.length > ALERT_CC_MAX) return NextResponse.json({ error: `Up to ${ALERT_CC_MAX} addresses.` }, { status: 400 });

  const value = JSON.stringify(cc);
  await prisma.appSetting.upsert({
    where: { key: ALERT_CC_KEY },
    create: { key: ALERT_CC_KEY, value },
    update: { value },
  });
  return NextResponse.json({ ok: true, main: mainAddress(), cc });
}
