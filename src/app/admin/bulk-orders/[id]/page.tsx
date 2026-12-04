"use client";

import { useCallback, useEffect, useState, use } from "react";
import Link from "next/link";
import { ArrowLeft, Copy, Loader2, Mail, Pencil, Printer } from "lucide-react";
import { OwnLayout, PageHead, Sheet, SheetTitle, BottomSheet, Empty, btn, field, fieldArea, useTypedConfirm, DateField } from "@/components/admin/ui";
import { BRANCH_NAMES, PayTag, StatusTag, longDay, money, windowLabel } from "../common";

type Line = { packageId: string; name: string; serves: string; pricePence: number; qty: number; items: string };
type Order = {
  id: string; code: string; source: string; status: string; paymentStatus: string; paymentMethod: string; fulfilment: string; branch: string;
  date: string; windowStart: string; windowEnd: string; name: string; email: string; phone: string; postcode: string; address: string; deliveryNotes: string; notes: string;
  distanceMiles: number | null; items: Line[]; subtotalPence: number; deliveryPence: number; totalPence: number; stripePaymentIntentId: string;
  createdBy: string; createdAt: string; noticeOverride: boolean; history: { at: string; by: string; text: string }[]; payUrl: string; steps: { value: string; label: string }[];
};

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(",", ", ");
const methodText: Record<string, string> = { card_online: "card online (Stripe)", card_link: "card link (Stripe)", card_machine: "card machine", cash: "cash", bank_transfer: "bank transfer" };

export default function OrderPage(props: { params: Promise<{ id: string }> }) {
  const params = use(props.params);
  const [o, setO] = useState<Order | null>(null);
  const [windows, setWindows] = useState<{ start: string; end: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(false);
  const [paidMethod, setPaidMethod] = useState("card_machine");
  const [askPaid, setAskPaid] = useState(false);
  const [confirm, confirmUi] = useTypedConfirm();

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/bulk-orders/${params.id}`);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return setError(body.error || "Couldn't load this order.");
    setO(body.order);
    setWindows(body.windows || []);
  }, [params.id]);
  useEffect(() => { load(); }, [load]);

  async function act(action: string, extra: Record<string, unknown> = {}, done = "") {
    setBusy(action);
    setError("");
    setNote("");
    const res = await fetch(`/api/admin/bulk-orders/${params.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, ...extra }) });
    const body = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setError(body.error || "That didn't work. Please try again."), false;
    setO(body.order);
    if (done) setNote(done);
    return true;
  }

  async function cancel() {
    if (!o) return;
    const card = o.paymentStatus === "paid" && o.stripePaymentIntentId;
    const ok = await confirm({
      title: "Cancel this order?",
      message: card ? `The card is refunded ${money(o.totalPence)} in full, and the order leaves the kitchen list.` : o.paymentStatus === "paid" ? `It was paid by ${methodText[o.paymentMethod] || o.paymentMethod}, so refund it the same way.` : "The order leaves the kitchen list.",
      word: "CANCEL",
      action: card ? "Cancel and refund" : "Cancel order",
    });
    if (ok) act("cancel", {}, card ? "Cancelled and refunded." : "Cancelled.");
  }

  if (!o) return <OwnLayout><PageHead title="Order" /><Sheet>{error ? <Empty>{error}</Empty> : <Empty>Loading…</Empty>}</Sheet></OwnLayout>;

  const live = !["cancelled", "expired", "pending_payment"].includes(o.status);
  const stepIndex = o.steps.findIndex((s) => s.value === o.status);

  return (
    <OwnLayout>
      <Link href={`/admin/bulk-orders?date=${o.date}`} className="admin-on-photo mb-3 inline-flex items-center gap-1.5 text-sm font-light text-white/85 hover:text-white">
        <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.6} /> Christmas orders
      </Link>
      <PageHead
        title={o.name}
        subtitle={`${o.code} · ${o.source === "phone" ? `Phone order taken by ${o.createdBy || "staff"}, ${when(o.createdAt)}` : `Website order, ${when(o.createdAt)}`}`}
        actions={
          <>
            {o.status !== "cancelled" && <button onClick={() => setEditing(true)} className={btn.glass}><Pencil className="h-[18px] w-[18px]" strokeWidth={1.5} /> Edit order</button>}
            <button onClick={() => window.print()} className={btn.glass}><Printer className="h-[18px] w-[18px]" strokeWidth={1.5} /> Print for the kitchen</button>
          </>
        }
      />

      {error && <p className="mb-3 rounded-[18px] bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}
      {note && <p className="mb-3 rounded-[18px] bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{note}</p>}

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Sheet label="Status" className="p-[18px]">
            <div className="flex items-center gap-2"><SheetTitle>Status</SheetTitle>{!live && <StatusTag status={o.status} fulfilment={o.fulfilment} />}</div>
            {live ? (
              <ol className="mt-3.5 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {o.steps.map((s, i) => (
                  <li key={s.value}>
                    <button
                      onClick={() => act("status", { status: s.value })}
                      disabled={!!busy}
                      aria-pressed={o.status === s.value}
                      className={`h-11 w-full rounded-[14px] text-sm transition ${o.status === s.value ? "bg-stone-900 text-white" : i < stepIndex ? "bg-sand-200 text-stone-600" : "border border-sand-300 bg-sand-50 text-stone-900 hover:border-stone-300"}`}
                    >
                      {s.label}
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm font-light text-stone-500">{o.status === "pending_payment" ? "The customer is on the payment page. It becomes New once paid." : "This order is closed."}</p>
            )}
          </Sheet>

          <Sheet label="Order" className="p-[18px]">
            <SheetTitle>Order</SheetTitle>
            <div className="mt-3 space-y-2">
              {o.items.map((l) => (
                <div key={l.packageId} className="rounded-[16px] bg-sand-100 p-3.5">
                  <div className="flex justify-between gap-3"><p className="text-base font-medium">{l.name} &times; {l.qty}</p><p className="text-base">{money(l.pricePence * l.qty)}</p></div>
                  <p className="mt-1.5 text-sm leading-relaxed text-stone-600">{l.items.split("\n").filter(Boolean).map((x) => (l.qty > 1 ? `${x} (×${l.qty})` : x)).join(" · ")}</p>
                </div>
              ))}
            </div>
            <dl className="mt-3.5 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
              <dt className="text-stone-600">Packages</dt><dd>{money(o.subtotalPence)}</dd>
              <dt className="text-stone-600">{o.fulfilment === "delivery" ? `Delivery${o.distanceMiles ? ` (${o.distanceMiles} miles)` : ""}` : "Pick up"}</dt><dd>{o.deliveryPence ? money(o.deliveryPence) : "Free"}</dd>
              <dt className="border-t border-sand-300 pt-2 font-medium">Total</dt><dd className="border-t border-sand-300 pt-2 font-medium">{money(o.totalPence)}</dd>
            </dl>
            {o.notes && <div className="mt-3.5 rounded-[14px] bg-honey-100 px-3.5 py-3 text-sm text-stone-900">Notes: &ldquo;{o.notes}&rdquo;</div>}
          </Sheet>
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          <Sheet label="Payment" className="p-[18px]">
            <div className="flex items-center gap-2"><SheetTitle>Payment</SheetTitle><span className="ml-auto"><PayTag status={o.paymentStatus} /></span></div>
            {o.paymentStatus === "paid" ? (
              <p className="mt-2.5 text-sm text-stone-600">Paid by {methodText[o.paymentMethod] || o.paymentMethod}.</p>
            ) : o.paymentStatus === "on_the_day" ? (
              <p className="mt-2.5 text-sm text-stone-600">Take {money(o.totalPence)} {o.fulfilment === "delivery" ? "on delivery" : "at collection"}.</p>
            ) : o.paymentStatus === "refunded" ? (
              <p className="mt-2.5 text-sm text-stone-600">Refunded to the card.</p>
            ) : (
              <p className="mt-2.5 text-sm text-stone-600">{o.source === "phone" ? "The order turns Paid by itself when they pay the card link." : "Waiting for the card payment."}</p>
            )}
            {o.status !== "cancelled" && o.paymentStatus !== "paid" && o.paymentStatus !== "refunded" && (
              <div className="mt-3 flex flex-col gap-2">
                {o.source === "phone" && (
                  <>
                    <button onClick={() => act("resendLink", {}, "Payment link sent.")} disabled={!!busy || !o.email} className={`${btn.light} justify-center`} title={o.email ? "" : "No email on this order"}>
                      {busy === "resendLink" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" strokeWidth={1.6} />} {o.email ? "Email the payment link" : "No email for a link"}
                    </button>
                    <button onClick={async () => { await navigator.clipboard?.writeText(o.payUrl).catch(() => {}); setNote("Link copied. Paste it into WhatsApp or a text."); }} className={`${btn.light} justify-center`}>
                      <Copy className="h-4 w-4" strokeWidth={1.6} /> Copy link (for WhatsApp)
                    </button>
                  </>
                )}
                {askPaid ? (
                  <div className="rounded-[16px] bg-sand-100 p-3">
                    <p className="text-sm text-stone-700">How did they pay?</p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[["card_machine", "Card machine"], ["cash", "Cash"], ["bank_transfer", "Bank transfer"]].map(([v, l]) => (
                        <button key={v} onClick={() => setPaidMethod(v)} aria-pressed={paidMethod === v} className={paidMethod === v ? btn.dark : btn.small}>{l}</button>
                      ))}
                    </div>
                    <button onClick={async () => { if (await act("markPaid", { method: paidMethod }, "Marked paid.")) setAskPaid(false); }} disabled={!!busy} className={`${btn.dark} mt-3 w-full justify-center`}>Mark {money(o.totalPence)} paid</button>
                  </div>
                ) : (
                  <button onClick={() => setAskPaid(true)} className={`${btn.light} justify-center`}>Mark paid (card machine, cash, transfer)</button>
                )}
              </div>
            )}
            {o.email && (o.paymentStatus === "paid" || o.paymentStatus === "on_the_day") && o.status !== "cancelled" && (
              <button onClick={() => act("resendConfirmation", {}, "Confirmation sent.")} disabled={!!busy} className={`${btn.small} mt-3`}>Email the confirmation again</button>
            )}
          </Sheet>

          <Sheet label={o.fulfilment === "delivery" ? "Delivery" : "Pick up"} className="p-[18px]">
            <SheetTitle>{o.fulfilment === "delivery" ? "Delivery" : "Pick up"}</SheetTitle>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-stone-500">When</dt><dd>{longDay(o.date)}, {windowLabel(o.windowStart, o.windowEnd)}{o.noticeOverride && <span className="ml-1 text-xs text-stone-500">(short notice)</span>}</dd>
              {o.fulfilment === "delivery" ? (
                <>
                  <dt className="text-stone-500">Address</dt><dd>{o.address}, {o.postcode}</dd>
                  <dt className="text-stone-500">From</dt><dd>{BRANCH_NAMES[o.branch] || o.branch}{o.distanceMiles ? `, about ${o.distanceMiles} miles` : ""}</dd>
                  {o.deliveryNotes && (<><dt className="text-stone-500">Notes</dt><dd>{o.deliveryNotes}</dd></>)}
                </>
              ) : (
                <><dt className="text-stone-500">From</dt><dd>{BRANCH_NAMES[o.branch] || o.branch}</dd></>
              )}
              <dt className="text-stone-500">Phone</dt><dd><a href={`tel:${o.phone.replace(/\s/g, "")}`} className="underline decoration-sand-300 underline-offset-2">{o.phone}</a></dd>
              <dt className="text-stone-500">Email</dt><dd className="break-all">{o.email || "None"}</dd>
            </dl>
          </Sheet>

          <Sheet label="History" className="p-[18px]">
            <SheetTitle>History</SheetTitle>
            <ul className="mt-3 space-y-2 text-[13px] text-stone-600">
              {o.history.map((h, i) => <li key={i}>{when(h.at)} &middot; {h.text}{h.by && h.by !== "system" ? ` (${h.by})` : ""}</li>)}
            </ul>
            {o.status !== "cancelled" && o.status !== "expired" && (
              <>
                <button onClick={cancel} disabled={!!busy} className="mt-4 h-10 rounded-full px-1 text-sm text-red-700 hover:underline">Cancel order</button>
                <p className="text-xs text-stone-500">Cancelling a card-paid order refunds the card in full.</p>
              </>
            )}
          </Sheet>
        </div>
      </div>

      <EditSheet open={editing} order={o} windows={windows} onClose={() => setEditing(false)} onSave={async (patch) => { if (await act("edit", patch, "Saved.")) setEditing(false); }} busy={busy === "edit"} />
      {confirmUi}
    </OwnLayout>
  );
}

function EditSheet({ open, order, windows, onClose, onSave, busy }: { open: boolean; order: Order; windows: { start: string; end: string }[]; onClose: () => void; onSave: (p: Record<string, string>) => void; busy: boolean }) {
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "", deliveryNotes: "", notes: "", date: "", windowStart: "" });
  useEffect(() => {
    if (open) setF({ name: order.name, phone: order.phone, email: order.email, address: order.address, deliveryNotes: order.deliveryNotes, notes: order.notes, date: order.date, windowStart: order.windowStart });
  }, [open, order]);
  const lab = "flex flex-col gap-1.5 text-sm text-stone-600";
  const body = (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); onSave(f); }}>
      <label className={lab}>Name<input className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <label className={lab}>Phone<input className={field} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
      <label className={`${lab} sm:col-span-2`}>Email<input className={field} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
      <div className={lab}>Day<DateField value={f.date} onChange={(v) => setF({ ...f, date: v })} ariaLabel="Day" /></div>
      <label className={lab}>Time
        <select className={field} value={f.windowStart} onChange={(e) => setF({ ...f, windowStart: e.target.value })}>
          {windows.map((w) => <option key={w.start} value={w.start}>{windowLabel(w.start, w.end)}</option>)}
        </select>
      </label>
      {order.fulfilment === "delivery" && (
        <>
          <label className={`${lab} sm:col-span-2`}>Address ({order.postcode}. To change the postcode, cancel and take a new order so the fee is right)<input className={field} value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></label>
          <label className={`${lab} sm:col-span-2`}>Delivery notes<input className={field} value={f.deliveryNotes} onChange={(e) => setF({ ...f, deliveryNotes: e.target.value })} /></label>
        </>
      )}
      <label className={`${lab} sm:col-span-2`}>Notes for the kitchen<textarea rows={2} className={fieldArea} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></label>
      <div className="flex gap-2 sm:col-span-2">
        <button type="submit" disabled={busy} className={btn.dark}>{busy ? "Saving…" : "Save changes"}</button>
        <button type="button" onClick={onClose} className={btn.light}>Close</button>
      </div>
    </form>
  );
  if (!open) return null;
  return (
    <>
      <div className="hidden lg:block">
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-6" onClick={onClose}>
          <div className="w-full max-w-[620px] rounded-[22px] bg-sand-50 p-6 text-stone-900" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Edit order">
            <h2 className="mb-4 font-outfit text-xl">Edit order</h2>
            {body}
          </div>
        </div>
      </div>
      <BottomSheet open={open} onClose={onClose} title="Edit order">{body}</BottomSheet>
    </>
  );
}
