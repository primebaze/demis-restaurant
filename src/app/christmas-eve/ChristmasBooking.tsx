"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { HEARD_FROM_OPTIONS } from "@/lib/heard-from";

type BranchOption = { branch: string; name: string; address: string; spotsLeft: number | null; soldOut: boolean };
type NightOption = { date: string; prettyDate: string; soldOut: boolean; branches: BranchOption[] };
type Avail = {
  datesLabel?: string; price: number; minParty?: number; maxParty?: number;
  arrivalSlots?: string[]; nights?: NightOption[]; allSoldOut?: boolean;
  /** False when an admin has switched Christmas Eve bookings off, or every night has passed. */
  bookingsOpen?: boolean;
  over?: boolean;
};
type Result = {
  prettyDate: string; branchName: string; address: string; partySize: number; arrivalTime: string; pricePerHead: number;
};

// Fallback only; the server sends the real list (ARRIVAL_SLOTS in src/lib/christmas-eve.ts).
const ARRIVAL_SLOTS = ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"];
const PHONES: Record<string, string> = { cricklewood: "020 3904 6977", streatham: "020 8213 6357" };
const DEFAULT_BRANCHES: BranchOption[] = [
  { branch: "cricklewood", name: "Cricklewood", address: "", spotsLeft: null, soldOut: false },
  { branch: "streatham", name: "Streatham Hill", address: "", spotsLeft: null, soldOut: false },
];

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
};

export function ChristmasBooking() {
  const [avail, setAvail] = useState<Avail | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [partySize, setPartySize] = useState(2);
  const [arrivalTime, setArrivalTime] = useState("");
  const [heardFrom, setHeardFrom] = useState(""); // optional, for analytics
  const [date, setDate] = useState("");
  const [branch, setBranch] = useState("");
  const [website, setWebsite] = useState(""); // honeypot
  // "popup" when they came from the website pop-up (?src=popup), so admin can count what it brings in.
  const [source, setSource] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("src") === "popup") setSource("popup");
  }, []);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Cloudflare Turnstile (only when configured)
  const [token, setToken] = useState("");
  const widgetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || result) return; // widget only shows on the form view
    const w = window as unknown as { turnstile?: TurnstileApi };
    const render = () => {
      if (!widgetRef.current || !w.turnstile) return;
      widgetRef.current.innerHTML = "";
      setToken("");
      w.turnstile.render(widgetRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: "dark",
        callback: (t: string) => setToken(t),
        "expired-callback": () => setToken(""),
        "error-callback": () => setToken(""),
      });
    };
    if (w.turnstile) { render(); return; }
    let s = document.getElementById("cf-turnstile-script") as HTMLScriptElement | null;
    if (!s) {
      s = document.createElement("script");
      s.id = "cf-turnstile-script";
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true; s.defer = true;
      document.head.appendChild(s);
    }
    s.addEventListener("load", render);
    return () => s?.removeEventListener("load", render);
  }, [result]);

  useEffect(() => {
    if (result) cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [result]);

  const loadAvail = useCallback(async () => {
    try {
      const res = await fetch("/api/christmas-eve");
      const d: Avail = await res.json();
      setAvail(d);
      // Guests choose the night and the branch themselves; only when one night is left is it picked for them.
      const open = (d.nights || []).filter((n) => !n.soldOut);
      if (open.length === 1) setDate((cur) => cur || open[0].date);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => { loadAvail(); }, [loadAvail]);

  function validate(): string | null {
    if (!date) return "Please choose a night";
    if (!branch) return "Please choose Cricklewood or Streatham Hill";
    if (night?.branches.find((b) => b.branch === branch)?.soldOut) return "That branch is fully booked that night, please pick another";
    if (!name.trim()) return "Please enter your name";
    if (!phone.trim()) return "Please enter your phone number";
    if ((phone.match(/\d/g) || []).length < 7) return "Please enter a valid phone number";
    if (!email.trim()) return "Please enter your email";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return "Please enter a valid email";
    if (!arrivalTime) return "Please choose what time you'll arrive";
    if (TURNSTILE_SITE_KEY && !token) return "Please complete the verification below";
    return null;
  }

  async function reserve() {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch("/api/christmas-eve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone, partySize, arrivalTime, heardFrom, source, date, branch, website, turnstileToken: token }),
      });
      const d = await res.json();
      if (!res.ok) {
        setError(d.error || "Could not book");
        (window as unknown as { turnstile?: TurnstileApi }).turnstile?.reset();
        setToken("");
        return;
      }
      setResult(d);
      loadAvail(); // refresh remaining spaces / sold-out state
    } finally {
      setSubmitting(false);
    }
  }

  const nights = avail?.nights ?? [];
  const night = nights.find((n) => n.date === date) ?? null;
  const branchOptions = night?.branches ?? DEFAULT_BRANCHES;
  const selected = branchOptions.find((b) => b.branch === branch) ?? null;
  const allSoldOut = !!avail?.allSoldOut;
  const phone0 = PHONES[branch] || PHONES.cricklewood;
  const minParty = avail?.minParty ?? 2;
  const maxParty = avail?.maxParty ?? 15;

  const inputCls =
    "w-full px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl text-white placeholder-stone-500 focus:outline-none focus:border-gold-300/60 transition";

  // Confirmation
  if (result) {
    return (
      // Flat card, same surface as the rest of the page: no tinted gradient or glow.
      <div ref={cardRef} className="scroll-mt-28 rounded-3xl border border-white/[0.08] bg-ink-950 p-7 sm:p-8">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-300">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-5 w-5 text-ink-900" aria-hidden><path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <p className="text-2xl font-semibold text-white font-[family-name:var(--font-display)]">Table confirmed</p>
        </div>

        <dl className="mt-6 divide-y divide-white/[0.06] border-y border-white/[0.06] text-sm">
          {[
            ["Night", result.prettyDate],
            ["Where", result.branchName],
            ["Table", `Party of ${result.partySize}, arriving ${result.arrivalTime}`],
            ["Price", `£${result.pricePerHead} per person`],
          ].map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 py-3">
              <dt className="text-stone-500">{k}</dt>
              <dd className="text-right text-white">{v}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-4 text-[13px] leading-relaxed text-stone-400">
          Pay on the night, at {result.address}.
        </p>
        <p className="mt-1 text-[13px] text-stone-500">A confirmation is on its way to your inbox.</p>
        <button
          onClick={() => { setResult(null); setName(""); setEmail(""); setPhone(""); setPartySize(2); setArrivalTime(""); setHeardFrom(""); setBranch(""); setDate(""); }}
          className="mt-6 w-full rounded-xl border border-white/15 px-4 py-3 text-sm font-semibold text-white transition hover:border-white/30"
        >
          Book another table
        </button>
      </div>
    );
  }

  // Bookings switched off in admin, or the night has passed: no form, just say so.
  if (avail?.bookingsOpen === false) {
    return (
      <div className="relative rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.05] to-transparent p-6 shadow-[0_24px_70px_-30px_rgba(0,0,0,0.9)]">
        <div className="absolute top-0 left-7 h-px w-12 bg-gradient-to-r from-gold-300/60 to-transparent" />
        <p className="text-[11px] uppercase tracking-[0.2em] text-gold-300/70 mb-4">Reserve your table</p>
        <div className="px-4 py-5 rounded-xl border border-red-500/30 bg-red-500/[0.07] text-center">
          <p className="text-base font-semibold text-red-300">{avail.over ? "Christmas Eve Set Menu bookings have closed" : "Bookings closed"}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative rounded-3xl border border-white/[0.08] bg-gradient-to-b from-white/[0.05] to-transparent p-6 shadow-[0_24px_70px_-30px_rgba(0,0,0,0.9)]">
      <div className="absolute top-0 left-7 h-px w-12 bg-gradient-to-r from-gold-300/60 to-transparent" />

      <div className="pb-4 mb-4 border-b border-white/[0.08]">
        <p className="text-[11px] uppercase tracking-[0.2em] text-gold-300/70 mb-1">Reserve your table</p>
        <p className="text-lg font-semibold text-white">{night?.prettyDate || avail?.datesLabel || "23 & 24 December"}</p>
        <p className="text-[13px] text-stone-500 mt-0.5">
          £{avail?.price ?? 30} per person{selected ? ` · ${selected.name}` : ""}
        </p>
        <p className="text-[12px] text-stone-500 mt-2">This booking is for the Christmas Eve Set Menu.</p>
      </div>

      {allSoldOut && (
        <div className="mb-4 px-4 py-3 rounded-xl border border-red-500/30 bg-red-500/[0.07] text-center">
          <p className="text-sm font-semibold text-red-300">Fully booked</p>
        </div>
      )}

      <div className="space-y-2.5">
        {nights.length > 0 && (
          <div className="px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl">
            <span className="block mb-2.5 text-sm text-stone-400">Which night?</span>
            <div className={`grid gap-2 ${nights.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
              {nights.map((n) => {
                const on = date === n.date;
                const [weekday, ...rest] = n.prettyDate.split(" ");
                return (
                  <button
                    key={n.date}
                    type="button"
                    disabled={n.soldOut}
                    aria-pressed={on}
                    onClick={() => { setDate(n.date); setError(""); }}
                    className={`px-3 py-2 rounded-lg text-[13px] font-semibold border transition leading-tight ${
                      n.soldOut
                        ? "border-white/[0.06] text-stone-600 cursor-not-allowed"
                        : on
                          ? "bg-gold-300 text-black border-gold-300"
                          : "bg-transparent text-stone-300 border-white/15 hover:border-white/30"
                    }`}
                  >
                    <span className={n.soldOut ? "line-through" : ""}>{rest.join(" ")}</span>
                    {n.soldOut ? (
                      <span className="block mt-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">Sold out</span>
                    ) : (
                      <span className={`block mt-0.5 text-[11px] font-medium ${on ? "text-black/60" : "text-stone-500"}`}>{weekday}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl">
          <span className="block mb-2.5 text-sm text-stone-400">Which branch?</span>
          <div className="grid grid-cols-2 gap-2">
            {branchOptions.map((b) => {
              const on = branch === b.branch;
              const low = !b.soldOut && b.spotsLeft !== null && b.spotsLeft <= 10;
              return (
                <button
                  key={b.branch}
                  type="button"
                  disabled={b.soldOut}
                  aria-pressed={on}
                  onClick={() => { setBranch(b.branch); setError(""); }}
                  className={`px-3 py-2 rounded-lg text-[13px] font-semibold border transition leading-tight ${
                    b.soldOut
                      ? "border-white/[0.06] text-stone-600 cursor-not-allowed"
                      : on
                        ? "bg-gold-300 text-black border-gold-300"
                        : "bg-transparent text-stone-300 border-white/15 hover:border-white/30"
                  }`}
                >
                  <span className={b.soldOut ? "line-through" : ""}>{b.name}</span>
                  {b.soldOut ? (
                    <span className="block mt-0.5 text-[10px] font-bold uppercase tracking-wider text-red-400">Sold out</span>
                  ) : low ? (
                    <span className={`block mt-0.5 text-[10px] font-medium ${on ? "text-black/60" : "text-gold-300"}`}>{b.spotsLeft} left</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          {selected?.address && <p className="mt-2 text-xs text-stone-500">{selected.address}</p>}
        </div>
        <input
          type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)}
          tabIndex={-1} autoComplete="off" aria-hidden="true"
          className="absolute left-[-9999px] w-px h-px opacity-0"
        />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" autoComplete="name" className={inputCls} />
        <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" autoComplete="tel" className={inputCls} />
        <input type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" autoComplete="email" className={inputCls} />

        <div className="flex items-center justify-between px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl">
          <span className="text-sm text-stone-400">How many of you?</span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setPartySize((p) => Math.max(minParty, p - 1))} disabled={partySize <= minParty} className="w-9 h-9 rounded-full border border-white/15 text-white text-lg leading-none hover:bg-white/5 transition disabled:opacity-30">−</button>
            <span className="w-6 text-center text-white font-semibold tabular-nums">{partySize}</span>
            <button type="button" onClick={() => setPartySize((p) => Math.min(maxParty, p + 1))} disabled={partySize >= maxParty} className="w-9 h-9 rounded-full border border-white/15 text-white text-lg leading-none hover:bg-white/5 transition disabled:opacity-30">+</button>
          </div>
        </div>
        {partySize >= maxParty && (
          <p className="-mt-1 px-1 text-xs text-stone-400">
            For groups larger than {maxParty}, please call us on{" "}
            <a href={`tel:${phone0.replace(/\s+/g, "")}`} className="text-gold-300 underline underline-offset-2">{phone0}</a>.
          </p>
        )}

        <div className="px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl">
          <span className="block mb-2.5 text-sm text-stone-400">What time will you arrive?</span>
          <div className="grid grid-cols-4 gap-2">
            {(avail?.arrivalSlots || ARRIVAL_SLOTS).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setArrivalTime(t)}
                className={`py-2 rounded-lg text-[13px] font-semibold tabular-nums transition border ${
                  arrivalTime === t
                    ? "bg-gold-300 text-black border-gold-300"
                    : "bg-transparent text-stone-300 border-white/15 hover:border-white/30"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="px-4 py-3 bg-black/40 border border-white/[0.09] rounded-xl">
          <span className="block mb-2.5 text-sm text-stone-400">
            Where did you hear about us? <span className="text-stone-600">(optional)</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            {HEARD_FROM_OPTIONS.map((o) => (
              <button
                key={o.key}
                type="button"
                aria-pressed={heardFrom === o.key}
                onClick={() => setHeardFrom((cur) => (cur === o.key ? "" : o.key))}
                className={`py-2 rounded-lg text-[13px] font-semibold transition border ${
                  heardFrom === o.key
                    ? "bg-gold-300 text-black border-gold-300"
                    : "bg-transparent text-stone-300 border-white/15 hover:border-white/30"
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        {TURNSTILE_SITE_KEY && <div ref={widgetRef} className="flex justify-center pt-1" />}

        {error && <p className="text-sm text-red-400">{error}</p>}

        <button
          onClick={reserve}
          disabled={submitting || allSoldOut}
          className="w-full px-4 py-3.5 mt-1 bg-gold-300 text-black font-semibold rounded-xl hover:bg-gold-400 transition disabled:opacity-50"
        >
          {submitting ? "Reserving…" : allSoldOut ? "Sold out" : "Reserve my table"}
        </button>
        <p className="text-xs text-stone-500 text-center">Free to reserve, pay at the door.</p>
      </div>
    </div>
  );
}
