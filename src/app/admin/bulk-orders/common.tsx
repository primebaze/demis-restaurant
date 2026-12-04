"use client";

import { Tag, type Tone } from "@/components/admin/ui";

/* Shared bits for the Christmas bulk order admin pages. */

export function money(pence: number): string {
  return `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

function clock(t: string) {
  const [h, m] = t.split(":").map(Number);
  const s = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${s}` : `${h12}${s}`;
}
export function windowLabel(a: string, b: string) {
  const x = clock(a);
  const y = clock(b);
  return `${x.slice(-2) === y.slice(-2) ? x.slice(0, -2) : x} to ${y}`;
}

export function longDay(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
}
export function shortDay(iso: string) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });
}

export const BRANCH_NAMES: Record<string, string> = { cricklewood: "Cricklewood", streatham: "Streatham Hill" };

const PAY: Record<string, { tone: Tone; label: string }> = {
  paid: { tone: "ok", label: "Paid" },
  unpaid: { tone: "bad", label: "Not paid yet" },
  on_the_day: { tone: "wait", label: "Pay on the day" },
  refunded: { tone: "off", label: "Refunded" },
};
export function PayTag({ status }: { status: string }) {
  const p = PAY[status] || { tone: "off" as Tone, label: status };
  return <Tag tone={p.tone}>{p.label}</Tag>;
}

export function statusText(status: string, fulfilment: string) {
  const collect = fulfilment === "collection";
  return (
    ({
      pending_payment: "Paying now",
      new: "New",
      cooking: "Cooking",
      ready: collect ? "Ready to collect" : "Out for delivery",
      done: collect ? "Collected" : "Delivered",
      cancelled: "Cancelled",
      expired: "Not paid",
    } as Record<string, string>)[status] || status
  );
}
export function StatusTag({ status, fulfilment }: { status: string; fulfilment: string }) {
  const tone: Tone = status === "done" ? "ok" : status === "cancelled" || status === "expired" ? "bad" : status === "pending_payment" ? "wait" : "off";
  return <Tag tone={tone}>{statusText(status, fulfilment)}</Tag>;
}

/** Glass segmented group and switch that sit on the photo (same as the other admin pages). */
export const gseg = "inline-flex h-[46px] items-center gap-0.5 rounded-full border border-white/10 bg-[rgba(58,52,48,0.48)] p-1 backdrop-blur-xl";
export const gsegBtn = "inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-sm font-light whitespace-nowrap transition disabled:opacity-40";

export function Switch({ on, onChange, label, disabled, glass }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean; glass?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-[30px] w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? (glass ? "bg-honey-300" : "bg-stone-900") : glass ? "bg-white/25" : "bg-sand-300"}`}
    >
      <span className={`absolute left-[3px] top-[3px] h-6 w-6 rounded-full bg-sand-50 shadow transition-transform ${on ? "translate-x-[22px]" : ""}`} />
    </button>
  );
}
