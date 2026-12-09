import { NextResponse } from "next/server";
import { requireMeet } from "@/lib/meet-auth";
import { meetingFor } from "@/lib/meet-meetings";
import { SfuError, closeTracks, newSession, pullTracks, pushTracks, renegotiate, sfuConfigured } from "@/lib/meet-sfu";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };
const SESSION = /^[A-Za-z0-9_-]{8,128}$/;
const NAME = /^[A-Za-z0-9_-]{1,64}$/;
const MID = /^[A-Za-z0-9_-]{1,16}$/;
const sdpOk = (v: unknown): v is string => typeof v === "string" && v.startsWith("v=0") && v.length < 200_000;
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST: talk to the call server (Cloudflare) for a phone that has joined this live meeting.
 *   session                                    → { session }
 *   push   { session, sdp, tracks:[{mid, name}] }  → { sdp (answer), tracks }
 *   pull   { session, tracks:[{session, name}] }   → { sdp (offer), renegotiate, tracks }
 *   answer { session, sdp }                       → { ok }
 *   close  { session, sdp, mids:[] }              → { sdp (answer) }
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const me = await requireMeet();
  if (!me) return no("Sign in first", 401);
  if (!sfuConfigured()) return no("The call server isn't set up", 503);
  const found = await meetingFor(id, me);
  if (!found || found.meeting.status !== "live") return no("This meeting isn't live", 404);
  if (!found.mine?.joinedAt) return no("Join first", 403);

  const b = await req.json().catch(() => ({}));
  const session = String(b.session || "");
  const list = (v: unknown) => (Array.isArray(v) ? v.slice(0, 64) : []) as Record<string, unknown>[];
  try {
    if (b.action === "session") return NextResponse.json({ session: await newSession() }, { headers: { "Cache-Control": "no-store" } });
    if (!SESSION.test(session)) return no("Bad session");

    if (b.action === "push") {
      const tracks = list(b.tracks).map((t) => ({ mid: String(t.mid || ""), trackName: String(t.name || "") }));
      if (!sdpOk(b.sdp) || !tracks.length || tracks.some((t) => !MID.test(t.mid) || !NAME.test(t.trackName))) return no("Bad push");
      return NextResponse.json(await pushTracks(session, b.sdp, tracks));
    }
    if (b.action === "pull") {
      const tracks = list(b.tracks).map((t) => ({ session: String(t.session || ""), trackName: String(t.name || "") }));
      if (!tracks.length || tracks.some((t) => !SESSION.test(t.session) || !NAME.test(t.trackName))) return no("Bad pull");
      return NextResponse.json(await pullTracks(session, tracks));
    }
    if (b.action === "answer") {
      if (!sdpOk(b.sdp)) return no("Bad answer");
      await renegotiate(session, b.sdp);
      return NextResponse.json({ ok: true });
    }
    if (b.action === "close") {
      const mids = list(b.mids).map(String);
      if (!sdpOk(b.sdp) || !mids.length || mids.some((m) => !MID.test(m))) return no("Bad close");
      return NextResponse.json(await closeTracks(session, b.sdp, mids));
    }
    return no("Unknown action");
  } catch (e) {
    const msg = e instanceof SfuError ? e.message : "The call server couldn't be reached";
    console.error(`[meet/sfu] ${b.action}: ${e instanceof Error ? e.message : e}`);
    return no(msg, 502);
  }
}
