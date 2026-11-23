import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { checkNotInYet } from "@/lib/meet-lateness";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * GET with header X-Bridge-Key: send "not in yet" alerts now. Meant for a cron job on the clock-in
 * server every few minutes, so alerts go out even when nobody has the app open. Uses the same
 * shared key as the clock-in link (CLOCKIN_BRIDGE_KEY here, MEETINGS_BRIDGE_KEY there).
 */
export async function GET(req: Request) {
  const key = process.env.CLOCKIN_BRIDGE_KEY || "";
  const given = req.headers.get("x-bridge-key") || "";
  const ok = key.length >= 32 && given.length === key.length && timingSafeEqual(Buffer.from(given), Buffer.from(key));
  if (!ok) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const sent = await checkNotInYet(true);
    return NextResponse.json({ ok: true, sent }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Check failed" }, { status: 502 });
  }
}
