import { londonToUtc } from "@/lib/ics";

/*
 * Christmas bulk orders: the rules, with no database or network calls, so they can be
 * tested on their own (tests/bulk-orders.test.ts).
 *
 * Everything the owner may change lives in the database, not here:
 *   - packages (name, serves, price, contents, photo): the BulkPackage table
 *   - days, time windows, notice, delivery fee and area, collection branches, alert
 *     emails, orders on/off: AppSetting "bulk_settings" (see bulk-orders-server.ts)
 * DEFAULT_SETTINGS and LAUNCH_PACKAGES are only the starting values for a fresh database.
 */

export const BULK_NAME = "Christmas bulk orders";
export const BULK_PATH = "/bulk-orders";

export const BULK_BRANCHES = {
  cricklewood: { key: "cricklewood", name: "Cricklewood", address: "89 Cricklewood Broadway, London NW2 3JG", postcode: "NW2 3JG", phone: "020 3904 6977" },
  streatham: { key: "streatham", name: "Streatham Hill", address: "67 Streatham Hill, London SW2 4TX", postcode: "SW2 4TX", phone: "020 8213 6357" },
} as const;
export type BulkBranch = keyof typeof BULK_BRANCHES;
export const BULK_BRANCH_KEYS = Object.keys(BULK_BRANCHES) as BulkBranch[];
export function isBulkBranch(v: unknown): v is BulkBranch {
  return v === "cricklewood" || v === "streatham";
}

export type BulkWindow = { start: string; end: string; max: number | null };

export type BulkSettings = {
  /** Website orders on or off. Phone orders in admin still work when off. */
  open: boolean;
  firstDay: string; // "2026-12-19"
  lastDay: string;
  closedDays: string[];
  /** Hours between ordering and the start of the time window. */
  noticeHours: number;
  windows: BulkWindow[];
  delivery: {
    on: boolean;
    /** Charged for the first `baseMiles` miles. */
    baseFeePence: number;
    baseMiles: number;
    /** Then this much for each extra half mile (or part of one). */
    perHalfMilePence: number;
    /** Free delivery when the packages come to at least this; null = never free. */
    freeOverPence: number | null;
  };
  area: {
    /** "london": any Greater London postcode. "list": only the areas listed. */
    mode: "london" | "list";
    /** Postcode areas ("SE") or districts ("SE15") delivered to in "list" mode. */
    include: string[];
    /** Districts or areas never delivered to, in either mode. */
    exclude: string[];
  };
  collection: Record<BulkBranch, boolean>;
  /** Who gets the "new order" email. Empty = ADMIN_NOTIFICATION_EMAIL. */
  notifyEmails: string[];
};

export const DEFAULT_SETTINGS: BulkSettings = {
  open: true,
  firstDay: "2026-12-19",
  lastDay: "2026-12-24",
  closedDays: [],
  noticeHours: 24,
  windows: [
    { start: "12:00", end: "14:00", max: null },
    { start: "14:00", end: "16:00", max: null },
    { start: "16:00", end: "18:00", max: null },
    { start: "18:00", end: "20:00", max: null },
  ],
  delivery: { on: true, baseFeePence: 500, baseMiles: 1, perHalfMilePence: 75, freeOverPence: null },
  area: { mode: "london", include: [], exclude: [] },
  collection: { cricklewood: true, streatham: true },
  notifyEmails: [],
};

/** The five packages from the Christmas flyers, used to fill an empty BulkPackage table. */
export const LAUNCH_PACKAGES = [
  { name: "Cosy Christmas for Two", serves: "2", pricePence: 10000, photo: "/christmas/bulk/cosy.webp", items: ["2L jollof rice", "6 chicken", "4 fish", "10 puff puff", "4 meat pies", "4 fish rolls"] },
  { name: "Family Feast", serves: "4", pricePence: 20000, photo: "/christmas/bulk/family.webp", items: ["2L jollof rice", "2L fried rice", "8 chicken", "6 fish", "15 puff puff", "6 meat pies", "6 fish rolls"] },
  { name: "Christmas Table", serves: "6", pricePence: 35000, photo: "/christmas/bulk/table.webp", items: ["4L jollof rice", "2L fried rice", "12 chicken", "8 beef", "20 puff puff", "10 meat pies", "8 fish rolls"] },
  { name: "Friends are Coming", serves: "10 to 12", pricePence: 60000, photo: "/christmas/bulk/friends.webp", items: ["4L jollof rice", "4L fried rice", "2L yam porridge", "4L pepper soup", "12 chicken", "12 fish", "2L plantain", "2L salad", "30 puff puff", "15 meat pies", "15 fish rolls"] },
  { name: "Christmas Owambe", serves: "20 to 25", pricePence: 110000, photo: "/christmas/bulk/owambe.webp", items: ["2 × 4L jollof rice", "4L fried rice", "2L white rice", "2L ayamase", "2L yam porridge", "4L pepper soup", "25 chicken", "15 fish", "2 × 2L plantain", "2 × 2L salad", "50 puff puff", "25 meat pies"] },
];

/** Most of one package in a single order (stops typos like 100). */
export const MAX_QTY_PER_PACKAGE = 20;

/** One plain email address. Commas, semicolons, brackets and quotes are refused, so a field can't name extra recipients. */
export function isEmail(v: string): boolean {
  return v.length <= 120 && /^[^@\s,;:<>()[\]"\\]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(v);
}

// ── Settings ──

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function int(v: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function codes(v: unknown): string[] {
  const list = Array.isArray(v) ? v : String(v ?? "").split(/[,\s]+/);
  return Array.from(new Set(list.map((s) => String(s).trim().toUpperCase().replace(/\s+/g, "")).filter((s) => /^[A-Z]{1,2}(\d[A-Z\d]?)?$/.test(s))));
}

/** Fills gaps and throws away anything malformed, so a bad save can't break the shop. */
export function normaliseSettings(raw: unknown): BulkSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const del = (r.delivery && typeof r.delivery === "object" ? r.delivery : {}) as Record<string, unknown>;
  const area = (r.area && typeof r.area === "object" ? r.area : {}) as Record<string, unknown>;
  const col = (r.collection && typeof r.collection === "object" ? r.collection : {}) as Record<string, unknown>;
  const firstDay = typeof r.firstDay === "string" && DATE_RE.test(r.firstDay) ? r.firstDay : d.firstDay;
  let lastDay = typeof r.lastDay === "string" && DATE_RE.test(r.lastDay) ? r.lastDay : d.lastDay;
  if (lastDay < firstDay) lastDay = firstDay;
  const windows = (Array.isArray(r.windows) ? r.windows : d.windows)
    .map((w) => (w && typeof w === "object" ? (w as Record<string, unknown>) : {}))
    .filter((w) => typeof w.start === "string" && typeof w.end === "string" && TIME_RE.test(w.start) && TIME_RE.test(w.end) && w.start < w.end)
    .map((w) => {
      const max = w.max === null || w.max === undefined || w.max === "" ? null : int(w.max, 0, 0, 999);
      return { start: w.start as string, end: w.end as string, max };
    })
    .sort((a, b) => a.start.localeCompare(b.start));
  const freeOver = del.freeOverPence === null || del.freeOverPence === undefined || del.freeOverPence === "" ? null : int(del.freeOverPence, 0, 0);
  const emails = (Array.isArray(r.notifyEmails) ? r.notifyEmails : String(r.notifyEmails ?? "").split(/[,\s;]+/))
    .map((e) => String(e).trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  return {
    open: r.open === undefined ? d.open : r.open === true,
    firstDay,
    lastDay,
    closedDays: Array.from(new Set((Array.isArray(r.closedDays) ? r.closedDays : []).filter((x): x is string => typeof x === "string" && DATE_RE.test(x)))).sort(),
    noticeHours: int(r.noticeHours, d.noticeHours, 0, 24 * 14),
    windows: windows.length ? windows : d.windows,
    delivery: {
      on: del.on === undefined ? d.delivery.on : del.on === true,
      baseFeePence: int(del.baseFeePence, d.delivery.baseFeePence, 0, 100000),
      baseMiles: Math.max(0, Math.min(50, Number(del.baseMiles ?? d.delivery.baseMiles) || 0)),
      perHalfMilePence: int(del.perHalfMilePence, d.delivery.perHalfMilePence, 0, 10000),
      freeOverPence: freeOver,
    },
    area: { mode: area.mode === "list" ? "list" : "london", include: codes(area.include), exclude: codes(area.exclude) },
    collection: { cricklewood: col.cricklewood === undefined ? true : col.cricklewood === true, streatham: col.streatham === undefined ? true : col.streatham === true },
    notifyEmails: Array.from(new Set(emails)),
  };
}

// ── Dates and times (London) ──

/** Every date from first to last day that isn't closed. */
export function orderDays(s: BulkSettings): string[] {
  const out: string[] = [];
  const [y, m, d] = s.firstDay.split("-").map(Number);
  const cur = new Date(Date.UTC(y, m - 1, d));
  for (let i = 0; i < 400; i++) {
    const iso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, "0")}-${String(cur.getUTCDate()).padStart(2, "0")}`;
    if (iso > s.lastDay) break;
    if (!s.closedDays.includes(iso)) out.push(iso);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

/** Every date in the range, closed ones included (for the admin day picker). */
export function allDays(s: BulkSettings): string[] {
  return orderDays({ ...s, closedDays: [] });
}

/** True when a window starts at least `noticeHours` from now. */
export function hasEnoughNotice(date: string, start: string, noticeHours: number, now: Date = new Date()): boolean {
  return londonToUtc(date, start).getTime() - now.getTime() >= noticeHours * 3600_000;
}

/** "14:00" → "2pm", "12:30" → "12:30pm". */
export function clock(t: string): string {
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return m ? `${h12}:${String(m).padStart(2, "0")}${suffix}` : `${h12}${suffix}`;
}

/** "14:00"–"16:00" → "2 to 4pm"; "11:00"–"13:00" → "11am to 1pm". */
export function windowLabel(start: string, end: string): string {
  const a = clock(start);
  const b = clock(end);
  const sameHalf = a.slice(-2) === b.slice(-2);
  return `${sameHalf ? a.slice(0, -2) : a} to ${b}`;
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });

/** "2026-12-19" → "Saturday 19 December". */
export function longDay(date: string): string {
  return DAY.format(new Date(`${date}T12:00:00Z`));
}
/** "2026-12-19" → "Sat 19 Dec". */
export function shortDay(date: string): string {
  return SHORT.format(new Date(`${date}T12:00:00Z`));
}
/** "2026-12-19" → "Sat". */
export function weekday(date: string): string {
  return WEEKDAY.format(new Date(`${date}T12:00:00Z`));
}

// ── Money ──

/** 110000 → "£1,100", 725 → "£7.25". */
export function money(pence: number): string {
  const pounds = pence / 100;
  return `£${pounds.toLocaleString("en-GB", { minimumFractionDigits: pence % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

// ── Postcodes and delivery ──

/** "nw104ab" → "NW10 4AB". Returns "" when it isn't shaped like a UK postcode. */
export function normalisePostcode(v: string): string {
  const s = String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(s)) return "";
  return `${s.slice(0, -3)} ${s.slice(-3)}`;
}

/** "NW10 4AB" → "NW10". */
export function outcodeOf(postcode: string): string {
  return normalisePostcode(postcode).split(" ")[0] || "";
}

/** True when an outcode ("SE15") is covered by an entry: an area ("SE") or a district ("SE15"). */
export function matchesArea(outcode: string, entry: string): boolean {
  const oc = outcode.toUpperCase();
  const e = entry.toUpperCase();
  if (/^[A-Z]+$/.test(e)) return oc.replace(/\d.*$/, "") === e;
  return oc === e;
}

/** Whether a postcode is in the delivery area. `region` comes from the postcode lookup. */
export function inDeliveryArea(outcode: string, region: string, area: BulkSettings["area"]): boolean {
  if (area.exclude.some((e) => matchesArea(outcode, e))) return false;
  if (area.mode === "list") return area.include.some((e) => matchesArea(outcode, e));
  return region === "London";
}

/**
 * Driving distance estimate, the way delivery apps quote before a route is fixed: the
 * straight-line distance between the two postcodes, times how much longer London roads
 * make a trip on average.
 */
export const ROAD_FACTOR = 1.35;

export function straightLineMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 3958.8; // Earth radius, miles
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function drivingMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.round(straightLineMiles(a, b) * ROAD_FACTOR * 10) / 10;
}

/**
 * Uber-style fee: the base fee covers the first `baseMiles`, then each extra half mile
 * (or part of one) adds `perHalfMilePence`. Free over the threshold, when one is set.
 */
export function deliveryFeePence(miles: number, d: BulkSettings["delivery"], subtotalPence: number): number {
  if (d.freeOverPence !== null && subtotalPence >= d.freeOverPence) return 0;
  const extra = Math.max(0, miles - d.baseMiles);
  const halfMiles = Math.ceil(Math.round(extra * 100) / 50);
  return d.baseFeePence + halfMiles * d.perHalfMilePence;
}

// ── Kitchen list ──

export type ItemLine = { count: number; unit: "L" | ""; name: string };

/** "2 × 4L jollof rice" → 8L of "jollof rice"; "25 chicken" → 25 "chicken"; "Salad" → 1 "salad". */
export function parseItemLine(line: string): ItemLine | null {
  const t = String(line || "").trim();
  if (!t) return null;
  const m = t.match(/^(?:(\d+)\s*[×x*]\s*)?(\d+(?:\.\d+)?)\s*(l|litres?|ltr)?\b\s*(.+)$/i);
  if (!m) return { count: 1, unit: "", name: t.toLowerCase() };
  const mult = m[1] ? Number(m[1]) : 1;
  return { count: mult * Number(m[2]), unit: m[3] ? "L" : "", name: m[4].trim().toLowerCase() };
}

export function itemLines(items: string): string[] {
  return String(items || "").split(/\r?\n|·|;/).map((s) => s.trim()).filter(Boolean);
}

export type OrderLine = { packageId: string; name: string; serves: string; pricePence: number; qty: number; items: string };

/** Adds up every item across orders: what the kitchen has to make. */
export function kitchenTotals(orders: { items: OrderLine[] }[]): { name: string; amount: string; count: number; unit: string }[] {
  const totals = new Map<string, { name: string; unit: string; count: number }>();
  for (const o of orders) {
    for (const line of o.items) {
      for (const raw of itemLines(line.items)) {
        const it = parseItemLine(raw);
        if (!it) continue;
        const key = `${it.unit}|${it.name}`;
        const cur = totals.get(key) || { name: it.name, unit: it.unit, count: 0 };
        cur.count += it.count * line.qty;
        totals.set(key, cur);
      }
    }
  }
  return Array.from(totals.values())
    .map((t) => ({ ...t, name: t.name.charAt(0).toUpperCase() + t.name.slice(1), amount: `${Number.isInteger(t.count) ? t.count : t.count.toFixed(1)}${t.unit}` }))
    .sort((a, b) => (a.unit === b.unit ? b.count - a.count : a.unit === "L" ? -1 : 1));
}

// ── Orders ──

export const ORDER_STATUSES = ["pending_payment", "new", "cooking", "ready", "done", "cancelled", "expired"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** The steps staff move an order through, worded for delivery or collection. */
export function statusSteps(fulfilment: string): { value: OrderStatus; label: string }[] {
  const collect = fulfilment === "collection";
  return [
    { value: "new", label: "New" },
    { value: "cooking", label: "Cooking" },
    { value: "ready", label: collect ? "Ready to collect" : "Out for delivery" },
    { value: "done", label: collect ? "Collected" : "Delivered" },
  ];
}

export function statusText(status: string, fulfilment: string): string {
  if (status === "pending_payment") return "Waiting for payment";
  if (status === "cancelled") return "Cancelled";
  if (status === "expired") return "Not paid (expired)";
  return statusSteps(fulfilment).find((s) => s.value === status)?.label || status;
}

/** Orders that hold a place in a time window: anything not cancelled, expired, or an abandoned checkout. */
export const CHECKOUT_HOLD_MIN = 35;

export function newOrderCode(): string {
  return `XM-${Math.floor(1000 + Math.random() * 9000)}`;
}
