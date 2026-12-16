import { ALL_CATEGORIES } from "@/data/menuData";
import { londonToUtc } from "@/lib/ics";

/**
 * Ordering food ahead for a table booking, from the website menu (src/data/menuData.ts).
 * Guests pay on the day; the order is saved on the booking for the kitchen.
 */

export type PreOrderLine = { name: string; group: string; qty: number; pricePence: number; note: string };

export type PreOrderDish = { name: string; desc: string; pricePence: number; v?: boolean; spicy?: boolean };
export type PreOrderGroup = { title: string; choiceHint: string; dishes: PreOrderDish[] };

/** "Served with … your choice of protein: Beef / Chicken …" → "Beef / Chicken …" */
function choiceHint(subtitle?: string): string {
  if (!subtitle || !/choice/i.test(subtitle)) return "";
  const i = subtitle.indexOf(":");
  return i >= 0 ? subtitle.slice(i + 1).trim() : "";
}

export const PREORDER_MENU: PreOrderGroup[] = ALL_CATEGORIES.map((c) => ({
  title: c.title,
  choiceHint: choiceHint(c.subtitle),
  dishes: c.items
    .filter((i) => typeof i.price === "number" && i.price > 0)
    .map((i) => ({ name: i.name, desc: i.desc, pricePence: Math.round((i.price as number) * 100), v: i.v, spicy: i.spicy })),
})).filter((g) => g.dishes.length > 0);

const byName = new Map(PREORDER_MENU.flatMap((g) => g.dishes.map((d) => [d.name, { group: g.title, pricePence: d.pricePence }] as const)));

export const MAX_QTY = 20;
export const MAX_NOTE = 160;

/** Keep only real dishes from the menu, with sane quantities. Prices always come from the menu, never the browser. */
export function cleanPreOrder(lines: unknown): PreOrderLine[] {
  if (!Array.isArray(lines)) return [];
  const out: PreOrderLine[] = [];
  for (const raw of lines.slice(0, 60)) {
    const l = (raw || {}) as Record<string, unknown>;
    const name = String(l.name || "");
    const dish = byName.get(name);
    const qty = Math.floor(Number(l.qty));
    if (!dish || !(qty >= 1)) continue;
    out.push({
      name,
      group: dish.group,
      qty: Math.min(qty, MAX_QTY),
      pricePence: dish.pricePence,
      note: String(l.note || "").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE),
    });
  }
  return out;
}

export function preOrderTotalPence(lines: PreOrderLine[]): number {
  return lines.reduce((n, l) => n + l.pricePence * l.qty, 0);
}

export function preOrderCount(lines: PreOrderLine[]): number {
  return lines.reduce((n, l) => n + l.qty, 0);
}

/** Read the saved JSON safely. */
export function readPreOrder(value: unknown): PreOrderLine[] {
  return Array.isArray(value) ? (value as PreOrderLine[]) : [];
}

/** Statuses a guest can still order food for. */
export const PREORDER_STATUSES = ["confirmed", "modified", "pending_payment"];

/** Orders close this many hours before the booking time, so the kitchen has notice. */
export const CUTOFF_HOURS = 3;

export function preOrderClosesAt(date: string, time: string): Date {
  return new Date(londonToUtc(date, time).getTime() - CUTOFF_HOURS * 3600_000);
}

export function canPreOrder(b: { status: string; date: string; time: string }, now = new Date()): boolean {
  return PREORDER_STATUSES.includes(b.status) && now < preOrderClosesAt(b.date, b.time);
}

export function formatPounds(pence: number): string {
  return `£${(pence / 100).toFixed(pence % 100 ? 2 : 0)}`;
}
