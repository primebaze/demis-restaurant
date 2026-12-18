"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Copy, Loader2 } from "lucide-react";
import { OwnLayout, PageHead, Sheet, SheetTitle, Seg, btn, field, fieldArea, DateField } from "@/components/admin/ui";
import { money, windowLabel } from "../common";
import { londonToUtc } from "@/lib/ics";
import { useEnquiryPrefill } from "../../enquiries/useEnquiry";
import { useClash } from "@/components/admin/useClash";

type Pkg = { id: string; name: string; serves: string; pricePence: number; active: boolean };
type Settings = { windows: { start: string; end: string; max: number | null }[]; noticeHours: number; collection: Record<string, boolean>; delivery: { on: boolean }; firstDay: string };
type Quote = { postcode: string; outcode: string; miles: number; branchName: string; feePence: number };

const BRANCHES = [{ key: "cricklewood", name: "Cricklewood" }, { key: "streatham", name: "Streatham Hill" }];
const lab = "flex flex-col gap-1.5 text-sm text-stone-600";

/** Hours from now to the start of a window (London time). The server checks this exactly too. */
function noticeHoursFrom(date: string, start: string): number {
  if (!date || !start) return Infinity;
  return (londonToUtc(date, start).getTime() - Date.now()) / 3600_000;
}

export default function NewPhoneOrder() {
  const [pkgs, setPkgs] = useState<Pkg[]>([]);
  const [s, setS] = useState<Settings | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [f, setF] = useState({ phone: "", name: "", email: "", fulfilment: "delivery", branch: "cricklewood", postcode: "", address: "", deliveryNotes: "", date: "", windowStart: "", notes: "" });
  const [payment, setPayment] = useState<"link" | "paid" | "on_the_day">("link");
  const [paidMethod, setPaidMethod] = useState("card_machine");
  const [sendEmail, setSendEmail] = useState(true);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteMsg, setQuoteMsg] = useState("");
  const [found, setFound] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ id: string; code: string; payUrl: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const { enquiry, markConfirmed, notesText } = useEnquiryPrefill();
  const clash = useClash({ date: f.date, phone: f.phone, email: f.email, exclude: enquiry?.id });

  // Opened from an enquiry: fill in who it's for and what they asked.
  useEffect(() => {
    if (!enquiry) return;
    setF((c) => ({ ...c, name: enquiry.name, phone: enquiry.phone, email: enquiry.email, branch: enquiry.branch || c.branch, date: enquiry.date, notes: notesText }));
  }, [enquiry, notesText]);

  useEffect(() => {
    fetch("/api/admin/bulk-orders/settings").then((r) => r.json()).then((b) => {
      setPkgs(b.packages || []);
      setS(b.settings);
      setF((c) => ({ ...c, windowStart: c.windowStart || b.settings?.windows?.[0]?.start || "", fulfilment: b.settings?.delivery?.on === false ? "collection" : c.fulfilment }));
    });
  }, []);

  const lines = pkgs.filter((p) => qty[p.id] > 0).map((p) => ({ ...p, qty: qty[p.id] }));
  const subtotal = lines.reduce((n, l) => n + l.pricePence * l.qty, 0);
  const deliveryFee = f.fulfilment === "delivery" && quote ? quote.feePence : 0;
  const basket = useMemo(() => lines.map((l) => ({ packageId: l.id, qty: l.qty })), [lines]);

  // Look up a returning customer by phone.
  useEffect(() => {
    const digits = f.phone.replace(/\D/g, "");
    if (digits.length < 10) return setFound("");
    const t = setTimeout(async () => {
      const b = await fetch(`/api/admin/bulk-orders/lookup?phone=${encodeURIComponent(f.phone)}`).then((r) => r.json()).catch(() => ({}));
      if (b.match) {
        setF((c) => ({ ...c, name: c.name || b.match.name || "", email: c.email || b.match.email || "", postcode: c.postcode || b.match.postcode || "", address: c.address || b.match.address || "" }));
        setFound(b.match.name || "");
      }
    }, 400);
    return () => clearTimeout(t);
  }, [f.phone]);

  // Price delivery when the postcode or order changes.
  useEffect(() => {
    if (f.fulfilment !== "delivery" || f.postcode.replace(/\s/g, "").length < 5) {
      setQuote(null);
      setQuoteMsg("");
      return;
    }
    const t = setTimeout(async () => {
      const res = await fetch("/api/bulk-orders/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postcode: f.postcode, basket }) });
      const b = await res.json().catch(() => ({}));
      if (res.ok && b.ok) {
        setQuote(b);
        setQuoteMsg("");
      } else {
        setQuote(null);
        setQuoteMsg(b.error || "Couldn't check that postcode.");
      }
    }, 500);
    return () => clearTimeout(t);
  }, [f.postcode, f.fulfilment, basket]);

  const short = s && f.date && f.windowStart ? noticeHoursFrom(f.date, f.windowStart) < s.noticeHours : false;

  async function save() {
    setError("");
    if (!clash.ok) return setError("This guest already has something on this day. Check it, then tick the box to book anyway.");
    setSaving(true);
    const res = await fetch("/api/admin/bulk-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, basket, payment, paidMethod, sendEmail }),
    });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setError(b.error || "Couldn't save the order.");
    setDone(b);
    if (b.code) markConfirmed(b.code);
  }

  if (done) {
    return (
      <OwnLayout>
        <PageHead title="Order saved" subtitle={`${done.code} is in the kitchen list for its day.`} />
        <Sheet className="max-w-xl p-[18px]">
          <p className="flex items-center gap-2 text-stone-900"><Check className="h-5 w-5 text-emerald-700" strokeWidth={2} /> {payment === "link" ? (sendEmail && f.email ? `Payment link emailed to ${f.email}.` : "Copy the payment link and send it by WhatsApp or text.") : "Saved."}</p>
          {payment === "link" && (
            <div className="mt-3 flex gap-2">
              <input readOnly value={done.payUrl} className={field} onFocus={(e) => e.target.select()} />
              <button onClick={async () => { await navigator.clipboard?.writeText(done.payUrl).catch(() => {}); setCopied(true); }} className={btn.dark}><Copy className="h-4 w-4" strokeWidth={1.6} />{copied ? "Copied" : "Copy"}</button>
            </div>
          )}
          <div className="mt-4 flex gap-2">
            <Link href={`/admin/bulk-orders/${done.id}`} className={btn.dark}>Open the order</Link>
            <Link href="/admin/bulk-orders/new" onClick={() => window.location.reload()} className={btn.light}>Take another order</Link>
          </div>
        </Sheet>
      </OwnLayout>
    );
  }

  return (
    <OwnLayout>
      <Link href="/admin/bulk-orders" className="admin-on-photo mb-3 inline-flex items-center gap-1.5 text-sm font-light text-white/85 hover:text-white">
        <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.6} /> Christmas orders
      </Link>
      <PageHead title="New phone order" subtitle={enquiry ? `From ${enquiry.name}'s enquiry. Saving it marks the enquiry as confirmed.` : "For orders taken by phone or in person. Prices come from Packages and settings."} />

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Sheet label="Customer" className="p-[18px]">
            <SheetTitle>Customer</SheetTitle>
            <div className="mt-3 grid gap-2.5 md:grid-cols-3">
              <label className={lab}>Phone<input className={field} value={f.phone} type="tel" onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
              <label className={lab}>Name<input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
              <label className={lab}>Email (for the receipt and link)<input className={field} value={f.email} type="email" onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
            </div>
            <p className="mt-2 text-xs text-stone-500">{found ? `Returning customer: filled in from ${found}'s last order.` : "Typing a phone number fills in a returning customer."}</p>
          </Sheet>

          <Sheet label="Packages" className="p-[18px]">
            <SheetTitle>Packages</SheetTitle>
            <div className="mt-2">
              {pkgs.map((p) => (
                <div key={p.id} className="flex items-center gap-3 border-b border-sand-200 py-2.5 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] text-stone-900">{p.name}{!p.active && <span className="ml-2 text-xs text-stone-500">(hidden on the website)</span>}</p>
                    <p className="text-xs text-stone-500">Serves {p.serves} &middot; {money(p.pricePence)}</p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button type="button" aria-label={`One less ${p.name}`} onClick={() => setQty({ ...qty, [p.id]: Math.max(0, (qty[p.id] || 0) - 1) })} className="h-[34px] w-[34px] rounded-full border border-sand-300 bg-sand-50 text-lg">&#8722;</button>
                    <span className="w-5 text-center font-medium">{qty[p.id] || 0}</span>
                    <button type="button" aria-label={`One more ${p.name}`} onClick={() => setQty({ ...qty, [p.id]: Math.min(20, (qty[p.id] || 0) + 1) })} className="h-[34px] w-[34px] rounded-full border border-sand-300 bg-sand-50 text-lg">+</button>
                  </div>
                </div>
              ))}
            </div>
          </Sheet>

          <Sheet label="Delivery or collection" className="p-[18px]">
            <SheetTitle>Delivery or collection</SheetTitle>
            <div className="mt-3">
              <Seg
                label="Delivery or collection"
                value={f.fulfilment === "delivery" ? "delivery" : f.branch}
                onChange={(v) => (v === "delivery" ? setF({ ...f, fulfilment: "delivery" }) : setF({ ...f, fulfilment: "collection", branch: v }))}
                options={[...(s?.delivery.on !== false ? [{ value: "delivery", label: "Delivery" }] : []), ...BRANCHES.map((b) => ({ value: b.key, label: `Collect: ${b.name}` }))]}
              />
            </div>
            {f.fulfilment === "delivery" && (
              <>
                <div className="mt-3 grid gap-2.5 md:grid-cols-[1fr_2fr]">
                  <label className={lab}>Postcode<input className={field} value={f.postcode} onChange={(e) => setF({ ...f, postcode: e.target.value })} /></label>
                  <label className={lab}>Address<input className={field} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
                </div>
                {quote ? (
                  <p className="mt-2 text-[13px] text-emerald-800">{quote.outcode} is in the delivery area: about {quote.miles} miles from {quote.branchName}, so delivery is {quote.feePence ? money(quote.feePence) : "free"}.</p>
                ) : quoteMsg ? (
                  <p className="mt-2 text-[13px] text-red-700">{quoteMsg}</p>
                ) : null}
                <label className={`${lab} mt-2.5`}>Delivery notes<input className={field} value={f.deliveryNotes} onChange={(e) => setF({ ...f, deliveryNotes: e.target.value })} placeholder="Buzzer, parking, where to leave it" /></label>
              </>
            )}
            <div className="mt-3.5 grid gap-2.5 md:grid-cols-2">
              <div className={lab}>Day<DateField value={f.date} onChange={(v) => setF({ ...f, date: v })} ariaLabel="Day" /></div>
              <label className={lab}>Time
                <select className={field} value={f.windowStart} onChange={(e) => setF({ ...f, windowStart: e.target.value })}>
                  {(s?.windows || []).map((w) => <option key={w.start} value={w.start}>{windowLabel(w.start, w.end)}</option>)}
                </select>
              </label>
            </div>
            <p className={`mt-2 text-xs ${short ? "text-amber-800" : "text-stone-500"}`}>
              {short ? `Less than ${s?.noticeHours} hours' notice: check with the kitchen before saving.` : `Staff can take an order with less than ${s?.noticeHours ?? 24} hours' notice: it asks to check with the kitchen first.`}
            </p>
            <label className={`${lab} mt-3`}>Notes for the kitchen or driver<textarea rows={2} className={fieldArea} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
          </Sheet>
        </div>

        <Sheet label="Payment and save" className="p-[18px] lg:sticky lg:top-24">
          <SheetTitle>Payment</SheetTitle>
          <div role="radiogroup" aria-label="How they pay" className="mt-3 flex flex-col gap-2">
            {([
              ["link", "Send a card payment link", "Emailed now, or copy it into WhatsApp. Paid online through Stripe."],
              ["paid", "Already paid", "Card machine, bank transfer or cash."],
              ["on_the_day", "Pay on delivery or collection", "Shows as “To take on the day”."],
            ] as const).map(([v, t, d]) => (
              <button key={v} type="button" role="radio" aria-checked={payment === v} onClick={() => setPayment(v)} className={`rounded-[14px] px-3.5 py-3 text-left transition ${payment === v ? "border border-transparent ring-[1.5px] ring-inset ring-stone-900 bg-sand-50" : "border border-sand-300 bg-sand-50 hover:border-stone-300"}`}>
                <span className="block text-[15px] text-stone-900">{t}</span>
                <span className="block text-xs text-stone-500">{d}</span>
              </button>
            ))}
          </div>
          {payment === "paid" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {[["card_machine", "Card machine"], ["cash", "Cash"], ["bank_transfer", "Bank transfer"]].map(([v, l]) => (
                <button key={v} type="button" onClick={() => setPaidMethod(v)} aria-pressed={paidMethod === v} className={paidMethod === v ? btn.dark : btn.small}>{l}</button>
              ))}
            </div>
          )}
          <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
            {lines.map((l) => (<div key={l.id} className="contents"><dt className="text-stone-600">{l.name} &times; {l.qty}</dt><dd>{money(l.pricePence * l.qty)}</dd></div>))}
            {f.fulfilment === "delivery" ? (<><dt className="text-stone-600">Delivery{quote ? ` to ${quote.outcode}` : ""}</dt><dd>{quote ? (quote.feePence ? money(quote.feePence) : "Free") : "–"}</dd></>) : (<><dt className="text-stone-600">Collection</dt><dd>Free</dd></>)}
            <dt className="border-t border-sand-300 pt-2 font-medium">Total</dt><dd className="border-t border-sand-300 pt-2 font-medium">{money(subtotal + deliveryFee)}</dd>
          </dl>
          <label className="mt-3 flex items-center gap-2 text-sm text-stone-600">
            <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} className="h-[18px] w-[18px] accent-stone-900" />
            {payment === "link" ? "Email the customer the payment link" : "Email the customer a confirmation"}
          </label>
          {clash.box && <div className="mt-3">{clash.box}</div>}
          {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
          <button type="button" onClick={save} disabled={saving || !lines.length} className={`${btn.dark} mt-4 h-[50px] w-full justify-center text-[15px]`}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {payment === "link" ? (sendEmail ? "Save order and send link" : "Save order and get link") : "Save order"}
          </button>
        </Sheet>
      </div>
    </OwnLayout>
  );
}
