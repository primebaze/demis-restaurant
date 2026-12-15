"use client";

/*
 * Screens that refresh on a timer only do so while someone is looking: the page is on screen
 * and was touched (mouse, keys, scroll, tap) in the last 5 minutes. A computer left open on
 * Home all night then costs nothing. The first touch after a quiet spell refreshes at once.
 */
const IDLE_MS = 5 * 60_000;
let last = Date.now();
let wired = false;
const wakers = new Set<() => void>();

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  const mark = () => {
    const wasIdle = Date.now() - last > IDLE_MS;
    last = Date.now();
    if (wasIdle) wakers.forEach((f) => f());
  };
  for (const e of ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "scroll"]) {
    window.addEventListener(e, mark, { passive: true, capture: true });
  }
}

/** True when the page is on screen and someone touched it in the last 5 minutes. */
export function looking(): boolean {
  wire();
  return typeof document !== "undefined" && document.visibilityState === "visible" && Date.now() - last < IDLE_MS;
}

/** Run `f` when someone touches the page again after a quiet spell. Returns a clean-up. */
export function onWake(f: () => void): () => void {
  wire();
  wakers.add(f);
  return () => { wakers.delete(f); };
}
