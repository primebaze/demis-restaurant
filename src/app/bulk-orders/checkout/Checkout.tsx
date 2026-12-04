"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronRight, Clock, MapPin, NotebookText, Store, User } from "lucide-react";
import { BasketPanel } from "../BasketPanel";
import { Panel, goldBtn, inputCls, labelCls, money, useBasket, type ShopData } from "../shared";

const FORM_KEY = "demis-bulk-checkout";
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
type TurnstileApi = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void };

type Form = {
  fulfilment: "delivery" | "collection";
  branch: string;
  postcode: string;
  address: string;
  deliveryNotes: string;
  date: string;
  windowStart: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
};
type Quote = { postcode: string; outcode: string; miles: number; branchName: string; feePence: number };
type PanelName = "" | "address" | "pickup" | "time" | "details" | "note" | "basket";

const EMPTY: Form = { fulfilment: "delivery", branch: "", postcode: "", address: "", deliveryNotes: "", date: "", windowStart: "", name: "", phone: "", email: "", notes: "" };

function loadForm(): Partial<Form> {
  try {
    return JSON.parse(localStorage.getItem(FORM_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export function Checkout({ data, cancelled }: { data: ShopData; cancelled: boolean }) {
  const { setQty, lines, count, subtotal, ready } = useBasket(data.packages);
  const [f, setF] = useState<Form>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [panel, setPanel] = useState<PanelName>("");
  const [panelError, setPanelError] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteError, setQuoteError] = useState("");
  const [checking, setChecking] = useState(false);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [draft, setDraft] = useState<Form>(EMPTY); // what's being typed in an open panel
  const [token, setToken] = useState("");
  const [checkFailed, setCheckFailed] = useState(false);
  const widgetRef = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string>("");

  const canDeliver = data.delivery.on;
  const canPickUp = data.pickup.length > 0;

  // Restore what was filled in before (this browser only).
  useEffect(() => {
    const saved = { ...EMPTY, ...loadForm() };
    if (!canDeliver) saved.fulfilment = "collection";
    if (!canPickUp) saved.fulfilment = "delivery";
    if (saved.branch && !data.pickup.some((p) => p.key === saved.branch)) saved.branch = "";
    setF(saved);
    setLoaded(true);
  }, [canDeliver, canPickUp, data.pickup]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(FORM_KEY, JSON.stringify(f));
    } catch {
      /* not remembered in private mode */
    }
  }, [f, loaded]);

  const basketPayload = useMemo(() => lines.map((l) => ({ packageId: l.id, qty: l.qty })), [lines]);

  const runQuote = useCallback(
    async (postcode: string): Promise<Quote | null> => {
      setChecking(true);
      setQuoteError("");
      setPanelError("");
      try {
        const res = await fetch("/api/bulk-orders/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postcode, basket: basketPayload }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.ok) {
          setQuote(null);
          setQuoteError(body.error || "We couldn't check that postcode. Please try again.");
          return null;
        }
        const q = { postcode: body.postcode, outcode: body.outcode, miles: body.miles, branchName: body.branchName, feePence: body.feePence };
        setQuote(q);
        return q;
      } catch {
        setQuoteError("We couldn't check that postcode. Please try again.");
        return null;
      } finally {
        setChecking(false);
      }
    },
    [basketPayload]
  );

  // Price delivery for a saved postcode, and again when the order changes (free delivery may apply).
  useEffect(() => {
    if (loaded && ready && f.fulfilment === "delivery" && f.postcode && lines.length) runQuote(f.postcode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, ready, f.fulfilment, f.postcode, subtotal]);

  // Cloudflare Turnstile, only when configured.
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !widgetRef.current) return;
    const w = window as unknown as { turnstile?: TurnstileApi };
    const render = () => {
      if (!widgetRef.current || !w.turnstile || widgetId.current) return;
      widgetId.current = w.turnstile.render(widgetRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: "dark",
        callback: (t: string) => { setToken(t); setCheckFailed(false); },
        "expired-callback": () => setToken(""),
        "error-callback": () => { setToken(""); setCheckFailed(true); },
      });
    };
    if (w.turnstile) return render();
    let s = document.getElementById("cf-turnstile-script") as HTMLScriptElement | null;
    if (!s) {
      s = document.createElement("script");
      s.id = "cf-turnstile-script";
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true;
      document.head.appendChild(s);
    }
    s.addEventListener("load", render);
  }, [ready, count]);

  const day = data.days.find((d) => d.date === f.date);
  const win = day?.windows.find((w) => w.start === f.windowStart);
  const timeOk = !!(day && win && win.available);
  const branch = data.pickup.find((p) => p.key === f.branch);
  const detailsOk = !!(f.name.trim() && (f.phone.match(/\d/g) || []).length >= 7 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()));
  const whereOk = f.fulfilment === "delivery" ? !!(f.address.trim() && quote && quote.postcode.replace(/\s/g, "") === f.postcode.toUpperCase().replace(/\s/g, "")) : !!branch;
  const deliveryPence = f.fulfilment === "delivery" && quote ? quote.feePence : 0;
  const total = subtotal + deliveryPence;
  const ordering = data.open && data.days.some((d) => d.available);

  const open = (p: PanelName) => {
    setDraft(f);
    setPanelError("");
    if (p === "address") setQuoteError("");
    setPanel(p);
  };
  const close = () => setPanel("");
  const save = (patch: Partial<Form>) => {
    setF((cur) => ({ ...cur, ...patch }));
    setPayError("");
    close();
  };

  async function pay() {
    setPayError("");
    if (!lines.length) return setPayError("Your order is empty.");
    if (!whereOk) {
      open(f.fulfilment === "delivery" ? "address" : "pickup");
      return setPanelError(f.fulfilment === "delivery" ? "Add your delivery address first." : "Choose a restaurant first.");
    }
    if (!timeOk) {
      open("time");
      return setPanelError(f.windowStart ? "That time is no longer available. Please pick another." : "Choose a day and time first.");
    }
    if (!detailsOk) {
      open("details");
      return setPanelError("Add your name, phone and email so we can reach you.");
    }
    if (TURNSTILE_SITE_KEY && !token) return setPayError(checkFailed ? "The security check didn’t go through. Tap Try again above, or call us on 020 3904 6977." : "Please tick the security check above the Pay button.");
    setPaying(true);
    try {
      const res = await fetch("/api/bulk-orders/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, branch: f.fulfilment === "collection" ? f.branch : "", basket: basketPayload, turnstileToken: token, website: (document.getElementById("bulk-website") as HTMLInputElement | null)?.value || "" }),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.url) {
        window.location.href = body.url;
        return;
      }
      setPayError(body.error || "Something went wrong. Please try again.");
      if (res.status === 409 && /time|full|hours/i.test(body.error || "")) open("time");
      (window as unknown as { turnstile?: TurnstileApi }).turnstile?.reset(widgetId.current || undefined);
      setToken("");
    } catch {
      setPayError("We couldn't reach the payment page. Please check your connection and try again.");
    }
    setPaying(false);
  }

  if (ready && loaded && !lines.length) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <h1 className="text-[28px] font-semibold tracking-[-0.025em]">Your order is empty</h1>
        <p className="mt-2 text-stone-400">Add a Christmas package to get started.</p>
        <Link href="/bulk-orders" className={`${goldBtn} mt-6 max-w-[260px]`}>See the packages</Link>
      </main>
    );
  }

  const whereRow =
    f.fulfilment === "delivery"
      ? { icon: <MapPin className="h-5 w-5" strokeWidth={1.8} />, label: "Deliver to", value: whereOk ? `${f.address}, ${quote?.postcode}` : "Add delivery address", todo: !whereOk, panel: "address" as PanelName }
      : { icon: <Store className="h-5 w-5" strokeWidth={1.8} />, label: "Pick up from", value: branch ? `${branch.name}, ${branch.address.replace(", London", "")}` : "Choose a restaurant", todo: !branch, panel: "pickup" as PanelName };

  const summary = (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-bold tracking-[-0.01em] md:text-xl">Your order</h2>
        <button type="button" onClick={() => setPanel("basket")} className="text-sm font-semibold text-gold-300">Edit</button>
      </div>
      <ul className="space-y-2 text-[15px]">
        {lines.map((l) => (
          <li key={l.id} className="flex justify-between gap-3">
            <span className="text-stone-300">{l.qty} &times; {l.name}</span>
            <span>{money(l.pricePence * l.qty)}</span>
          </li>
        ))}
      </ul>
      <div className="my-3.5 border-t border-white/[0.06]" />
      <div className="space-y-2 text-[15px]">
        <div className="flex justify-between"><span className="text-stone-300">Packages</span><span>{money(subtotal)}</span></div>
        {f.fulfilment === "delivery" ? (
          <div className="flex justify-between">
            <span className="text-stone-300">Delivery{quote ? ` (${quote.miles} miles)` : ""}</span>
            <span>{quote ? (quote.feePence ? money(quote.feePence) : "Free") : <span className="text-stone-500">Add address</span>}</span>
          </div>
        ) : (
          <div className="flex justify-between"><span className="text-stone-300">Pick up</span><span>Free</span></div>
        )}
      </div>
      <div className="mt-3 flex items-baseline justify-between">
        <span className="font-bold">Total</span>
        <span className="text-xl font-bold">{money(total)}</span>
      </div>
    </>
  );

  const payButton = (
    <button type="button" onClick={pay} disabled={paying || !ordering} className={goldBtn}>
      {paying ? "Opening secure payment…" : ordering ? `Pay ${money(total)}` : "Orders are closed"}
    </button>
  );

  return (
    <div className="pb-36 md:pb-16">
      <div className="sticky top-0 z-40 hidden bg-ink-900 md:block">
      <header className="mx-auto flex max-w-[1120px] items-center px-8 py-5">
        <Link href="/bulk-orders" className="inline-flex flex-1 items-center gap-1.5 text-sm text-stone-400 hover:text-white">
          <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.8} /> Packages
        </Link>
        <Link href="/" aria-label="Demi's home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Demi's Nigerian Restaurant" className="h-7 w-auto" />
        </Link>
        <span className="flex-1" />
      </header>
      </div>

      <main className="mx-auto max-w-[1120px] px-4 pt-3.5 md:px-8 md:pt-4">
        <div className="sticky top-0 z-30 -mx-4 flex items-center gap-2.5 bg-ink-900 px-4 py-2 md:static md:mx-0 md:px-0 md:py-0">
          <Link href="/bulk-orders" aria-label="Back to packages" className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-700 md:hidden">
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.8} />
          </Link>
          <h1 className="text-[26px] font-semibold tracking-[-0.025em] md:text-[40px]">Checkout</h1>
        </div>

        {cancelled && <p role="status" className="mt-4 rounded-2xl bg-ink-800 px-4 py-3 text-sm text-stone-300">Payment cancelled. Your order is still here when you&rsquo;re ready.</p>}
        {!ordering && <p role="status" className="mt-4 rounded-2xl bg-ink-800 px-4 py-3 text-sm text-stone-300">Christmas bulk orders are closed. Please call us on 020 3904 6977.</p>}

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-3 md:mt-6 md:grid-cols-[minmax(0,1fr)_400px] md:gap-6">
          <section aria-label="Delivery, time and your details" className="md:rounded-[20px] md:bg-ink-800 md:p-6">
            {canDeliver && canPickUp && (
              <div role="group" aria-label="Delivery or pick up" className="grid grid-cols-2 rounded-full bg-ink-700 p-1 md:max-w-[360px]">
                {(["delivery", "collection"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={f.fulfilment === v}
                    onClick={() => setF((c) => ({ ...c, fulfilment: v }))}
                    className={`h-10 rounded-full text-[15px] font-semibold transition ${f.fulfilment === v ? "bg-gold-300 text-ink-900" : "text-stone-300 hover:text-white"}`}
                  >
                    {v === "delivery" ? "Delivery" : "Pick up"}
                  </button>
                ))}
              </div>
            )}
            <div className="mt-3.5 rounded-[20px] bg-ink-800 px-4 py-0.5 md:mt-2.5 md:bg-transparent md:px-0">
              <Row icon={whereRow.icon} label={whereRow.label} value={whereRow.value} todo={whereRow.todo} onClick={() => open(whereRow.panel)} first />
              <Row icon={<Clock className="h-5 w-5" strokeWidth={1.8} />} label="Day and time" value={timeOk ? `${day!.short}, ${win!.label}` : "Choose a day and time"} todo={!timeOk} onClick={() => open("time")} />
              <Row icon={<User className="h-5 w-5" strokeWidth={1.8} />} label="Your details" value={detailsOk ? `${f.name} · ${f.phone}` : "Add name, phone and email"} todo={!detailsOk} onClick={() => open("details")} />
              <Row icon={<NotebookText className="h-5 w-5" strokeWidth={1.8} />} label="Note for the kitchen" value={f.notes || "Optional"} onClick={() => open("note")} />
            </div>
          </section>

          <aside aria-label="Your order" className="rounded-[20px] bg-ink-800 p-4 md:sticky md:top-[92px] md:p-6">
            {summary}
            {TURNSTILE_SITE_KEY && <div ref={widgetRef} className="mt-4 flex justify-center" />}
            {TURNSTILE_SITE_KEY && checkFailed && (
              <p role="alert" className="mt-2 text-center text-sm text-stone-400">
                The security check didn&rsquo;t go through.{" "}
                <button type="button" className="font-semibold text-gold-300 underline underline-offset-2" onClick={() => { setCheckFailed(false); (window as unknown as { turnstile?: TurnstileApi }).turnstile?.reset(widgetId.current || undefined); }}>
                  Try again
                </button>
                , or call us on 020 3904 6977.
              </p>
            )}
            <input id="bulk-website" name="website" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
            {payError && <p role="alert" className="mt-4 text-sm text-red-300">{payError}</p>}
            <div className="mt-5 hidden md:block">{payButton}</div>
          </aside>
        </div>
      </main>

      {/* Phones: Pay is always on screen */}
      <div className="fixed inset-x-0 bottom-0 z-[9990] bg-ink-950 px-4 pb-7 pt-3 md:hidden">{payButton}</div>

      {/* Panels */}
      <Panel open={panel === "address"} onClose={close} title="Delivery address">
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            const q = quote && quote.postcode.replace(/\s/g, "") === draft.postcode.toUpperCase().replace(/\s/g, "") ? quote : await runQuote(draft.postcode);
            if (!q) return;
            if (!draft.address.trim()) return setPanelError("Please add the house number and street.");
            save({ postcode: q.postcode, address: draft.address.trim(), deliveryNotes: draft.deliveryNotes.trim() });
          }}
        >
          <label className={labelCls}>
            Postcode
            <input className={inputCls} value={draft.postcode} autoComplete="postal-code" inputMode="text" autoCapitalize="characters" onChange={(e) => setDraft({ ...draft, postcode: e.target.value })} onBlur={() => draft.postcode.trim() && runQuote(draft.postcode)} placeholder="e.g. NW10 4AB" />
          </label>
          {checking ? (
            <p className="-mt-1 text-sm text-stone-400">Checking&hellip;</p>
          ) : quoteError ? (
            <div className="-mt-1">
              <p role="alert" className="text-sm text-red-300">{quoteError}</p>
              {canPickUp && /London|deliver/.test(quoteError) && (
                <button type="button" onClick={() => { setF((c) => ({ ...c, fulfilment: "collection" })); setPanel("pickup"); }} className="mt-3 h-11 w-full rounded-full bg-ink-700 text-[15px] font-semibold text-white">
                  Pick up from restaurant instead
                </button>
              )}
            </div>
          ) : quote && quote.postcode.replace(/\s/g, "") === draft.postcode.toUpperCase().replace(/\s/g, "") ? (
            <p className="-mt-1 flex items-center gap-1.5 text-sm text-emerald-300"><Check className="h-4 w-4" strokeWidth={2.2} />We deliver to {quote.outcode} &middot; delivery {quote.feePence ? money(quote.feePence) : "free"}</p>
          ) : null}
          <label className={labelCls}>
            Address
            <input className={inputCls} value={draft.address} autoComplete="street-address" onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Flat, house number and street" />
          </label>
          <label className={labelCls}>
            Delivery notes (optional)
            <input className={inputCls} value={draft.deliveryNotes} onChange={(e) => setDraft({ ...draft, deliveryNotes: e.target.value })} placeholder="Buzzer, parking, where to leave it" />
          </label>
          {panelError && <p role="alert" className="text-sm text-red-300">{panelError}</p>}
          <button type="submit" className={`${goldBtn} mt-2`} disabled={checking}>Save address</button>
        </form>
      </Panel>

      <Panel open={panel === "pickup"} onClose={close} title="Pick up from">
        <div role="radiogroup" aria-label="Restaurant" className="mt-3 flex flex-col gap-2">
          {data.pickup.map((p) => (
            <button
              key={p.key}
              type="button"
              role="radio"
              aria-checked={f.branch === p.key}
              onClick={() => save({ branch: p.key, fulfilment: "collection" })}
              className={`rounded-xl px-4 py-3 text-left transition ${f.branch === p.key ? "bg-gold-300 text-ink-900" : "bg-ink-700 text-white hover:bg-ink-600"}`}
            >
              <span className="block font-semibold">{p.name}</span>
              <span className="block text-xs opacity-75">{p.address}</span>
            </button>
          ))}
          {panelError && <p role="alert" className="text-sm text-red-300">{panelError}</p>}
        </div>
      </Panel>

      <Panel open={panel === "time"} onClose={close} title="Day and time">
        <p className="text-sm text-stone-400">At least {data.noticeHours} hours ahead</p>
        <div role="radiogroup" aria-label="Day" className="mt-3.5 flex flex-wrap gap-1.5">
          {data.days.map((d) => (
            <button
              key={d.date}
              type="button"
              role="radio"
              aria-checked={draft.date === d.date}
              aria-label={d.label}
              disabled={!d.available}
              onClick={() => setDraft({ ...draft, date: d.date, windowStart: d.windows.find((w) => w.start === draft.windowStart && w.available) ? draft.windowStart : "" })}
              className={`h-[58px] min-w-[52px] flex-1 basis-[52px] rounded-xl transition disabled:cursor-not-allowed disabled:opacity-35 ${draft.date === d.date ? "bg-gold-300 text-ink-900" : "bg-ink-700 text-white hover:bg-ink-600"}`}
            >
              <span className="block text-[11px] opacity-75">{d.weekday}</span>
              <span className="block text-[17px] font-bold">{d.day}</span>
            </button>
          ))}
        </div>
        {(() => {
          const d = data.days.find((x) => x.date === draft.date);
          if (!d) return <p className="mt-4 text-sm text-stone-400">Choose a day to see the times.</p>;
          return (
            <div role="radiogroup" aria-label="Time" className="mt-3.5 flex flex-col gap-2">
              {d.windows.map((w) => (
                <button
                  key={w.start}
                  type="button"
                  role="radio"
                  aria-checked={draft.windowStart === w.start}
                  disabled={!w.available}
                  onClick={() => setDraft({ ...draft, windowStart: w.start })}
                  className={`flex h-[52px] items-center justify-between rounded-xl px-4 text-base transition disabled:cursor-not-allowed disabled:opacity-35 ${draft.windowStart === w.start ? "bg-gold-300 font-semibold text-ink-900" : "bg-ink-700 text-white hover:bg-ink-600"}`}
                >
                  {w.label}
                  {draft.windowStart === w.start ? <Check className="h-4 w-4" strokeWidth={2.4} /> : !w.available ? <span className="text-sm">{w.full ? "Full" : "Too soon"}</span> : null}
                </button>
              ))}
            </div>
          );
        })()}
        {panelError && <p role="alert" className="mt-3 text-sm text-red-300">{panelError}</p>}
        <button type="button" disabled={!draft.date || !draft.windowStart} onClick={() => save({ date: draft.date, windowStart: draft.windowStart })} className={`${goldBtn} mt-4`}>
          Done
        </button>
      </Panel>

      <Panel open={panel === "details"} onClose={close} title="Your details">
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.name.trim()) return setPanelError("Please add your name.");
            if ((draft.phone.match(/\d/g) || []).length < 7) return setPanelError("Please add a phone number we can call on the day.");
            if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(draft.email.trim())) return setPanelError("Please add a valid email for your receipt.");
            save({ name: draft.name.trim(), phone: draft.phone.trim(), email: draft.email.trim() });
          }}
        >
          <label className={labelCls}>Name<input className={inputCls} value={draft.name} autoComplete="name" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label className={labelCls}>Phone<input className={inputCls} type="tel" value={draft.phone} autoComplete="tel" onChange={(e) => setDraft({ ...draft, phone: e.target.value })} /></label>
          <label className={labelCls}>Email<input className={inputCls} type="email" value={draft.email} autoComplete="email" onChange={(e) => setDraft({ ...draft, email: e.target.value })} /></label>
          {panelError && <p role="alert" className="text-sm text-red-300">{panelError}</p>}
          <button type="submit" className={`${goldBtn} mt-2`}>Save</button>
        </form>
      </Panel>

      <Panel open={panel === "note"} onClose={close} title="Note for the kitchen">
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save({ notes: draft.notes.trim() }); }}>
          <label className={labelCls}>
            Allergies or requests (optional)
            <textarea rows={4} maxLength={500} className={`${inputCls} h-auto resize-none py-3`} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
          </label>
          <button type="submit" className={`${goldBtn} mt-2`}>Save</button>
        </form>
      </Panel>

      <BasketPanel open={panel === "basket"} onClose={close} lines={lines} subtotal={subtotal} setQty={setQty} onCheckout={close} />
    </div>
  );
}

function Row({ icon, label, value, todo, onClick, first }: { icon: ReactNode; label: string; value: string; todo?: boolean; onClick: () => void; first?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label={`${label}: ${value}`} className={`flex w-full items-center gap-3.5 py-3.5 text-left ${first ? "" : "border-t border-white/[0.06]"}`}>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink-700 text-gold-300">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-stone-400">{label}</span>
        <span className={`mt-px block truncate text-base font-medium ${todo ? "text-gold-300" : "text-white"}`}>{value}</span>
      </span>
      <ChevronRight className="h-[18px] w-[18px] shrink-0 text-stone-500" strokeWidth={2} />
    </button>
  );
}
