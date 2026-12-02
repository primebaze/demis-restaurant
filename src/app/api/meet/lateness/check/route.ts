import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { checkNotInYet } from "@/lib/meet-lateness";
import { processDueNotes } from "@/lib/meet-notes";
import { remindSoonMeetings } from "@/lib/meet-reminders";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * GET with header X-Bridge-Key: send "not in yet" alerts now, "starting soon" meeting reminders,
 * and write the notes for any meeting that has ended. Meant for a cron job on the clock-in server every few minutes (it runs every 5),
 * so alerts go out and notes get made even when nobody has the app open. Uses the same
 * shared key as the clock-in link (CLOCKIN_BRIDGE_KEY here, MEETINGS_BRIDGE_KEY there).
 */
export async function GET(req: Request) {
  const key = process.env.CLOCKIN_BRIDGE_KEY || "";
  const given = req.headers.get("x-bridge-key") || "";
  const ok = key.length >= 32 && given.length === key.length && timingSafeEqual(Buffer.from(given), Buffer.from(key));
  if (!ok) return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  try {
    const sent = await checkNotInYet(true);
    const reminded = await remindSoonMeetings(true).catch(() => 0);
    const notes = await processDueNotes().catch((e) => { console.error(`[lateness/check] notes: ${e instanceof Error ? e.message : e}`); return 0; });
    return NextResponse.json({ ok: true, sent, reminded, notes }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Check failed" }, { status: 502 });
  }
}
