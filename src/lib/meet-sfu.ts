/**
 * Cloudflare Realtime SFU (the call server). Each phone sends its microphone and camera to
 * Cloudflare once, and pulls everyone else's from there, instead of connecting to every other
 * phone. The app secret stays here on the server: phones ask /api/meet/meetings/[id]/sfu.
 *
 * Needs CLOUDFLARE_SFU_APP_ID and CLOUDFLARE_SFU_APP_TOKEN in Vercel. Without them calls use
 * the older phone-to-phone way.
 *
 * API: https://developers.cloudflare.com/realtime/sfu/api/
 */

const BASE = "https://rtc.live.cloudflare.com/v1/apps";

export function sfuConfigured(): boolean {
  return !!(process.env.CLOUDFLARE_SFU_APP_ID && process.env.CLOUDFLARE_SFU_APP_TOKEN);
}

export class SfuError extends Error {}

type Json = Record<string, unknown>;

async function cf(path: string, method: "GET" | "POST" | "PUT", body?: Json): Promise<Json> {
  const id = process.env.CLOUDFLARE_SFU_APP_ID;
  const token = process.env.CLOUDFLARE_SFU_APP_TOKEN;
  if (!id || !token) throw new SfuError("The call server isn't set up");
  const res = await fetch(`${BASE}/${encodeURIComponent(id)}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as Json;
  if (!res.ok || data.errorCode) {
    throw new SfuError(`Call server said ${res.status}${data.errorCode ? ` ${String(data.errorCode)}` : ""}${data.errorDescription ? `: ${String(data.errorDescription).slice(0, 160)}` : ""}`);
  }
  return data;
}

type Track = { mid?: string; trackName?: string; sessionId?: string; errorCode?: string; errorDescription?: string };
const tracksOf = (d: Json) => ((Array.isArray(d.tracks) ? d.tracks : []) as Track[]).map((t) => ({
  mid: String(t.mid ?? ""), trackName: String(t.trackName ?? ""), sessionId: String(t.sessionId ?? ""),
  error: t.errorCode ? `${t.errorCode}${t.errorDescription ? `: ${t.errorDescription}` : ""}` : "",
}));
const sdpOf = (d: Json) => String((d.sessionDescription as { sdp?: string } | undefined)?.sdp ?? "");

/** A new connection to the call server for one phone. */
export async function newSession(): Promise<string> {
  const d = await cf("/sessions/new", "POST");
  const id = String(d.sessionId || "");
  if (!id) throw new SfuError("No session from the call server");
  return id;
}

/** Send this phone's tracks. Returns Cloudflare's answer to the phone's offer. */
export async function pushTracks(session: string, offer: string, tracks: { mid: string; trackName: string }[]) {
  const d = await cf(`/sessions/${encodeURIComponent(session)}/tracks/new`, "POST", {
    sessionDescription: { type: "offer", sdp: offer },
    tracks: tracks.map((t) => ({ location: "local", mid: t.mid, trackName: t.trackName })),
  });
  return { sdp: sdpOf(d), tracks: tracksOf(d) };
}

/** Receive other phones' tracks. Cloudflare answers with an offer the phone must answer. */
export async function pullTracks(session: string, tracks: { session: string; trackName: string }[]) {
  const d = await cf(`/sessions/${encodeURIComponent(session)}/tracks/new`, "POST", {
    tracks: tracks.map((t) => ({ location: "remote", sessionId: t.session, trackName: t.trackName })),
  });
  return { sdp: sdpOf(d), renegotiate: !!d.requiresImmediateRenegotiation, tracks: tracksOf(d) };
}

/** The phone's answer to an offer from Cloudflare (after pulling). */
export async function renegotiate(session: string, answer: string) {
  await cf(`/sessions/${encodeURIComponent(session)}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: answer } });
}

/** Stop sending or receiving some tracks. Returns Cloudflare's answer to the phone's offer. */
export async function closeTracks(session: string, offer: string, mids: string[]) {
  const d = await cf(`/sessions/${encodeURIComponent(session)}/tracks/close`, "PUT", {
    tracks: mids.map((mid) => ({ mid })),
    sessionDescription: { type: "offer", sdp: offer },
    force: false,
  });
  return { sdp: sdpOf(d), tracks: tracksOf(d) };
}
