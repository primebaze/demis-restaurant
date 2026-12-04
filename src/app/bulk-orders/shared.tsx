"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";

/* Shared by the Christmas bulk order pages: data types, the basket, money, and the panel. */

export type ShopPackage = { id: string; name: string; serves: string; pricePence: number; items: string; photo: string };
export type ShopWindow = { start: string; end: string; label: string; full: boolean; tooSoon: boolean; available: boolean };
export type ShopDay = { date: string; label: string; short: string; weekday: string; day: string; available: boolean; windows: ShopWindow[] };
export type ShopData = {
  open: boolean;
  packages: ShopPackage[];
  days: ShopDay[];
  noticeHours: number;
  delivery: { on: boolean };
  pickup: { key: string; name: string; address: string }[];
};

export type Basket = Record<string, number>; // packageId → qty

const BASKET_KEY = "demis-bulk-basket";
const EVENT = "demis-bulk-basket";
export const MAX_QTY = 20;

function readBasket(): Basket {
  try {
    const v = JSON.parse(localStorage.getItem(BASKET_KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** The basket, kept in this browser so it survives going to checkout and back. */
export function useBasket(packages: ShopPackage[]) {
  const [basket, setBasketState] = useState<Basket>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const load = () => {
      const b = readBasket();
      // Drop anything no longer on sale.
      const clean: Basket = {};
      for (const p of packages) if (b[p.id] > 0) clean[p.id] = Math.min(MAX_QTY, Math.floor(b[p.id]));
      setBasketState(clean);
    };
    load();
    setReady(true);
    window.addEventListener(EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, [packages]);

  const setQty = useCallback((id: string, qty: number) => {
    const b = readBasket();
    const n = Math.max(0, Math.min(MAX_QTY, qty));
    if (n === 0) delete b[id];
    else b[id] = n;
    try {
      localStorage.setItem(BASKET_KEY, JSON.stringify(b));
    } catch {
      /* private mode: the basket just won't be remembered */
    }
    setBasketState((cur) => {
      const next = { ...cur };
      if (n === 0) delete next[id];
      else next[id] = n;
      return next;
    });
    window.dispatchEvent(new Event(EVENT));
  }, []);

  const lines = packages.filter((p) => basket[p.id] > 0).map((p) => ({ ...p, qty: basket[p.id] }));
  const count = lines.reduce((n, l) => n + l.qty, 0);
  const subtotal = lines.reduce((n, l) => n + l.qty * l.pricePence, 0);
  return { basket, setQty, lines, count, subtotal, ready };
}

export function clearBasket() {
  try {
    localStorage.removeItem(BASKET_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function money(pence: number): string {
  return `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function itemText(items: string): string {
  return items.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(", ");
}

/** "10 to 12" → "10+", "4" → "4": the number on the "How many people?" circles. */
export function servesShort(serves: string): string {
  const nums = serves.match(/\d+/g) || [];
  if (!nums.length) return serves;
  return nums.length > 1 ? `${nums[0]}+` : String(nums[0]);
}

/** − 1 + in gold, for a package already in the order. */
export function Stepper({ name, qty, onChange, size = "md" }: { name: string; qty: number; onChange: (n: number) => void; size?: "md" | "sm" }) {
  const h = size === "sm" ? "h-9" : "h-11";
  const b = size === "sm" ? "h-7 w-7 text-base" : "h-8 w-8 text-lg";
  return (
    <div role="group" aria-label={`${name}, quantity`} className={`flex ${h} items-center justify-between rounded-full bg-gold-300 px-1.5 font-bold text-ink-900`}>
      <button type="button" onClick={() => onChange(qty - 1)} aria-label={`Remove one ${name}`} className={`${b} flex items-center justify-center rounded-full bg-ink-900/10 leading-none transition hover:bg-ink-900/20`}>
        &#8722;
      </button>
      <span aria-live="polite" className="min-w-[24px] text-center">{qty}</span>
      <button type="button" onClick={() => onChange(qty + 1)} disabled={qty >= MAX_QTY} aria-label={`Add one ${name}`} className={`${b} flex items-center justify-center rounded-full bg-ink-900/10 leading-none transition hover:bg-ink-900/20 disabled:opacity-40`}>
        +
      </button>
    </div>
  );
}

/** Small grey − n + used in the basket list. */
export function QtyPill({ name, qty, onChange }: { name: string; qty: number; onChange: (n: number) => void }) {
  return (
    <div role="group" aria-label={`${name}, quantity`} className="flex h-10 items-center gap-1 rounded-full bg-ink-700 px-1">
      <button type="button" onClick={() => onChange(qty - 1)} aria-label={`Remove one ${name}`} className="flex h-8 w-8 items-center justify-center rounded-full bg-ink-600 text-lg leading-none text-white">
        &#8722;
      </button>
      <span className="min-w-[24px] text-center font-semibold">{qty}</span>
      <button type="button" onClick={() => onChange(qty + 1)} disabled={qty >= MAX_QTY} aria-label={`Add one ${name}`} className="flex h-8 w-8 items-center justify-center rounded-full bg-ink-600 text-lg leading-none text-white disabled:opacity-40">
        +
      </button>
    </div>
  );
}

/**
 * Slides up from the bottom on phones and opens as a pop-up in the middle on larger
 * screens. `side` makes it a drawer from the right on larger screens (the basket).
 */
export function Panel({ open, onClose, title, children, side = false, labelledBy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; side?: boolean; labelledBy?: string }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open) return null;
  const id = labelledBy || `panel-${title.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className={`fixed inset-0 z-[10000] flex items-end ${side ? "md:justify-end md:items-stretch" : "md:items-center md:justify-center"}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 cursor-default bg-black/60" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        className={`relative flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-ink-800 px-4 pb-7 pt-2.5 md:px-7 md:pt-7 ${
          side ? "md:h-full md:max-h-none md:w-[440px] md:rounded-none" : "md:w-[480px] md:rounded-3xl"
        }`}
      >
        <div className="mx-auto mb-3.5 h-1 w-10 rounded-full bg-white/20 md:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3">
          <h2 id={id} className="text-xl font-bold tracking-[-0.01em] text-white">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-700 text-white transition hover:bg-ink-600">
            <X className="h-[18px] w-[18px]" strokeWidth={2} />
          </button>
        </div>
        <div className={`mt-2 min-h-0 overflow-y-auto ${side ? "flex flex-1 flex-col" : ""}`}>{children}</div>
      </div>
    </div>
  );
}

/** A labelled input on the dark panels: filled, no border, one gold border on focus. */
export const inputCls =
  "h-12 w-full rounded-xl border border-transparent bg-ink-700 px-3.5 text-base text-white placeholder:text-stone-500 outline-none transition focus:border-gold-300";
export const labelCls = "flex flex-col gap-1.5 text-sm text-stone-400";
export const goldBtn =
  "inline-flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-gold-300 px-6 text-base font-semibold text-ink-900 transition hover:bg-gold-400 disabled:cursor-not-allowed disabled:opacity-60";
