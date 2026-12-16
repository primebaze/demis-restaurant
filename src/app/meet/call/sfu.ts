"use client";

/**
 * This phone's one connection to the call server (Cloudflare Realtime SFU).
 *
 * - push: send our microphone or camera to Cloudflare under a track name.
 * - pull: receive someone else's track (their session + track name); Cloudflare sends an offer,
 *   we answer.
 * - close: stop sending or receiving tracks.
 *
 * Every change to the connection goes through one queue, so two changes never overlap (the
 * connection can only be in one handshake at a time).
 *
 * On a poor signal sound comes first: the microphone is sent at high priority with Opus's own
 * repair data (in-band FEC, so a lost packet can be rebuilt from the next one), and the camera is
 * capped lower while the connection is weak.
 */

export type SfuInfo = { s: string; a: string; v: string };
type Api = (body: Record<string, unknown>) => Promise<Record<string, unknown>>;
type Owner = { key: string; kind: "audio" | "video" };

const VIDEO_KBPS = 600; // camera, normally
const VIDEO_WEAK_KBPS = 150; // camera, while the connection is weak

/** Ask for Opus in-band FEC in the call server's answer, if it didn't already. */
export function withFec(sdp: string): string {
  const pt = /a=rtpmap:(\d+) opus\/48000/i.exec(sdp)?.[1];
  if (!pt) return sdp;
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\r\n]*)`);
  const m = fmtp.exec(sdp);
  if (m) return /useinbandfec=1/.test(m[1]) ? sdp : sdp.replace(fmtp, `a=fmtp:${pt} ${m[1]};useinbandfec=1`);
  return sdp.replace(new RegExp(`(a=rtpmap:${pt} opus/48000[^\r\n]*)(\r?\n)`, "i"), `$1$2a=fmtp:${pt} minptime=10;useinbandfec=1$2`);
}

/** Sound first: the microphone at high priority, the camera within a bitrate cap. */
async function tune(sender: RTCRtpSender, kind: "audio" | "video", weak = false) {
  try {
    const p = sender.getParameters();
    if (!p.encodings?.length) return;
    p.encodings = p.encodings.map((e) => kind === "audio"
      ? { ...e, priority: "high", networkPriority: "high" }
      : { ...e, priority: "low", networkPriority: "low", maxBitrate: (weak ? VIDEO_WEAK_KBPS : VIDEO_KBPS) * 1000 });
    await sender.setParameters(p);
  } catch { /* not supported on this phone: sent as it is */ }
}

const name = (kind: string) => `${kind === "audio" ? "a" : "v"}-${Math.random().toString(36).slice(2, 12)}`;

export class SfuLink {
  readonly pc: RTCPeerConnection;
  session = "";
  audioName = "";
  videoName = "";
  private audioTx: RTCRtpTransceiver | null = null;
  private videoTx: RTCRtpTransceiver | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  /** Which person and kind each received track (by mid) belongs to. */
  private owners = new Map<string, Owner>();
  closed = false;
  /** The connection is weak: keep the camera low. */
  private weak = false;

  constructor(
    private api: Api,
    iceServers: RTCIceServer[],
    private onTrack: (key: string, kind: "audio" | "video", track: MediaStreamTrack) => void,
  ) {
    this.pc = new RTCPeerConnection({ iceServers, bundlePolicy: "max-bundle" });
    this.pc.ontrack = (e) => {
      const o = this.owners.get(e.transceiver.mid || "");
      if (o) this.onTrack(o.key, o.kind, e.track);
    };
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => {});
    return next;
  }

  info(): SfuInfo {
    return { s: this.session, a: this.audioName, v: this.videoName };
  }

  /** A new session on the call server, then wait until the connection is up. */
  async start(audio: MediaStreamTrack | null, video: MediaStreamTrack | null, waitMs = 10_000) {
    const r = await this.api({ action: "session" });
    this.session = String(r.session || "");
    if (!this.session) throw new Error("No call server session");
    // The first push sets up the connection itself.
    if (audio) await this.push("audio", audio);
    else if (video) await this.push("video", video);
    else {
      // Listening only: a placeholder so the connection can start (nothing is sent on it).
      const tx = this.pc.addTransceiver("audio", { direction: "sendonly" });
      await this.pushTx(tx, "audio", true);
    }
    if (audio && video) await this.push("video", video);
    await this.connected(waitMs);
  }

  /** Resolves once connected; throws if it doesn't connect in time. */
  connected(ms: number): Promise<void> {
    if (this.pc.connectionState === "connected") return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pc.removeEventListener("connectionstatechange", on); reject(new Error(`call server: ${this.pc.connectionState}`)); }, ms);
      const on = () => {
        const s = this.pc.connectionState;
        if (s === "connected") { clearTimeout(t); this.pc.removeEventListener("connectionstatechange", on); resolve(); }
        else if (s === "failed" || s === "closed") { clearTimeout(t); this.pc.removeEventListener("connectionstatechange", on); reject(new Error(`call server: ${s}`)); }
      };
      this.pc.addEventListener("connectionstatechange", on);
    });
  }

  /** Send a microphone or camera track. A track already being sent of that kind is swapped instead. */
  push(kind: "audio" | "video", track: MediaStreamTrack): Promise<void> {
    return this.run(async () => {
      const cur = kind === "audio" ? this.audioTx : this.videoTx;
      if (cur && (kind === "audio" ? this.audioName : this.videoName)) {
        await cur.sender.replaceTrack(track);
        return;
      }
      const tx = this.pc.addTransceiver(track, { direction: "sendonly" });
      await this.pushTx(tx, kind);
    });
  }

  private async pushTx(tx: RTCRtpTransceiver, kind: "audio" | "video", placeholder = false) {
    await this.pc.setLocalDescription(await this.pc.createOffer());
    const trackName = name(kind);
    const r = await this.api({ action: "push", session: this.session, sdp: this.pc.localDescription?.sdp, tracks: [{ mid: tx.mid, name: trackName }] });
    await this.pc.setRemoteDescription({ type: "answer", sdp: withFec(String(r.sdp)) });
    const t = (r.tracks as { error?: string }[] | undefined)?.[0];
    if (t?.error) throw new Error(t.error);
    if (placeholder) return; // not announced: nobody pulls it, and a real microphone gets its own track
    await tune(tx.sender, kind, this.weak);
    if (kind === "audio") { this.audioTx = tx; this.audioName = trackName; }
    else { this.videoTx = tx; this.videoName = trackName; }
  }

  /** Weak connection: cap the camera lower (or lift the cap again), so the sound gets through. */
  limitVideo(weak: boolean): Promise<void> {
    this.weak = weak;
    return this.videoTx ? tune(this.videoTx.sender, "video", weak) : Promise.resolve();
  }

  /** Stop sending the camera (Cloudflare drops a track that sends nothing, so it's closed). */
  stopVideo(): Promise<void> {
    return this.run(async () => {
      const tx = this.videoTx;
      this.videoTx = null;
      this.videoName = "";
      if (!tx?.mid) return;
      await this.closeMids([tx.mid], [tx]);
    });
  }

  /**
   * Receive tracks. Each item: who it's for (key), kind, their session and track name.
   * Returns the items Cloudflare couldn't give (not sent yet, or gone), to try again later.
   */
  pull(items: { key: string; kind: "audio" | "video"; session: string; name: string }[]): Promise<{ failed: typeof items; mids: Map<string, string> }> {
    return this.run(async () => {
      const mids = new Map<string, string>();
      if (!items.length) return { failed: [], mids };
      const r = await this.api({ action: "pull", session: this.session, tracks: items.map((i) => ({ session: i.session, name: i.name })) });
      const got = (r.tracks as { mid: string; trackName: string; sessionId: string; error: string }[]) || [];
      const failed: typeof items = [];
      for (const i of items) {
        const t = got.find((g) => g.trackName === i.name && (!g.sessionId || g.sessionId === i.session));
        if (!t || t.error || !t.mid) { failed.push(i); continue; }
        this.owners.set(t.mid, { key: i.key, kind: i.kind });
        mids.set(`${i.key}/${i.kind}`, t.mid);
      }
      if (r.renegotiate && r.sdp) {
        await this.pc.setRemoteDescription({ type: "offer", sdp: String(r.sdp) });
        await this.pc.setLocalDescription(await this.pc.createAnswer());
        await this.api({ action: "answer", session: this.session, sdp: this.pc.localDescription?.sdp });
      }
      return { failed, mids };
    });
  }

  /** Stop receiving tracks (someone left, or changed their tracks). */
  unpull(mids: string[]): Promise<void> {
    return this.run(async () => {
      const live = mids.filter((m) => this.owners.has(m));
      for (const m of live) this.owners.delete(m);
      const txs = this.pc.getTransceivers().filter((t) => t.mid && live.includes(t.mid) && t.currentDirection !== "stopped");
      if (txs.length) await this.closeMids(txs.map((t) => t.mid as string), txs);
    });
  }

  private async closeMids(mids: string[], txs: RTCRtpTransceiver[]) {
    for (const t of txs) { try { t.stop(); } catch { /* already stopped */ } }
    if (this.closed || this.pc.signalingState === "closed") return;
    try {
      await this.pc.setLocalDescription(await this.pc.createOffer());
      const r = await this.api({ action: "close", session: this.session, sdp: this.pc.localDescription?.sdp, mids });
      await this.pc.setRemoteDescription({ type: "answer", sdp: String(r.sdp) });
    } catch {
      // The call server forgot them already (or the link is down): put the connection back in a
      // usable state; a rebuild will sort out the rest.
      if (this.pc.signalingState === "have-local-offer") await this.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
    }
  }

  close() {
    this.closed = true;
    try { this.pc.close(); } catch { /* closed */ }
  }
}
