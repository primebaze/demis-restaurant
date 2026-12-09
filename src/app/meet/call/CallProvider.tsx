"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useCall } from "./useCall";
import { Icon, IconFont } from "../ui";

/*
 * The call belongs to the whole meetings app, not to the call screen. Going to Home, Tasks or any
 * other page keeps the call going: the sound keeps playing, the microphone stays on, and a bar at
 * the top takes you back. Links inside the app move without reloading the page while a call is on
 * (a reload would end it).
 *
 * If the app is reloaded anyway (the phone closed it in the background), the call screen joins
 * again by itself for 20 minutes, and every other page shows a "Rejoin" bar.
 */

type Me = { id: number; name: string };
export type ActiveCall = { id: string; me: Me; record: boolean; title: string };
type Call = ReturnType<typeof useCall>;

const STORE = "meet-in-call";
const REJOIN_WITHIN_MS = 20 * 60_000;

/**
 * Tell the server about an error on this phone (a crashed screen, or something failing quietly),
 * so "it went white" can be traced. At most 5 per page load, and never twice the same.
 */
const reported = new Set<string>();
export function reportError(kind: string, e: unknown) {
  try {
    const err = e instanceof Error ? e : new Error(typeof e === "string" ? e : JSON.stringify(e)?.slice(0, 200) || "unknown");
    const key = `${kind}:${err.message}`;
    if (reported.size >= 5 || reported.has(key)) return;
    reported.add(key);
    const body = JSON.stringify({ kind, message: err.message, stack: err.stack || "", path: window.location.pathname });
    if (!navigator.sendBeacon?.("/api/meet/client-error", new Blob([body], { type: "application/json" }))) {
      fetch("/api/meet/client-error", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
    }
  } catch { /* never let reporting break anything */ }
}

/** The meeting this phone was last in, if it's recent (so a reload can rejoin by itself). */
export function lastCall(): { id: string; title: string; at: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) || "null");
    return v && typeof v.id === "string" && Date.now() - Number(v.at) < REJOIN_WITHIN_MS ? v : null;
  } catch { return null; }
}
function remember(a: ActiveCall | null) {
  try {
    if (a) localStorage.setItem(STORE, JSON.stringify({ id: a.id, title: a.title, at: Date.now() }));
    else localStorage.removeItem(STORE);
  } catch { /* private mode */ }
}

/**
 * Speaker on or off for this device only. Phones in the same room echo: one phone's speaker
 * plays a voice into another phone's microphone, which sends it round again. With the
 * speaker off on all but one phone in the room, there's nothing to loop. Remembered for the
 * call, so a phone that rejoins keeps its choice.
 */
function useSpeaker(id: string) {
  const key = `meet-speaker-${id}`;
  const [on, setOn] = useState(true);
  useEffect(() => { try { setOn(sessionStorage.getItem(key) !== "off"); } catch { /* private mode */ } }, [key]);
  const toggle = useCallback(() => setOn((v) => { try { sessionStorage.setItem(key, v ? "off" : "on"); } catch { /* private mode */ } return !v; }), [key]);
  return { on, toggle };
}

/**
 * Plays one person's sound. Phones (iPhones especially) can refuse to start sound that wasn't
 * started by a tap; when that happens, onBlocked shows a "Tap to hear the call" button.
 */
function Sound({ stream, muted, peerId, onBlocked }: { stream: MediaStream | null; muted: boolean; peerId: string; onBlocked: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return;
    const start = () => el.play().catch((e) => { if (e?.name === "NotAllowedError") onBlocked(); });
    if (el.srcObject !== stream) el.srcObject = stream;
    start();
    // Their microphone or camera can arrive a moment later: make sure it's still playing.
    stream.addEventListener("addtrack", start);
    return () => stream.removeEventListener("addtrack", start);
  }, [stream, onBlocked]);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  return <audio ref={ref} data-peer={peerId} data-call-sound="" autoPlay playsInline muted={muted} />;
}

/** One tap starts every blocked sound in the call. */
export function playAllSound(): Promise<boolean> {
  const els = Array.from(document.querySelectorAll("audio[data-call-sound]")) as HTMLAudioElement[];
  return Promise.all(els.map((el) => el.play().then(() => true).catch(() => false))).then((r) => r.every(Boolean));
}

type Value = {
  active: ActiveCall | null;
  call: Call;
  /** The call screen says which meeting it's showing (and who this is). */
  open: (a: ActiveCall) => void;
  speaker: { on: boolean; toggle: () => void };
  soundBlocked: boolean;
  unblockSound: () => void;
};
const Ctx = createContext<Value | null>(null);

export function useActiveCall(): Value {
  const v = useContext(Ctx);
  if (!v) throw new Error("useActiveCall needs CallProvider");
  return v;
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return `${h ? `${String(h).padStart(2, "0")}:` : ""}${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`;
};

export function CallProvider({ children }: { children: ReactNode }) {
  const [active, setActive] = useState<ActiveCall | null>(null);
  const call = useCall(active?.id || "none", active?.me || { id: 0, name: "" }, { record: !!active?.record });
  const speaker = useSpeaker(active?.id || "none");
  const [soundBlocked, setSoundBlocked] = useState(false);
  const onBlocked = useCallback(() => setSoundBlocked(true), []);
  const unblockSound = useCallback(() => { playAllSound().then((ok) => ok && setSoundBlocked(false)); }, []);
  const router = useRouter();
  const pathname = usePathname() || "";
  const inCall = call.status === "in";

  const inCallRef = useRef(false);
  inCallRef.current = inCall;
  const open = useCallback((a: ActiveCall) => {
    setActive((cur) => {
      if (cur && cur.id === a.id && cur.me.id === a.me.id && cur.record === a.record && cur.title === a.title) return cur;
      // Another call is still on: it can't be switched underneath the person.
      if (cur && cur.id !== a.id && inCallRef.current) return cur;
      return a;
    });
  }, []);

  // Remember the call while it's on (so a reload can rejoin); forget it once left or ended.
  useEffect(() => {
    if (!active) return;
    if (inCall) {
      remember(active);
      const t = setInterval(() => remember(active), 20_000);
      return () => clearInterval(t);
    }
    if (call.status === "ended") remember(null);
  }, [inCall, call.status, active]);

  // While in a call, links inside the meetings app change page without reloading it.
  useEffect(() => {
    if (!inCall) return;
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || !(url.pathname === "/meet" || url.pathname.startsWith("/meet/"))) return;
      e.preventDefault();
      router.push(url.pathname + url.search + url.hash);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [inCall, router]);

  // Errors anywhere in the app are reported (not shown), so blank screens can be traced.
  useEffect(() => {
    const onError = (e: ErrorEvent) => {
      // Browser noise and other sites' scripts (extensions) aren't ours.
      if (!e.message || /ResizeObserver|Script error/i.test(e.message)) return;
      reportError("error", e.error || e.message);
    };
    const onRejection = (e: PromiseRejectionEvent) => {
      const r = e.reason;
      // Aborted requests (leaving a page mid-load) are normal.
      if (r?.name === "AbortError") return;
      reportError("promise", r);
    };
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => { window.removeEventListener("error", onError); window.removeEventListener("unhandledrejection", onRejection); };
  }, []);

  // Closing the tab or the app still asks "leave the call?" on computers.
  useEffect(() => {
    if (!inCall) return;
    const warn = (e: BeforeUnloadEvent) => { if (window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [inCall]);

  const onCallPage = !!active && pathname === `/meet/call/${active.id}`;
  const [rejoin, setRejoin] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => { if (!inCall) setRejoin(lastCall()); else setRejoin(null); }, [inCall, pathname]);

  const value: Value = { active, call, open, speaker, soundBlocked, unblockSound };
  return (
    <Ctx.Provider value={value}>
      {children}
      {call.peers.map((p) => <Sound key={p.peerId} peerId={p.peerId} stream={p.stream} muted={!speaker.on} onBlocked={onBlocked} />)}
      {inCall && active && !onCallPage && <InCallBar call={call} title={active.title} onReturn={() => router.push(`/meet/call/${active.id}`)} soundBlocked={soundBlocked} unblock={unblockSound} />}
      {!inCall && rejoin && !pathname.startsWith(`/meet/call/${rejoin.id}`) && (
        <Bar>
          <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>You were in {rejoin.title || "a call"}</span>
          <button onClick={() => router.push(`/meet/call/${rejoin.id}`)} style={barBtn(true)}>Rejoin</button>
          <button aria-label="Dismiss" onClick={() => { remember(null); setRejoin(null); }} style={{ ...barBtn(false), width: 40, padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}><Icon name="close" size={20} /></button>
        </Bar>
      )}
    </Ctx.Provider>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <div role="status" style={{ position: "fixed", zIndex: 900, left: "50%", transform: "translateX(-50%)", top: "calc(env(safe-area-inset-top) + 8px)", width: "min(406px, calc(100vw - 24px))", boxSizing: "border-box", height: 52, padding: "0 6px 0 16px", borderRadius: 26, background: "#141414", color: "#ffffff", display: "flex", alignItems: "center", gap: 8, fontFamily: "var(--font-outfit), system-ui, sans-serif", fontSize: 14 }}>
      <IconFont />
      {/* Move the page down while the bar shows, so it never sits on top of anything. */}
      <style dangerouslySetInnerHTML={{ __html: "body{padding-top:60px}" }} />
      {children}
    </div>
  );
}
const barBtn = (primary: boolean) => ({ height: 40, padding: primary ? "0 16px" : "0 12px", border: 0, borderRadius: 20, background: primary ? "#22c55e" : "#262626", color: primary ? "#052e16" : "#ffffff", fontSize: 14, fontWeight: 600, fontFamily: "inherit", cursor: "pointer", flex: "none" as const });

function InCallBar({ call, title, onReturn, soundBlocked, unblock }: { call: Call; title: string; onReturn: () => void; soundBlocked: boolean; unblock: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  return (
    <Bar>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: 4, background: "#22c55e", flex: "none" }} />
      <button onClick={onReturn} style={{ flex: 1, minWidth: 0, height: 40, border: 0, padding: 0, background: "transparent", color: "#ffffff", fontSize: 14, fontFamily: "inherit", textAlign: "left", cursor: "pointer", display: "flex", alignItems: "center", gap: 6, overflow: "hidden" }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title || "Call"}</span>
        <span style={{ color: "#a3a3a3", fontVariantNumeric: "tabular-nums", flex: "none" }}>{call.joinedAt ? clock(now - call.joinedAt) : ""}</span>
      </button>
      {soundBlocked ? (
        <button onClick={unblock} style={barBtn(false)}>Tap to hear</button>
      ) : (
        <button aria-label={call.mic ? "Mute microphone" : "Unmute microphone"} aria-pressed={!call.mic} onClick={call.toggleMic} style={{ ...barBtn(false), width: 40, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", color: call.mic ? "#ffffff" : "#fca5a5" }}><Icon name={call.mic ? "mic" : "mic_off"} size={20} fill={call.mic} /></button>
      )}
      <button onClick={onReturn} style={barBtn(true)}>Back to call</button>
    </Bar>
  );
}
