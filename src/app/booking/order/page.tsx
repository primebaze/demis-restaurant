"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { PREORDER_MENU, MAX_QTY, MAX_NOTE, formatPounds, type PreOrderLine } from "@/lib/preorder";

type BookingInfo = {
  confirmationCode: string;
  guestName: string;
  location: string;
  date: string;
  time: string;
  partySize: number;
  status: string;
  preOrder: PreOrderLine[];
  preOrderNote: string;
  preOrderAt: string | null;
  canOrder: boolean;
  closesAt: string;
};

type Picked = Record<string, { qty: number; note: string }>;

const PRICE = new Map(PREORDER_MENU.flatMap((g) => g.dishes.map((d) => [d.name, d.pricePence] as const)));

function longDate(d: string) {
  return new Date(d + "T12:00:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

/** "Thursday at 16:00" (London). */
function closesLabel(iso: string) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "long" });
  const time = d.toLocaleTimeString("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${day} at ${time}`;
}

function OrderContent() {
  const sp = useSearchParams();
  const code = sp.get("code") || "";
  const token = sp.get("token") || "";

  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [picked, setPicked] = useState<Picked>({});
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  const apply = useCallback((b: BookingInfo) => {
    setBooking(b);
    const p: Picked = {};
    for (const l of b.preOrder) p[l.name] = { qty: l.qty, note: l.note };
    setPicked(p);
    setNote(b.preOrderNote || "");
  }, []);

  useEffect(() => {
    if (!code || !token) {
      setError("This link isn't complete. Please use the link from your email.");
      setLoading(false);
      return;
    }
    fetch(`/api/bookings/${encodeURIComponent(code)}/preorder?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Booking not found.");
        apply(d.booking);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [code, token, apply]);

  const lines = useMemo(() => Object.entries(picked).filter(([, v]) => v.qty > 0), [picked]);
  const count = lines.reduce((n, [, v]) => n + v.qty, 0);
  const total = lines.reduce((n, [name, v]) => n + (PRICE.get(name) || 0) * v.qty, 0);

  function setQty(name: string, qty: number) {
    setSaved(false);
    setPicked((p) => ({ ...p, [name]: { qty: Math.max(0, Math.min(MAX_QTY, qty)), note: p[name]?.note || "" } }));
  }
  function setLineNote(name: string, v: string) {
    setSaved(false);
    setPicked((p) => ({ ...p, [name]: { qty: p[name]?.qty || 0, note: v.slice(0, MAX_NOTE) } }));
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/bookings/${encodeURIComponent(code)}/preorder`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, note, lines: lines.map(([name, v]) => ({ name, qty: v.qty, note: v.note })) }),
      });
      const d = await res.json();
      if (d.booking) apply(d.booking);
      if (!res.ok) throw new Error(d.error || "Couldn't save your order. Please try again.");
      setSaved(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save your order.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="py-12 text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-gold-300/30 border-t-gold-300" />
        <p className="mt-4 text-sm text-stone-500">Loading your booking...</p>
      </div>
    );
  }
  if (!booking) {
    return (
      <div className="py-12 text-center">
        <p className="text-sm text-red-400">{error}</p>
        <Link href="/menu" className="mt-4 inline-block text-sm text-gold-300 hover:underline">See the menu</Link>
      </div>
    );
  }

  const hasSaved = booking.preOrder.length > 0;

  return (
    <div>
      {/* Booking */}
      <div className="rounded-2xl bg-ink-700 p-5">
        <p className="text-xs uppercase tracking-wider text-stone-500">Your table</p>
        <p className="mt-1 text-sm font-semibold text-white">
          {longDate(booking.date)}, {booking.time}
        </p>
        <p className="text-xs text-stone-400">
          Demi&rsquo;s {booking.location} &middot; {booking.partySize} {booking.partySize === 1 ? "guest" : "guests"} &middot; {booking.confirmationCode}
        </p>
      </div>

      {saved && (
        <div className="mt-4 rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-4 text-sm text-emerald-300">
          {lines.length ? "Your order is saved. We've emailed you a copy. You pay on the day." : "Your order has been removed."}
        </div>
      )}
      {error && <div className="mt-4 rounded-xl border border-red-800/30 bg-red-900/20 p-3 text-sm text-red-300">{error}</div>}

      {!booking.canOrder ? (
        <div className="mt-6">
          <p className="text-sm text-stone-300">
            {hasSaved ? "Food orders for this booking have closed. Here's what you ordered:" : "Food orders for this booking have closed. You can order when you arrive."}
          </p>
          {hasSaved && (
            <ul className="mt-3 divide-y divide-white/[0.06] rounded-2xl bg-ink-700 px-5">
              {booking.preOrder.map((l) => (
                <li key={l.name} className="flex justify-between gap-3 py-3 text-sm">
                  <span className="text-stone-200">
                    {l.qty} × {l.name}
                    {l.note && <span className="block text-xs text-stone-500">{l.note}</span>}
                  </span>
                  <span className="text-gold-300">{formatPounds(l.pricePence * l.qty)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <p className="mt-6 text-sm leading-relaxed text-stone-300">
            Pick what you&rsquo;d like and we&rsquo;ll have it ready for your table. You pay on the day. You can change your order until{" "}
            <span className="text-white">{closesLabel(booking.closesAt)}</span>.
          </p>

          {PREORDER_MENU.map((g) => (
            <section key={g.title} className="mt-8">
              <h2 className="text-lg font-bold text-white">{g.title}</h2>
              {g.choiceHint && <p className="mt-1 text-xs leading-relaxed text-stone-500">Your choice of: {g.choiceHint}</p>}
              <ul className="mt-3 divide-y divide-white/[0.06] rounded-2xl bg-ink-700">
                {g.dishes.map((d) => {
                  const p = picked[d.name];
                  const qty = p?.qty || 0;
                  return (
                    <li key={d.name} className="px-4 py-3.5 sm:px-5">
                      <div className="flex items-start gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-white">
                            {d.name}
                            {d.v && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">V</span>}
                            {d.spicy && <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider text-red-400">Spicy</span>}
                          </p>
                          <p className="mt-0.5 text-xs leading-relaxed text-stone-500">{d.desc}</p>
                          <p className="mt-1 text-sm text-gold-300">{formatPounds(d.pricePence)}</p>
                        </div>
                        {qty === 0 ? (
                          <button
                            type="button"
                            onClick={() => setQty(d.name, 1)}
                            className="shrink-0 rounded-full border border-gold-300/40 px-4 py-1.5 text-sm font-semibold text-gold-300 transition hover:bg-gold-300/10"
                          >
                            Add
                          </button>
                        ) : (
                          <div className="flex shrink-0 items-center gap-2">
                            <button type="button" aria-label={`One less ${d.name}`} onClick={() => setQty(d.name, qty - 1)} className="h-8 w-8 rounded-full bg-white/[0.06] text-lg leading-none text-white hover:bg-white/10">
                              &minus;
                            </button>
                            <span className="w-5 text-center text-sm font-semibold text-white" aria-live="polite">{qty}</span>
                            <button type="button" aria-label={`One more ${d.name}`} onClick={() => setQty(d.name, qty + 1)} disabled={qty >= MAX_QTY} className="h-8 w-8 rounded-full bg-white/[0.06] text-lg leading-none text-white hover:bg-white/10 disabled:opacity-40">
                              +
                            </button>
                          </div>
                        )}
                      </div>
                      {qty > 0 && (
                        <input
                          type="text"
                          value={p?.note || ""}
                          onChange={(e) => setLineNote(d.name, e.target.value)}
                          maxLength={MAX_NOTE}
                          aria-label={`Note for ${d.name}`}
                          placeholder={g.choiceHint ? "Your choice (for example: Chicken)" : "Anything we should know? (optional)"}
                          className="mt-2.5 w-full rounded-xl border border-white/10 bg-ink-800 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-gold-300/50 focus:outline-none"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          <label className="mt-8 block">
            <span className="text-sm font-semibold text-white">Anything else?</span>
            <span className="mt-0.5 block text-xs text-stone-500">Allergies, spice level, or when you&rsquo;d like the food to come out.</span>
            <textarea
              value={note}
              onChange={(e) => { setNote(e.target.value.slice(0, MAX_NOTE * 3)); setSaved(false); }}
              rows={3}
              className="mt-2 w-full rounded-xl border border-white/10 bg-ink-700 px-3.5 py-2.5 text-sm text-white placeholder:text-stone-600 focus:border-gold-300/50 focus:outline-none"
            />
          </label>

          {/* Sticky bar */}
          {/* Sits above the floating MENU button on phones and tablets (fixed bottom-6, 52px tall). */}
          <div className="sticky bottom-[88px] z-10 lg:bottom-4 mt-6 flex items-center gap-3 rounded-2xl border border-white/10 bg-ink-900/95 p-3 pl-5 backdrop-blur">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white">{count ? `${count} ${count === 1 ? "dish" : "dishes"} · ${formatPounds(total)}` : "Nothing picked yet"}</p>
              <p className="text-xs text-stone-500">Pay on the day. Choice extras added at the table.</p>
            </div>
            <button
              type="button"
              onClick={save}
              disabled={saving || (!count && !hasSaved)}
              className="shrink-0 rounded-full bg-gold-300 px-5 py-2.5 text-sm font-semibold text-ink-900 transition hover:bg-gold-200 disabled:opacity-40"
            >
              {saving ? "Saving..." : !count && hasSaved ? "Remove order" : hasSaved ? "Update order" : "Send order"}
            </button>
          </div>
        </>
      )}

      <p className="mt-8 text-center text-xs text-stone-500">
        Questions? Reply to your email or call{" "}
        <a href="tel:02039046977" className="text-gold-300 hover:underline">020 3904 6977</a>.{" "}
        <Link href="/menu" className="text-gold-300 hover:underline">Full menu</Link>
      </p>
    </div>
  );
}

export default function PreOrderPage() {
  return (
    <>
      <section className="pb-10 pt-20 sm:pb-14 sm:pt-28">
        <div className="mx-auto max-w-2xl px-6 text-center lg:max-w-3xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.3em] text-gold-300">Your booking</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl lg:text-5xl">Order your food</h1>
        </div>
      </section>
      <section className="pb-20 sm:pb-28">
        <div className="mx-auto max-w-lg px-4 sm:px-6 md:max-w-xl lg:max-w-2xl">
          <div className="rounded-3xl bg-ink-800 p-6 sm:p-8">
            <Suspense fallback={<div className="py-12 text-center"><div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-gold-300/30 border-t-gold-300" /></div>}>
              <OrderContent />
            </Suspense>
          </div>
        </div>
      </section>
    </>
  );
}
