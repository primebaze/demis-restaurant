"use client";

/**
 * The call engine for Demi's Meetings, shared by the phone and computer screens.
 *
 * - With the call server set up (Cloudflare Realtime SFU, see sfu.ts), each device sends its
 *   microphone and camera to Cloudflare once and receives everyone else's from there, so big
 *   calls and weak phones cope. Who's in, and the names of their tracks, are passed through
 *   /api/meet/meetings/[id]/signal (checked every second); each device also says "still here"
 *   every 15 seconds.
 * - Without it (or if Cloudflare can't be reached, or with a phone still on an older version of
 *   the app) devices connect straight to each other (a mesh, fine for up to 5). "Perfect
 *   negotiation" keeps two devices from talking over each other when they both start at once.
 * - The server keeps attendance: a ping every 30 seconds while someone is in.
 * - Each device records its OWN microphone in 30-second pieces and uploads them as it
 *   goes, so a dropped phone loses seconds of one voice, never the meeting.
 * - The screen is kept awake, and after a phone locks the microphone is picked up again.
 * - The call lives in the meetings app's layout (CallProvider), so moving around the app keeps it going.
 * - Going to the background (home screen, another app) isn't leaving: the others see "Away", and on
 *   return every broken link is rebuilt from scratch. Each connection has a session id, so a stale
 *   half of a link (one phone thinks it's connected, the other doesn't) is noticed and replaced.
 * - Our call server connection is rebuilt "make before break": the new one is set up while the old
 *   one keeps playing, so a rebuild that wasn't needed costs nothing, and only this phone shows
 *   "Reconnecting you" (the others' tiles stay as they are). Coming back from the background first
 *   checks whether sound is still arriving before rebuilding. A network change (Wi-Fi to 4G, back
 *   online) rebuilds at once instead of waiting for the old route to time out.
 * - Every few seconds the connection is measured; a weak one says so here, and the others see
 *   "Weak connection" on our tile. Each rebuild is logged (why, how long, network) for the managers.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { SfuLink, type SfuInfo } from "./sfu";

export type PeerView = {
  peerId: string;
  clockinId: number;
  name: string;
  stream: MediaStream | null;
  mic: boolean;
  cam: boolean;
  speaking: boolean;
  /** Their app is in the background (home screen, another app, phone locked). */
  away: boolean;
  /** connecting: never connected yet · in · reconnecting: was in, dropped · failed: couldn't connect at all */
  state: "connecting" | "in" | "reconnecting" | "failed";
  /** Their phone says its connection is weak (sound may break up). */
  weak: boolean;
};

type Peer = PeerView & {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  iceTimer: ReturnType<typeof setTimeout> | null;
  /** Their connection details that arrived before their offer or answer: added once it's set. */
  earlyIce: RTCIceCandidateInit[];
  everIn: boolean;
  /** When it dropped (or started), to give up on a peer that never comes back. */
  since: number;
  reported: boolean;
  warned: boolean;
  connectedAt: number;
  audioChecked: boolean;
  localTypes: Set<string>;
  remoteTypes: Set<string>;
  level: (() => number) | null;
  audioSender: RTCRtpSender | null;
  videoSender: RTCRtpSender;
  /** This connection's id, sent with every offer, answer and ice. */
  session: string;
  /** The other side's connection id, once known. A different one means they started again. */
  theirSession: string;
  /** Last quick restart of this link. */
  restartedAt: number;
  /** Last time this link was rebuilt from scratch. */
  mendedAt: number;
};

/** Someone reached through the call server: no connection of our own, just their tracks. */
type SfuPeer = PeerView & {
  /** Their session and track names on the call server, as they last told us. */
  remote: SfuInfo;
  /** What we're receiving from them ("session/track") and on which of our mids. */
  pulled: { audio?: string; video?: string };
  mids: { audio?: string; video?: string };
  tracks: { audio?: MediaStreamTrack; video?: MediaStreamTrack };
  level: (() => number) | null;
  everIn: boolean;
  since: number;
  /** Last message from them (they say "still here" every 15 seconds). */
  lastSeen: number;
  warned: boolean;
  retryAt: number;
  syncing: boolean;
  /** Our own connection is being rebuilt: no "is back" notices for everyone. */
  quiet: boolean;
};

/** Call server: the tracks someone is sending now ("session/track"), and whether we receive them all. */
const wantOf = (p: SfuPeer) => ({ audio: p.remote.a ? `${p.remote.s}/${p.remote.a}` : "", video: p.remote.v ? `${p.remote.s}/${p.remote.v}` : "" });
const needsSync = (p: SfuPeer) => { const w = wantOf(p); return (p.pulled.audio || "") !== w.audio || (p.pulled.video || "") !== w.video; };
/** A new stream each time their tracks change, so the players notice. */
const restream = (p: SfuPeer) => {
  const t = [p.tracks.audio, p.tracks.video].filter(Boolean) as MediaStreamTrack[];
  p.stream = t.length ? new MediaStream(t) : null;
};

type Status = "idle" | "joining" | "in" | "ended" | "error";
type Signal = { id: string; from: string; to: string; kind: string; data: Record<string, unknown> };

const PIECE_MS = 30_000;
const randomId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
const firstOf = (name: string) => name.trim().split(/\s+/)[0] || "Someone";
/** "host", "srflx" (through the router), or "relay" (through the TURN relay). */
const typeOf = (c: string) => / typ (\w+)/.exec(c)?.[1] || "?";
const CONNECT_GIVE_UP_MS = 20_000; // never connected after this: retry and tell the user
const DROP_AFTER_MS = 60_000; // reconnecting this long: take them off the screen
const HELLO_AGAIN_MS = 8_000; // alone in the call: say hello again this often, so late or stuck phones find each other
const RESTART_AFTER_MS = 6_000; // a dropped link: try a quick restart after this
const REBUILD_AFTER_MS = 18_000; // still dropped: throw the link away and build a new one, this often
const AWAY_DROP_AFTER_MS = 15 * 60_000; // in the background this long: take them off the screen
const HEARTBEAT_MS = 15_000; // call server: "still here" this often
const SILENT_AFTER_MS = 45_000; // call server: nothing from them this long: show them as reconnecting
const GONE_AFTER_MS = 105_000; // call server: nothing from them this long: take them off the screen
const SFU_DOWN_REBUILD_MS = 3_000; // our call server connection dropped this long: start a new one (cheap: the old one keeps playing meanwhile)
const BACKGROUND_REBUILD_MS = 20_000; // away this long: check sound is still arriving before keeping the old connection
const OLD_LINK_GRACE_MS = 6_000; // after a rebuild: keep the old connection this long, while the others move to our new tracks
const QUALITY_MS = 3_000; // measure our connection this often
const WEAK_LOSS = 0.08; // more than this share of sound lost (either way): weak
const WEAK_RTT = 0.6; // a round trip slower than this (seconds): weak
const MAX_CALL_LOGS = 12; // drop and weak-signal log lines per call, at most
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Development only: a short log of what the call engine did, for tests (window.__meetLog). */
const dlog = (...a: unknown[]) => {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return;
  const w = window as unknown as { __meetLog?: string[] };
  (w.__meetLog ||= []).push(`${(performance.now() / 1000).toFixed(1)} ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}`);
};

/** "wifi", "cellular" or "" (iPhones don't say). */
type NetInfo = EventTarget & { type?: string; effectiveType?: string };
const netInfo = (): NetInfo | null => (typeof navigator !== "undefined" ? ((navigator as Navigator & { connection?: NetInfo }).connection ?? null) : null);
const netType = () => { const c = netInfo(); return c?.type || (c?.effectiveType ? `speed-${c.effectiveType}` : "unknown"); };

/** Sound received on a connection so far (bytes), or -1 when nothing is being received. */
async function bytesIn(pc: RTCPeerConnection): Promise<number> {
  try {
    const stats = await pc.getStats();
    let n = -1;
    stats.forEach((r: RTCStats & Record<string, unknown>) => { if (r.type === "inbound-rtp" && r.kind === "audio") n = Math.max(n, 0) + (Number(r.bytesReceived) || 0); });
    return n;
  } catch { return -1; }
}

/** Ask a link to find a new route. A closed link can't, and that's fine (it gets rebuilt). */
const restart = (pc: RTCPeerConnection) => { try { if (pc.signalingState !== "closed") pc.restartIce(); } catch { /* closed */ } };

/** fetch that gives up after `ms`, so one stuck request (a signal blip) can't freeze the call. */
function fetchWithin(url: string, ms: number, init: RequestInit = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  return fetch(url, { ...init, signal: ctl.signal }).finally(() => clearTimeout(t));
}

async function post(url: string, body: object) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Couldn't reach the meeting");
  return data;
}

/** A 0..1 loudness reader for a stream (for "who's talking"). */
function levelOf(ctx: AudioContext | null, stream: MediaStream): (() => number) | null {
  if (!ctx || !stream.getAudioTracks().length) return null;
  try {
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 512;
    src.connect(an);
    const buf = new Uint8Array(an.fftSize);
    return () => {
      an.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
      return Math.sqrt(sum / buf.length);
    };
  } catch {
    return null;
  }
}

export function useCall(meetingId: string, me: { id: number; name: string }, opts: { record: boolean; room?: boolean }) {
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [peers, setPeers] = useState<PeerView[]>([]);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(false);
  const [speakingSelf, setSpeakingSelf] = useState(false);
  const [startedAt, setStartedAt] = useState<number>(0);
  // When this phone joined: the call timer counts from here (startedAt is the meeting's start,
  // which recordings and captions are timed against).
  const [joinedAt, setJoinedAt] = useState<number>(0);
  const [recording, setRecording] = useState(false);
  const [pending, setPending] = useState(0);
  // A short on-screen notice: "Mercy joined", "Mercy left"…
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const say = useCallback((text: string) => setNotice({ id: Date.now() + Math.random(), text }), []);
  const relayRef = useRef(false);

  const myPeer = useRef(`${me.id}-${randomId()}`);
  const startedAtRef = useRef(0);
  const peersRef = useRef(new Map<string, Peer>());
  const audioTrack = useRef<MediaStreamTrack | null>(null);
  const videoTrack = useRef<MediaStreamTrack | null>(null);
  const localStream = useRef<MediaStream>(typeof window !== "undefined" ? new MediaStream() : (null as unknown as MediaStream));
  const iceServers = useRef<RTCIceServer[]>([]);
  const last = useRef("0");
  const alive = useRef(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const selfLevel = useRef<(() => number) | null>(null);
  const wake = useRef<{ release: () => Promise<void> } | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const seq = useRef(0);
  const uploads = useRef<{ blob: Blob; seq: number; startMs: number; mime: string; tries: number; failedSince?: number }[]>([]);
  const micOn = useRef(true);
  const camOn = useRef(false);
  // The call server: our connection, the people reached through it, and what we last told them.
  const sfu = useRef<SfuLink | null>(null);
  const sfuMode = useRef(false);
  const sfuInfo = useRef<SfuInfo | null>(null);
  const sfuPeers = useRef(new Map<string, SfuPeer>());
  const sfuRestarting = useRef(false);
  const sfuDownSince = useRef(0);
  /** Cuts short the wait between rebuild attempts (the network just came back). */
  const wakeRestart = useRef<(() => void) | null>(null);
  // How this phone's own connection is doing: shown as one line on screen, not on everyone's tile.
  const [link, setLink] = useState<"ok" | "reconnecting" | "weak">("ok");
  const weakSelf = useRef(false);
  const logsLeft = useRef(MAX_CALL_LOGS);

  const base = `/api/meet/meetings/${meetingId}`;
  const publish = useCallback(() => setPeers([...Array.from(peersRef.current.values()), ...Array.from(sfuPeers.current.values())].map(({ peerId, clockinId, name, stream, mic, cam, speaking, away, state, weak }) => ({ peerId, clockinId, name, stream, mic, cam, speaking, away, state, weak }))), []);

  const send = useCallback((to: string, kind: string, data: object = {}) =>
    post(`${base}/signal`, { from: myPeer.current, to, kind, data }).catch(() => {}), [base]);

  const away = useRef(false);
  const hello = useCallback(() => ({
    name: me.name, clockinId: me.id, mic: micOn.current, cam: camOn.current, away: away.current, weak: weakSelf.current,
    ...(sfuMode.current && sfuInfo.current ? { sfu: sfuInfo.current } : {}),
  }), [me.name, me.id]);

  /** Tell the server what this phone saw when a connection couldn't be made (once per person). */
  const report = useCallback((p: Peer, state: string) => {
    if (p.reported) return;
    p.reported = true;
    post(base, {
      action: "netlog", peer: firstOf(p.name), state,
      local: Array.from(p.localTypes).join(","), remote: Array.from(p.remoteTypes).join(","), relay: relayRef.current,
    }).catch(() => {});
  }, [base]);

  /** One line about our own connection (a rebuild, a weak spell), a few per call at most. */
  const callLog = useCallback((state: string, local: string, remote = "") => {
    if (logsLeft.current <= 0) return;
    logsLeft.current--;
    post(base, { action: "netlog", peer: "callserver", state, local, remote, relay: relayRef.current }).catch(() => {});
  }, [base]);

  /**
   * 15 seconds after connecting to someone: is their sound arriving, and is it playing here?
   * Saved as a one-line report, so one-way sound can be traced to the network or the phone.
   */
  const audioCheck = useCallback(async (p: Peer) => {
    try {
      const stats = await p.pc.getStats();
      let recv = "recv=none", sent = "sent=none", route = "route=none";
      const cands = new Map<string, string>();
      stats.forEach((r: RTCStats & Record<string, unknown>) => {
        if (r.type === "local-candidate" || r.type === "remote-candidate") cands.set(r.id, String(r.candidateType || "?"));
      });
      stats.forEach((r: RTCStats & Record<string, unknown>) => {
        if (r.type === "inbound-rtp" && r.kind === "audio") recv = `recv=${r.packetsReceived ?? "?"}p/${r.bytesReceived ?? "?"}b lost=${r.packetsLost ?? "?"} energy=${typeof r.totalAudioEnergy === "number" ? r.totalAudioEnergy.toFixed(3) : "?"}`;
        if (r.type === "outbound-rtp" && r.kind === "audio") sent = `sent=${r.packetsSent ?? "?"}p/${r.bytesSent ?? "?"}b`;
        if (r.type === "candidate-pair" && (r.nominated || r.selected) && r.state === "succeeded") route = `route=${cands.get(String(r.localCandidateId)) || "?"}-${cands.get(String(r.remoteCandidateId)) || "?"}`;
      });
      const el = document.querySelector(`audio[data-peer="${p.peerId}"]`) as HTMLAudioElement | null;
      const player = el ? `el=${el.paused ? "paused" : "playing"}${el.muted ? "+muted" : ""} rs=${el.readyState} tracks=${(el.srcObject as MediaStream | null)?.getAudioTracks().length ?? 0}` : "el=none";
      post(base, {
        action: "netlog", peer: firstOf(p.name), state: "audio-check",
        local: `${sent} mic=${micOn.current ? "on" : "off"} ${route}`, remote: `${recv} ${player} theirmic=${p.mic ? "on" : "off"}`, relay: relayRef.current,
      }).catch(() => {});
    } catch { /* stats not available: skip */ }
  }, [base]);

  /* ─── One connection per other device ─── */

  const makePeer = useCallback((peerId: string, info: { name?: string; clockinId?: number; mic?: boolean; cam?: boolean; away?: boolean }) => {
    const existing = peersRef.current.get(peerId);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: iceServers.current });
    const p: Peer = {
      peerId, pc, clockinId: Number(info.clockinId) || Number(peerId.split("-")[0]) || 0, name: String(info.name || "Someone"),
      stream: null, mic: info.mic !== false, cam: !!info.cam, speaking: false, away: !!info.away, state: "connecting", weak: false,
      session: randomId(), theirSession: "", restartedAt: 0, mendedAt: 0,
      polite: myPeer.current > peerId, makingOffer: false, ignoreOffer: false, pendingIce: [], iceTimer: null, level: null,
      earlyIce: [], everIn: false, since: Date.now(), reported: false, warned: false, connectedAt: 0, audioChecked: false, localTypes: new Set(), remoteTypes: new Set(),
      // Send our microphone, and a video slot that the camera button fills or empties.
      audioSender: audioTrack.current ? pc.addTrack(audioTrack.current, localStream.current) : (pc.addTransceiver("audio", { direction: "sendrecv", streams: [localStream.current] }).sender),
      videoSender: pc.addTransceiver("video", { direction: "sendrecv", streams: [localStream.current] }).sender,
    };
    peersRef.current.set(peerId, p);
    // Development only: let the browser console see the connections.
    if (process.env.NODE_ENV !== "production") (window as unknown as { __meetPeers?: Map<string, Peer> }).__meetPeers = peersRef.current;
    if (videoTrack.current) p.videoSender.replaceTrack(videoTrack.current).catch(() => {});

    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      p.localTypes.add(typeOf(candidate.candidate));
      p.pendingIce.push(candidate.toJSON());
      if (!p.iceTimer) p.iceTimer = setTimeout(() => { send(peerId, "ice", { candidates: p.pendingIce.splice(0), session: p.session }); p.iceTimer = null; }, 250);
    };
    pc.onnegotiationneeded = async () => {
      try {
        p.makingOffer = true;
        await pc.setLocalDescription();
        await send(peerId, "offer", { sdp: pc.localDescription, session: p.session, ...hello() });
      } catch { /* the next negotiation will retry */ } finally {
        p.makingOffer = false;
      }
    };
    pc.ontrack = (e) => {
      if (peersRef.current.get(peerId) !== p) return;
      const stream = e.streams[0] || p.stream || new MediaStream();
      if (!e.streams[0]) stream.addTrack(e.track);
      p.stream = stream;
      if (e.track.kind === "audio" && !p.level) p.level = levelOf(ctxRef.current, stream);
      publish();
    };
    pc.onconnectionstatechange = () => {
      if (peersRef.current.get(peerId) !== p) return; // an old link we've replaced
      const s = pc.connectionState;
      dlog("conn", peerId, p.session, s);
      if (s === "connected") {
        if (!p.everIn) { say(`${firstOf(p.name)} joined`); p.connectedAt = Date.now(); }
        else if (p.state === "reconnecting") say(`${firstOf(p.name)} is back`);
        p.everIn = true;
        p.state = "in";
      } else if (s === "disconnected" || s === "failed") {
        if (p.everIn) {
          if (p.state === "in") { if (!p.away) say(`${firstOf(p.name)}'s connection dropped. Reconnecting…`); p.since = Date.now(); }
          p.state = "reconnecting";
        } else if (s === "failed") {
          p.state = "failed";
        }
        if (s === "failed") { report(p, s); p.restartedAt = Date.now(); restart(pc); }
      }
      publish();
    };
    publish();
    return p;
  }, [send, hello, publish, say, report]);

  const dropPeer = useCallback((peerId: string) => {
    const p = peersRef.current.get(peerId);
    if (!p) return;
    try { p.pc.close(); } catch { /* already closed */ }
    peersRef.current.delete(peerId);
    publish();
  }, [publish]);

  /**
   * Throw a link away and start a fresh one (new session). Used when one side came back from the
   * background, reloaded, or the link stayed broken: a clean start mends what restarts can't.
   */
  const rebuildPeer = useCallback((peerId: string, info: Record<string, unknown> = {}) => {
    const old = peersRef.current.get(peerId);
    dlog("rebuild", peerId, old?.pc.connectionState);
    if (old) {
      try { old.pc.close(); } catch { /* already closed */ }
      peersRef.current.delete(peerId);
    }
    const p = makePeer(peerId, { name: old?.name, clockinId: old?.clockinId, mic: old?.mic, cam: old?.cam, away: old?.away, ...info });
    if (old) { p.everIn = old.everIn; p.state = old.everIn ? "reconnecting" : "connecting"; p.since = old.since; p.mendedAt = Date.now(); }
    publish();
    return p;
  }, [makePeer, publish]);

  /** The same person on a new connection (their app reloaded): forget the old, broken one. */
  const dropStaleCopies = useCallback((peerId: string, clockinId: unknown) => {
    const cid = Number(clockinId) || Number(peerId.split("-")[0]);
    for (const p of Array.from(peersRef.current.values())) {
      if (p.peerId !== peerId && p.clockinId === cid && p.state !== "in") dropPeer(p.peerId);
    }
  }, [dropPeer]);

  /* ─── People reached through the call server ─── */

  const markIn = useCallback((p: SfuPeer) => {
    if (p.state === "in") return;
    if (!p.quiet) {
      if (!p.everIn) say(`${firstOf(p.name)} joined`);
      else if (p.state === "reconnecting" || p.state === "failed") say(`${firstOf(p.name)} is back`);
    }
    p.everIn = true; p.state = "in"; p.quiet = false; p.warned = false;
  }, [say]);

  const onSfuTrack = useCallback((key: string, kind: "audio" | "video", track: MediaStreamTrack) => {
    const p = sfuPeers.current.get(key);
    if (!p) return;
    p.tracks[kind] = track;
    restream(p);
    if (kind === "audio") p.level = levelOf(ctxRef.current, new MediaStream([track]));
    markIn(p);
    publish();
  }, [markIn, publish]);

  /** Receive what they're sending now, and stop receiving what they've stopped. */
  const syncSfuPeer = useCallback(async (p: SfuPeer) => {
    const link = sfu.current;
    if (!link || p.syncing || !needsSync(p)) return;
    p.syncing = true;
    try {
      const want = wantOf(p);
      const drop: string[] = [];
      for (const kind of ["audio", "video"] as const) {
        if ((p.pulled[kind] || "") === want[kind]) continue;
        if (p.mids[kind]) drop.push(p.mids[kind] as string);
        delete p.mids[kind]; delete p.pulled[kind]; delete p.tracks[kind];
      }
      if (drop.length) { restream(p); publish(); await link.unpull(drop); }
      const items = (["audio", "video"] as const)
        .filter((k) => want[k] && p.pulled[k] !== want[k])
        .map((k) => ({ key: p.peerId, kind: k, session: p.remote.s, name: k === "audio" ? p.remote.a : p.remote.v }));
      if (items.length) {
        const r = await link.pull(items);
        if (sfu.current !== link) return; // rebuilt meanwhile: the new connection pulls again
        for (const i of items) {
          const mid = r.mids.get(`${i.key}/${i.kind}`);
          if (mid) { p.mids[i.kind] = mid; p.pulled[i.kind] = `${i.session}/${i.name}`; }
        }
        // Gone while we were asking: stop receiving them.
        if (sfuPeers.current.get(p.peerId) !== p) { link.unpull(Object.values(p.mids) as string[]).catch(() => {}); return; }
        p.retryAt = r.failed.length ? Date.now() + 2000 : 0;
        dlog("sfu pulled", p.peerId, items.map((i) => i.kind).join("+"), r.failed.length ? `failed ${r.failed.length}` : "ok");
      } else p.retryAt = 0;
      // Sending nothing (listening only, camera off): nothing to wait for.
      if (!want.audio && !want.video) markIn(p);
    } catch (e) {
      p.retryAt = Date.now() + 3000;
      dlog("sfu sync failed", p.peerId, e instanceof Error ? e.message : String(e));
    } finally {
      p.syncing = false;
      publish();
    }
  }, [publish, markIn]);

  const dropSfuPeer = useCallback((peerId: string) => {
    const p = sfuPeers.current.get(peerId);
    if (!p) return;
    sfuPeers.current.delete(peerId);
    const mids = Object.values(p.mids).filter(Boolean) as string[];
    if (mids.length) sfu.current?.unpull(mids).catch(() => {});
    publish();
  }, [publish]);

  /** A message from someone on the call server: who they are, what they send, are they away. */
  const sfuHear = useCallback((from: string, d: Record<string, unknown>): SfuPeer | null => {
    const info = d.sfu as Partial<SfuInfo> | undefined;
    const now = Date.now();
    let p = sfuPeers.current.get(from);
    if (!p) {
      if (!info || typeof info.s !== "string" || !info.s) return null;
      p = {
        peerId: from, clockinId: Number(d.clockinId) || Number(from.split("-")[0]) || 0, name: String(d.name || "Someone"),
        stream: null, mic: d.mic !== false, cam: !!d.cam, speaking: false, away: !!d.away, state: "connecting", weak: !!d.weak,
        remote: { s: "", a: "", v: "" }, pulled: {}, mids: {}, tracks: {}, level: null,
        everIn: false, since: now, lastSeen: now, warned: false, retryAt: 0, syncing: false, quiet: false,
      };
      sfuPeers.current.set(from, p);
    }
    p.lastSeen = now;
    if (d.name) p.name = String(d.name);
    if (d.mic !== undefined) p.mic = d.mic !== false;
    if (d.cam !== undefined) p.cam = !!d.cam;
    if (d.weak !== undefined) p.weak = !!d.weak;
    const wasAway = p.away;
    if (d.away !== undefined) p.away = !!d.away;
    if (p.away && !wasAway) say(`${firstOf(p.name)} stepped away from the app`);
    if (info && typeof info.s === "string" && info.s) {
      // A new session: they reconnected. A quiet rebuild ("mend": their old connection still plays
      // until we've moved to the new one) isn't shown as a drop.
      if (p.remote.s && info.s !== p.remote.s && p.everIn && p.state === "in" && !d.mend) { p.state = "reconnecting"; p.since = now; }
      p.remote = { s: info.s, a: String(info.a || ""), v: String(info.v || "") };
    }
    if (needsSync(p)) syncSfuPeer(p);
    else if (p.state !== "in" && (p.tracks.audio || p.tracks.video || (!p.remote.a && !p.remote.v))) markIn(p);
    publish();
    return p;
  }, [say, syncSfuPeer, markIn, publish]);

  const leaveRef = useRef<() => Promise<void>>(async () => {});
  const onSignal = useCallback(async (s: Signal) => {
    const d = s.data || {};
    dlog("recv", s.kind, s.from, typeof d.session === "string" ? d.session : "", (d.sdp as { type?: string } | undefined)?.type || "");
    if (s.kind === "hello" && sfuMode.current && d.sfu) {
      // Back under a fresh identity, or reloaded: forget the old copy (keeping their place).
      const was = typeof d.was === "string" && d.was !== s.from ? d.was : "";
      const cid = Number(d.clockinId) || Number(s.from.split("-")[0]);
      let back = false;
      for (const o of Array.from(sfuPeers.current.values())) {
        if (o.peerId !== s.from && (o.peerId === was || (o.clockinId === cid && (o.away || o.state !== "in")))) { back ||= o.everIn; dropSfuPeer(o.peerId); }
      }
      const fresh = !sfuPeers.current.has(s.from);
      const p = sfuHear(s.from, d);
      if (p && fresh && back && p.state !== "in") { p.everIn = true; p.state = "reconnecting"; p.since = Date.now(); }
      // Tell them about us too (they may have just joined).
      if (!d.reply) send(s.from, "hello", { ...hello(), reply: true });
      return;
    }
    if (s.kind === "hello") {
      // Back from the background under a fresh call identity: drop the old one quietly.
      const was = typeof d.was === "string" && d.was !== s.from ? d.was : "";
      const old = was ? peersRef.current.get(was) : undefined;
      if (was) dropPeer(was);
      dropStaleCopies(s.from, d.clockinId);
      if (old && !peersRef.current.has(s.from)) {
        const p = makePeer(s.from, { ...d, name: old.name, away: false });
        p.everIn = true; p.state = "reconnecting"; p.since = Date.now(); // "Kemi is back", not "joined"
        publish();
        return;
      }
      const known = peersRef.current.get(s.from);
      // Someone new: our negotiation starts with an offer to them. Someone we know whose link
      // isn't working (they came back from the background): start that link again from scratch.
      // A link that's already being set up again (just rebuilt, or mid-handshake) is left to finish.
      const settingUp = !!known && (Date.now() - known.mendedAt < 8_000 || known.pc.connectionState === "connecting");
      if (!known) makePeer(s.from, d);
      else if ((known.state !== "in" || known.pc.connectionState !== "connected") && !settingUp) rebuildPeer(s.from, d);
      else { known.away = !!d.away; publish(); }
      return;
    }
    if (s.kind === "bye" && sfuPeers.current.has(s.from)) {
      say(`${firstOf(sfuPeers.current.get(s.from)!.name)} left`);
      return dropSfuPeer(s.from);
    }
    if (s.kind === "bye") {
      const gone = peersRef.current.get(s.from);
      if (gone) say(`${firstOf(gone.name)} left`);
      return dropPeer(s.from);
    }
    if (s.kind === "ended") { leaveRef.current(); return; } // a manager ended it for everyone
    if (s.kind === "state" && sfuMode.current && (sfuPeers.current.has(s.from) || d.sfu)) {
      sfuHear(s.from, d);
      return;
    }
    if (s.kind === "state") {
      const p = peersRef.current.get(s.from);
      if (p) {
        const wasAway = p.away;
        p.mic = d.mic !== false; p.cam = !!d.cam; p.away = !!d.away; p.weak = !!d.weak;
        if (p.away && !wasAway) say(`${firstOf(p.name)} stepped away from the app`);
        publish();
      }
      return;
    }
    if (s.kind === "offer" || s.kind === "answer") {
      const theirs = typeof d.session === "string" ? d.session : "";
      dropStaleCopies(s.from, d.clockinId);
      let p = makePeer(s.from, d);
      // An offer from a new connection on their side (they started again): our old half is stale.
      if (s.kind === "offer" && theirs && p.theirSession && theirs !== p.theirSession) p = rebuildPeer(s.from, d);
      // An answer from a connection we've since replaced: ignore it.
      if (s.kind === "answer" && theirs && p.theirSession && theirs !== p.theirSession) return;
      if (theirs) p.theirSession = theirs;
      if (d.away !== undefined) p.away = !!d.away;
      if (d.name) p.name = String(d.name);
      if (d.mic !== undefined) p.mic = d.mic !== false;
      if (d.cam !== undefined) p.cam = !!d.cam;
      const desc = d.sdp as RTCSessionDescriptionInit;
      const collision = s.kind === "offer" && (p.makingOffer || p.pc.signalingState !== "stable");
      p.ignoreOffer = !p.polite && collision;
      if (p.ignoreOffer) return;
      try {
        await p.pc.setRemoteDescription(desc);
        // Their details that came in early can be used now.
        for (const c of p.earlyIce.splice(0)) await p.pc.addIceCandidate(c).catch(() => {});
        if (s.kind === "offer") {
          await p.pc.setLocalDescription();
          await send(s.from, "answer", { sdp: p.pc.localDescription, session: p.session, ...hello() });
        }
      } catch { /* a stale offer or answer; the next one fixes it */ }
      publish();
      return;
    }
    if (s.kind === "ice") {
      const p = peersRef.current.get(s.from);
      if (!p) return;
      // Details for a connection we've since replaced are no use to the new one.
      if (typeof d.session === "string" && p.theirSession && d.session !== p.theirSession) return;
      for (const c of (d.candidates as RTCIceCandidateInit[]) || []) {
        if (c.candidate) p.remoteTypes.add(typeOf(c.candidate));
        // Arrived before their offer or answer: keep it for when that's set, rather than lose it.
        if (!p.pc.remoteDescription) { p.earlyIce.push(c); continue; }
        try { await p.pc.addIceCandidate(c); } catch { /* from an offer we ignored; harmless */ }
      }
    }
  }, [makePeer, dropPeer, rebuildPeer, dropStaleCopies, send, hello, publish, say, sfuHear, dropSfuPeer]);

  /* ─── Recording: 30-second pieces of this device's own microphone ─── */

  // One upload run at a time: two at once uploaded the same piece twice (doubled words in the notes).
  const flushing = useRef<Promise<void> | null>(null);
  const lastUploadError = useRef("");
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flushUploadsRef = useRef<() => Promise<void>>(async () => {});
  const flushUploads = useCallback((): Promise<void> => {
    if (flushing.current) return flushing.current;
    flushing.current = (async () => {
    // Each piece in the queue gets one go per run; one that fails goes to the back, so a single
    // bad piece never holds up the rest (the notes put pieces in order by their start time).
    for (let n = uploads.current.length; n > 0 && uploads.current.length; n--) {
      const job = uploads.current[0];
      try {
        const ext = job.mime.includes("mp4") ? "mp4" : job.mime.includes("ogg") ? "ogg" : "webm";
        const up = await post(`${base}/piece`, { action: "url", ext });
        // Sent as plain bytes: iPhones sometimes fail a recorded Blob body with "Load failed".
        const bytes = await job.blob.arrayBuffer();
        const put = await fetch(up.url, { method: "PUT", headers: { "Content-Type": job.mime.split(";")[0], "x-upsert": "false" }, body: bytes });
        if (!put.ok) throw new Error(`upload ${put.status}`);
        const saved = await post(`${base}/piece`, { action: "done", path: up.path, seq: job.seq, startMs: job.startMs, mime: job.mime, room: !!opts.room });
        uploads.current.shift();
        // Live captions: transcribe it in the background; nothing here waits for that.
        if (saved?.id && !saved.again) post(`${base}/piece`, { action: "transcribe", id: saved.id }).catch(() => {});
      } catch (e) {
        job.tries++;
        job.failedSince ||= Date.now();
        uploads.current.shift();
        // Kept for 20 minutes of trying (a phone can lose signal for a while), then let go.
        if (Date.now() - job.failedSince < 20 * 60_000) uploads.current.push(job);
        lastUploadError.current = e instanceof Error ? e.message : "unknown problem";
      }
    }
    const stuck = uploads.current.find((j) => j.failedSince && Date.now() - j.failedSince > 45_000);
    // Only worth a line on screen once it's been failing for a while; short blips fix themselves.
    setSaveError(stuck ? `Your voice isn't being saved for the notes right now (${lastUploadError.current}). It keeps trying.` : "");
    setPending(uploads.current.length);
    // Something failed: try again soon rather than waiting for the next piece.
    if (uploads.current.some((j) => j.failedSince)) {
      if (!retryTimer.current) retryTimer.current = setTimeout(() => { retryTimer.current = null; flushUploadsRef.current(); }, 5000);
    }
    })().finally(() => { flushing.current = null; });
    return flushing.current;
  }, [base, opts.room]);
  flushUploadsRef.current = flushUploads;

  const startPiece = useCallback((callStart: number) => {
    const track = audioTrack.current;
    if (!opts.record || !track || typeof MediaRecorder === "undefined" || !alive.current) return;
    // In the background the phone takes the microphone away: try again once it's back.
    if (track.readyState !== "live") { setTimeout(() => startPiece(callStart), 1500); return; }
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(new MediaStream([track]), mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined);
    } catch { setTimeout(() => startPiece(callStart), 1500); return; }
    const pieceStart = Date.now() - callStart;
    const chunks: Blob[] = [];
    const mySeq = seq.current++;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: rec.mimeType || mime || "audio/webm" });
      if (blob.size > 2000) {
        uploads.current.push({ blob, seq: mySeq, startMs: Math.max(0, pieceStart), mime: blob.type, tries: 0 });
        setPending(uploads.current.length);
        flushUploads();
      }
      if (alive.current) startPiece(callStart);
    };
    try { rec.start(); } catch { setTimeout(() => startPiece(callStart), 1500); return; }
    recorder.current = rec;
    setRecording(true);
    setTimeout(() => rec.state === "recording" && rec.stop(), PIECE_MS);
  }, [opts.record, flushUploads]);

  /* ─── Our connection to the call server ─── */

  const startSfu = useCallback(async () => {
    const link = new SfuLink((body) => post(`${base}/sfu`, body), iceServers.current, onSfuTrack);
    try {
      await link.start(audioTrack.current, camOn.current ? videoTrack.current : null);
    } catch (e) {
      link.close();
      throw e;
    }
    link.pc.addEventListener("connectionstatechange", () => {
      if (sfu.current !== link) return;
      const st = link.pc.connectionState;
      dlog("sfu conn", st);
      if (st === "connected") sfuDownSince.current = 0;
      else if (!sfuDownSince.current) sfuDownSince.current = Date.now();
    });
    sfu.current = link;
    sfuInfo.current = link.info();
    sfuDownSince.current = 0;
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __meetSfu: link, __meetSfuPeers: sfuPeers.current });
  }, [base, onSfuTrack]);

  /**
   * Start our call server connection again from scratch (it dropped, the network changed, or the
   * phone was away long enough for Cloudflare to drop our tracks), then receive everyone again and
   * tell them. Make before break: the old connection keeps playing until the new one is ready and
   * the others have moved to our new tracks, so a rebuild that wasn't needed isn't heard. Only this
   * phone shows it ("Reconnecting you"); everyone else's tile stays as it was.
   */
  const restartSfu = useCallback(async (why: string, downSince = 0) => {
    if (sfuRestarting.current || !alive.current || !sfuMode.current) return;
    sfuRestarting.current = true;
    dlog("sfu restart", why);
    const began = downSince || sfuDownSince.current || Date.now();
    const old = sfu.current;
    sfu.current = null;
    setLink("reconnecting");
    // Receive everyone again on the new connection. Their streams stay as they are (still playing
    // from the old connection, if it works) until the new tracks arrive.
    for (const p of Array.from(sfuPeers.current.values())) { p.pulled = {}; p.mids = {}; p.syncing = false; p.retryAt = 0; }
    let tries = 0;
    try {
      for (; alive.current; tries++) {
        try { await startSfu(); break; } catch (e) {
          dlog("sfu restart failed", e instanceof Error ? e.message : String(e));
          // Wait a little longer each time, unless the network comes back first.
          await Promise.race([sleep(Math.min(2000 * (tries + 1), 10_000)), new Promise<void>((r) => { wakeRestart.current = r; })]);
          wakeRestart.current = null;
        }
      }
      if (!alive.current) { old?.close(); return; }
      send("", "hello", { ...hello(), mend: true }); // everyone receives our new tracks, and replies
      for (const p of Array.from(sfuPeers.current.values())) syncSfuPeer(p);
      if (old) setTimeout(() => old.close(), OLD_LINK_GRACE_MS);
      setLink(weakSelf.current ? "weak" : "ok");
      callLog("rebuilt", `why=${why} down=${Math.round((Date.now() - began) / 1000)}s tries=${tries + 1} net=${netType()}`, `people=${sfuPeers.current.size} oldlink=${old?.pc.connectionState || "none"}`);
    } finally {
      sfuRestarting.current = false;
    }
  }, [startSfu, send, hello, syncSfuPeer, callLog]);

  /* ─── Keep the screen awake and the microphone alive ─── */

  const keepAwake = useCallback(async () => {
    try {
      const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } };
      if (nav.wakeLock && document.visibilityState === "visible") wake.current = await nav.wakeLock.request("screen");
    } catch { /* not supported or refused: the call still works */ }
  }, []);

  const replaceAudio = useCallback(async () => {
    if (audioTrack.current && audioTrack.current.readyState === "live") return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const t = s.getAudioTracks()[0];
      if (audioTrack.current) localStream.current.removeTrack(audioTrack.current);
      audioTrack.current = t;
      t.enabled = micOn.current;
      localStream.current.addTrack(t);
      selfLevel.current = levelOf(ctxRef.current, new MediaStream([t]));
      for (const p of Array.from(peersRef.current.values())) {
        if (p.audioSender) await p.audioSender.replaceTrack(t).catch(() => {});
        else p.audioSender = p.pc.addTrack(t, localStream.current);
      }
      const link = sfu.current;
      if (link) {
        const before = link.audioName;
        await link.push("audio", t).catch(() => {});
        // A first microphone (they were listening only): tell everyone to receive it.
        if (sfu.current === link && link.audioName !== before) { sfuInfo.current = link.info(); send("", "state", hello()); }
      }
      setLocal(new MediaStream(localStream.current.getTracks()));
    } catch { /* microphone refused */ }
  }, [send, hello]);

  /* ─── Join, the loops, and leaving ─── */

  const join = useCallback(async () => {
    if (alive.current) return;
    if (!me.id) return; // the page hasn't loaded who this is yet
    // This device's id in the call, made now that we know who is joining.
    myPeer.current = `${me.id}-${randomId()}`;
    logsLeft.current = MAX_CALL_LOGS;
    weakSelf.current = false;
    setLink("ok");
    setStatus("joining");
    setError("");
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctxRef.current = AC ? new AC() : null;
      await ctxRef.current?.resume().catch(() => {});
      // No microphone (blocked, or none on this computer): join to listen, and say how to speak.
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        audioTrack.current = s.getAudioTracks()[0];
        audioTrack.current.enabled = micOn.current;
        localStream.current.addTrack(audioTrack.current);
        selfLevel.current = levelOf(ctxRef.current, s);
      } catch {
        micOn.current = false;
        setMic(false);
        setError("You're listening only. To speak, allow the microphone for this site, then tap the microphone button.");
      }
      setLocal(new MediaStream(localStream.current.getTracks()));

      const j = await post(base, { action: "join" });
      const callStart = new Date(j.startedAt).getTime() || Date.now();
      setStartedAt(callStart);
      startedAtRef.current = callStart;
      const ice = await fetch("/api/meet/ice", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ iceServers: [] }));
      iceServers.current = ice.iceServers || [];
      relayRef.current = !!ice.relay;
      // The call server, if it's set up and answers; otherwise phones connect to each other.
      sfuMode.current = false;
      if (ice.sfu) {
        try {
          await startSfu();
          sfuMode.current = true;
        } catch (e) {
          dlog("sfu unavailable", e instanceof Error ? e.message : String(e));
          post(base, { action: "netlog", peer: "callserver", state: "sfu-unavailable", local: e instanceof Error ? e.message : "", remote: "", relay: relayRef.current }).catch(() => {});
        }
      }
      const first = await fetch(`${base}/signal?peer=${myPeer.current}&after=-1`, { cache: "no-store" }).then((r) => r.json());
      last.current = first.last || "0";
      alive.current = true;
      await send("", "hello", hello());
      setJoinedAt(Date.now());
      setStatus("in");
      keepAwake();
      startPiece(callStart);
    } catch (e) {
      alive.current = false;
      setStatus("error");
      setError(e instanceof Error && e.name === "NotAllowedError" ? "Allow the microphone to join. Check your browser's settings for this site." : e instanceof Error ? e.message : "Couldn't join");
    }
  }, [base, send, hello, keepAwake, startPiece, me.id, startSfu]);

  // Check for messages every second, ping attendance every 30 seconds, measure who's talking.
  useEffect(() => {
    if (status !== "in") return;
    let polling = false;
    const poll = setInterval(async () => {
      if (polling || !alive.current) return;
      polling = true;
      try {
        const res = await fetchWithin(`${base}/signal?peer=${myPeer.current}&after=${last.current}`, 8000, { cache: "no-store" });
        if (res.status === 404) { leaveRef.current(); return; } // the meeting is over: stop mic, camera and recorder properly
        const d = await res.json();
        last.current = d.last || last.current;
        for (const s of (d.signals || []) as Signal[]) await onSignal(s);
      } catch { /* offline for a moment: carry on */ } finally {
        polling = false;
      }
    }, 1000);
    const ping = setInterval(async () => {
      try {
        const d = await post(base, { action: "here" });
        if (d.ended) leaveRef.current(); // ended elsewhere (or the time limit): stop everything, upload the last bit
      } catch { /* retry next time */ }
      flushUploads();
    }, 30_000);
    const meter = setInterval(() => {
      const self = selfLevel.current ? selfLevel.current() > 0.04 && micOn.current : false;
      setSpeakingSelf(self);
      let changed = false;
      for (const p of Array.from(peersRef.current.values())) {
        const now = p.level ? p.level() > 0.04 && p.mic : false;
        if (now !== p.speaking) { p.speaking = now; changed = true; }
      }
      // Never connected after 20s: try again, say so, and file a report. Reconnecting for a
      // minute: they've gone (app closed, no signal), so take them off the screen.
      const now = Date.now();
      for (const p of Array.from(peersRef.current.values())) {
        if (!p.everIn && !p.warned && now - p.since > CONNECT_GIVE_UP_MS) {
          p.warned = true;
          report(p, p.pc.connectionState);
          say(`Can't reach ${firstOf(p.name)}. Their signal may be weak; trying again…`);
          if (p.state !== "failed") { p.state = "failed"; changed = true; }
          restart(p.pc);
        }
        if (p.everIn && !p.audioChecked && p.connectedAt && now - p.connectedAt > 15_000) {
          p.audioChecked = true;
          audioCheck(p);
        }
        // A dropped link: a quick restart first, then a clean rebuild every so often until it's back.
        const broken = p.state === "reconnecting" || p.state === "failed" || (p.everIn && p.pc.connectionState !== "connected");
        if (broken && !p.away) {
          if (now - Math.max(p.since, p.mendedAt) > REBUILD_AFTER_MS) {
            rebuildPeer(p.peerId); // sets mendedAt
            send(p.peerId, "hello", hello()); // ask them to start their half again too
          } else if (now - p.since > RESTART_AFTER_MS && now - p.restartedAt > RESTART_AFTER_MS && now - p.mendedAt > RESTART_AFTER_MS && (p.pc.connectionState === "disconnected" || p.pc.connectionState === "failed")) {
            p.restartedAt = now;
            restart(p.pc);
          }
        }
        const limit = p.away ? AWAY_DROP_AFTER_MS : DROP_AFTER_MS;
        if (p.everIn && p.state === "reconnecting" && now - p.since > limit) {
          say(`${firstOf(p.name)}'s connection dropped`);
          dropPeer(p.peerId);
        }
      }
      // People reached through the call server.
      for (const p of Array.from(sfuPeers.current.values())) {
        const talking = p.level ? p.level() > 0.04 && p.mic : false;
        if (talking !== p.speaking) { p.speaking = talking; changed = true; }
        if (sfu.current && !p.syncing && needsSync(p) && now >= p.retryAt) syncSfuPeer(p);
        if (!p.everIn && !p.warned && now - p.since > CONNECT_GIVE_UP_MS) {
          p.warned = true;
          say(`Can't reach ${firstOf(p.name)}. Their signal may be weak; trying again…`);
          if (p.state !== "failed") { p.state = "failed"; changed = true; }
        }
        const quietFor = now - p.lastSeen;
        if (!p.away && p.state === "in" && quietFor > SILENT_AFTER_MS) {
          p.state = "reconnecting"; p.since = now; changed = true;
          say(`${firstOf(p.name)}'s connection dropped. Reconnecting…`);
        }
        if (quietFor > (p.away ? AWAY_DROP_AFTER_MS : GONE_AFTER_MS)) {
          if (p.everIn) say(`${firstOf(p.name)}'s connection dropped`);
          dropSfuPeer(p.peerId);
        }
      }
      // Our own call server connection dropped for a while (or a restart is owed): start a new one.
      if (sfuMode.current && !sfuRestarting.current) {
        if (!sfu.current) restartSfu("none");
        else if (sfu.current.pc.connectionState === "failed" || (sfuDownSince.current && now - sfuDownSince.current > SFU_DOWN_REBUILD_MS)) restartSfu(sfu.current.pc.connectionState, sfuDownSince.current);
      }
      if (changed) publish();
    }, 250);
    // Call server: "still here" every 15 seconds (there's no connection between phones to tell).
    const heartbeat = setInterval(() => { if (alive.current && sfuMode.current) send("", "state", hello()); }, HEARTBEAT_MS);
    // Alone in the call: say hello again now and then. Someone already in whose phone missed
    // our first hello (signal blip, screen off) still finds us, and we find them.
    let lastHello = Date.now();
    const helloAgain = setInterval(() => {
      if (!alive.current || peersRef.current.size > 0 || sfuPeers.current.size > 0 || Date.now() - lastHello < HELLO_AGAIN_MS) return;
      lastHello = Date.now();
      send("", "hello", hello());
    }, 2000);
    // Going to the background isn't leaving. Tell the others ("Away"), and on return rebuild
    // every link that broke and say hello again, so everyone mends their half too.
    let hiddenAt = 0;
    const onShow = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        away.current = true;
        const msg = JSON.stringify({ from: myPeer.current, to: "", kind: "state", data: hello() });
        if (!navigator.sendBeacon?.(`${base}/signal`, new Blob([msg], { type: "application/json" }))) send("", "state", hello());
        return;
      }
      if (!away.current) return; // already back (a second "visible")
      away.current = false;
      keepAwake();
      const wentAt = hiddenAt;
      hiddenAt = 0;
      const awayFor = wentAt ? Date.now() - wentAt : 0;
      replaceAudio().then(async () => {
        // The recorder stopped with the microphone: start it again.
        if (recorder.current?.state !== "recording") startPiece(startedAtRef.current);
        if (!sfuMode.current) return;
        const was = sfu.current;
        // Our link broke while away: start again.
        if (!was || was.pc.connectionState !== "connected") return restartSfu("back", wentAt);
        if (awayFor <= BACKGROUND_REBUILD_MS) return;
        // Away a while: if sound is still arriving, the connection is fine and nothing needs
        // rebuilding (nobody sees a drop). Nothing arriving: Cloudflare has let it go, so rebuild.
        const before = await bytesIn(was.pc);
        await sleep(1500);
        const after = await bytesIn(was.pc);
        if (sfu.current !== was) return; // rebuilt meanwhile
        if (before >= 0 && after > before && was.pc.connectionState === "connected") { callLog("back-kept", `away=${Math.round(awayFor / 1000)}s net=${netType()}`); return; }
        restartSfu("back", wentAt);
      });
      ctxRef.current?.resume().catch(() => {});
      const longGone = awayFor > 4_000;
      const all = Array.from(peersRef.current.values());
      lastHello = Date.now();
      if (all.some((p) => p.pc.connectionState !== "connected")) {
        // Links broke while away. Rejoin under a fresh identity, exactly like joining the first
        // time (the reliable path), and tell everyone which old identity to drop. Messages still
        // queued for the old links never reach the new ones.
        const was = myPeer.current;
        for (const p of all) { try { p.pc.close(); } catch { /* closed */ } peersRef.current.delete(p.peerId); }
        publish();
        myPeer.current = `${me.id}-${randomId()}`;
        dlog("comeback", was, "->", myPeer.current);
        send("", "hello", { ...hello(), was });
      } else {
        if (longGone) for (const p of all) restart(p.pc);
        send("", "hello", hello()); // tells everyone we're back (away: false)
      }
      post(base, { action: "here" }).catch(() => {});
    };
    document.addEventListener("visibilitychange", onShow);

    // The network changed (Wi-Fi to 4G, or back online): the old route is gone, so find a new one
    // now rather than waiting seconds for it to time out. Android says when the network type
    // changes; iPhones only say when they come back online (their drops are caught within ~3s).
    let lastNet = netInfo()?.type || "";
    const onNet = (e: Event) => {
      if (!alive.current || document.visibilityState !== "visible") return;
      const t = netInfo()?.type || "";
      if (e.type !== "online" && (!t || t === lastNet)) return; // only a change of network, not of speed
      lastNet = t;
      dlog("network", e.type, t);
      if (sfuMode.current) {
        if (sfuRestarting.current) wakeRestart.current?.(); // waiting to try again: try now
        else restartSfu(e.type === "online" ? "online" : `network-${t}`);
      }
      for (const p of Array.from(peersRef.current.values())) { p.restartedAt = Date.now(); restart(p.pc); }
    };
    window.addEventListener("online", onNet);
    const net = netInfo();
    net?.addEventListener?.("change", onNet);

    // How good is our connection? Sound lost on the way in (from the call server) or out (what
    // the call server reports back), and the round trip. Two weak readings in a row: say so here
    // and tell the others; two good ones: clear it.
    let prev = { lost: 0, recv: 0 };
    let badRun = 0, goodRun = 0;
    const quality = setInterval(async () => {
      const l = sfu.current;
      if (!alive.current || !l || document.visibilityState !== "visible" || l.pc.connectionState !== "connected") { badRun = goodRun = 0; return; }
      let lost = 0, recv = 0, rtt = -1, upLoss = -1;
      try {
        const stats = await l.pc.getStats();
        stats.forEach((r: RTCStats & Record<string, unknown>) => {
          if (r.type === "inbound-rtp" && r.kind === "audio") { lost += Number(r.packetsLost) || 0; recv += Number(r.packetsReceived) || 0; }
          if (r.type === "remote-inbound-rtp" && r.kind === "audio" && typeof r.fractionLost === "number") upLoss = Math.max(upLoss, r.fractionLost);
          if (r.type === "candidate-pair" && r.nominated && r.state === "succeeded" && typeof r.currentRoundTripTime === "number") rtt = Math.max(rtt, r.currentRoundTripTime);
        });
      } catch { return; }
      const dl = lost - prev.lost, dr = recv - prev.recv;
      prev = { lost, recv };
      if (dl < 0 || dr < 0) return; // someone's tracks changed: start counting again
      const downLoss = dl + dr >= 30 ? dl / (dl + dr) : 0;
      const bad = downLoss > WEAK_LOSS || upLoss > WEAK_LOSS || rtt > WEAK_RTT;
      const good = downLoss < WEAK_LOSS / 2 && upLoss < WEAK_LOSS / 2 && rtt < WEAK_RTT * 0.7;
      badRun = bad ? badRun + 1 : 0;
      goodRun = good ? goodRun + 1 : 0;
      const was = weakSelf.current;
      if (!was && badRun >= 2) weakSelf.current = true;
      else if (was && goodRun >= 2) weakSelf.current = false;
      if (weakSelf.current === was) return;
      dlog("weak", weakSelf.current, { downLoss, upLoss, rtt });
      if (!sfuRestarting.current) setLink(weakSelf.current ? "weak" : "ok");
      sfu.current?.limitVideo(weakSelf.current).catch(() => {});
      send("", "state", hello());
      if (weakSelf.current) callLog("weak", `in=${Math.round(downLoss * 100)}% out=${upLoss < 0 ? "?" : Math.round(upLoss * 100)}% rtt=${rtt < 0 ? "?" : Math.round(rtt * 1000)}ms net=${netType()}`);
    }, QUALITY_MS);

    return () => {
      clearInterval(poll); clearInterval(ping); clearInterval(meter); clearInterval(heartbeat); clearInterval(helloAgain); clearInterval(quality);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("online", onNet);
      net?.removeEventListener?.("change", onNet);
    };
  }, [status, base, onSignal, flushUploads, keepAwake, replaceAudio, publish, report, say, dropPeer, rebuildPeer, send, hello, audioCheck, startPiece, me.id, syncSfuPeer, dropSfuPeer, restartSfu, callLog]);

  const stopAll = useCallback(() => {
    alive.current = false;
    if (recorder.current && recorder.current.state === "recording") recorder.current.stop();
    for (const id of Array.from(peersRef.current.keys())) dropPeer(id);
    sfu.current?.close();
    sfu.current = null;
    sfuMode.current = false;
    sfuInfo.current = null;
    sfuPeers.current.clear();
    publish();
    localStream.current.getTracks().forEach((t) => t.stop());
    wake.current?.release().catch(() => {});
    ctxRef.current?.close().catch(() => {});
    setRecording(false);
  }, [dropPeer, publish]);

  // Leaving is instant on screen: the call stops and shows as ended straight away; telling the
  // server and the others, and uploading the last bit of audio, carry on in the background.
  // Resolves once the last audio is saved (the host waits for that before opening the notes).
  const leaving = useRef<Promise<void> | null>(null);
  const leave = useCallback((): Promise<void> => {
    if (leaving.current) return leaving.current;
    alive.current = false;
    stopAll();
    setStatus("ended");
    // Screens showing "Ongoing meeting" check again now, not at their next 10-second check.
    window.dispatchEvent(new Event("meet:changed"));
    leaving.current = (async () => {
      await Promise.all([send("", "bye"), post(base, { action: "leave" }).catch(() => {})]);
      await new Promise((r) => setTimeout(r, 300)); // the recorder hands over its last piece
      // Keep trying for up to 2 minutes (a bad signal at the end mustn't lose the last minutes).
      const until = Date.now() + 120_000;
      while (uploads.current.length && Date.now() < until) { await flushUploads(); if (uploads.current.length) await new Promise((r) => setTimeout(r, 3000)); }
    })();
    return leaving.current;
  }, [base, send, stopAll, flushUploads]);

  leaveRef.current = leave;

  /** Managers: end the meeting for everyone. Others' phones close within a second. */
  const endAll = useCallback(async () => {
    // The "ended" message goes first: once the meeting is ended the call channel stops accepting messages.
    const told = send("", "ended");
    const left = leave();
    await told;
    await post(base, { action: "end" }).catch(() => {});
    await left;
  }, [base, send, leave]);

  // Closing the tab: say goodbye so others drop the tile straight away.
  useEffect(() => {
    const bye = (e: PageTransitionEvent) => {
      // Kept to come back to (the phone suspended the app): that's not leaving.
      if (!alive.current || e.persisted) return;
      navigator.sendBeacon?.(`${base}/signal`, new Blob([JSON.stringify({ from: myPeer.current, to: "", kind: "bye", data: {} })], { type: "application/json" }));
      navigator.sendBeacon?.(base, new Blob([JSON.stringify({ action: "leave" })], { type: "application/json" }));
    };
    window.addEventListener("pagehide", bye);
    return () => { window.removeEventListener("pagehide", bye); };
  }, [base]);

  useEffect(() => () => { if (alive.current) stopAll(); }, [stopAll]);

  // A different meeting (the app keeps one call engine): start from a clean slate.
  useEffect(() => {
    if (alive.current) return;
    leaving.current = null;
    seq.current = 0;
    uploads.current = [];
    setStatus("idle"); setError(""); setSaveError(""); setPeers([]); setRecording(false); setPending(0);
  }, [meetingId]);

  const toggleMic = useCallback(async () => {
    if (!audioTrack.current) {
      // Listening only so far: ask for the microphone now.
      micOn.current = true;
      await replaceAudio();
      if (!audioTrack.current) { micOn.current = false; return; }
      setError("");
      startPiece(startedAtRef.current);
    } else micOn.current = !micOn.current;
    if (audioTrack.current) audioTrack.current.enabled = micOn.current;
    setMic(micOn.current);
    send("", "state", hello());
  }, [send, hello, replaceAudio, startPiece]);

  const toggleCam = useCallback(async () => {
    if (camOn.current) {
      camOn.current = false;
      videoTrack.current?.stop();
      if (videoTrack.current) localStream.current.removeTrack(videoTrack.current);
      videoTrack.current = null;
      for (const p of Array.from(peersRef.current.values())) await p.videoSender.replaceTrack(null).catch(() => {});
      await sfu.current?.stopVideo().catch(() => {});
    } else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } });
        videoTrack.current = s.getVideoTracks()[0];
        localStream.current.addTrack(videoTrack.current);
        camOn.current = true;
        for (const p of Array.from(peersRef.current.values())) await p.videoSender.replaceTrack(videoTrack.current).catch(() => {});
        if (sfu.current) await sfu.current.push("video", videoTrack.current).catch(() => {});
      } catch {
        setError("The camera couldn't be turned on. Check your browser's settings for this site.");
      }
    }
    setCam(camOn.current);
    setLocal(new MediaStream(localStream.current.getTracks()));
    if (sfu.current) sfuInfo.current = sfu.current.info();
    send("", "state", hello());
  }, [send, hello]);

  return { status, error: error || saveError, peers, local, mic, cam, speakingSelf, startedAt, joinedAt, recording, pending, notice, link, join, leave, endAll, toggleMic, toggleCam, myPeerId: myPeer.current };
}
