import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  BULK_BRANCHES, BULK_BRANCH_KEYS, CHECKOUT_HOLD_MIN, DEFAULT_SETTINGS, LAUNCH_PACKAGES, MAX_QTY_PER_PACKAGE,
  deliveryFeePence, drivingMiles, hasEnoughNotice, isEmail, inDeliveryArea, longDay, normalisePostcode, normaliseSettings,
  orderDays, shortDay, weekday, windowLabel, isBulkBranch,
  type BulkBranch, type BulkSettings, type OrderLine,
} from "@/lib/bulk-orders";
import { lookupPostcode, PostcodeServiceError, type PostcodeInfo } from "@/lib/postcodes";

/*
 * Christmas bulk orders: everything that reads or writes the database.
 * The rules themselves (fees, notice, kitchen totals) are in bulk-orders.ts.
 */

const SETTINGS_KEY = "bulk_settings";

// ── Settings ──

export async function getBulkSettings(): Promise<BulkSettings> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
    return normaliseSettings(row ? JSON.parse(row.value) : DEFAULT_SETTINGS);
  } catch {
    return normaliseSettings(DEFAULT_SETTINGS);
  }
}

export async function saveBulkSettings(next: unknown): Promise<BulkSettings> {
  const s = normaliseSettings(next);
  const value = JSON.stringify(s);
  await prisma.appSetting.upsert({ where: { key: SETTINGS_KEY }, create: { key: SETTINGS_KEY, value }, update: { value } });
  return s;
}

export function alertEmails(s: BulkSettings): string[] {
  return s.notifyEmails.length ? s.notifyEmails : [process.env.ADMIN_NOTIFICATION_EMAIL || "bookings@demisrestaurant.co.uk"];
}

// ── Packages ──

export type PackageRow = { id: string; name: string; serves: string; pricePence: number; items: string; photo: string; active: boolean; sortOrder: number };

/** Packages in display order. Fills an empty table with the launch packages once. */
export async function listPackages(opts: { activeOnly?: boolean } = {}): Promise<PackageRow[]> {
  const count = await prisma.bulkPackage.count();
  if (count === 0) {
    await prisma.bulkPackage.createMany({
      data: LAUNCH_PACKAGES.map((p, i) => ({ name: p.name, serves: p.serves, pricePence: p.pricePence, items: p.items.join("\n"), photo: p.photo, sortOrder: i })),
    });
  }
  return prisma.bulkPackage.findMany({
    where: opts.activeOnly ? { active: true } : undefined,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, serves: true, pricePence: true, items: true, photo: true, active: true, sortOrder: true },
  });
}

// ── Days and time windows ──

export type WindowAvailability = { start: string; end: string; label: string; taken: number; max: number | null; full: boolean; tooSoon: boolean; available: boolean };
export type DayAvailability = { date: string; label: string; short: string; weekday: string; day: string; windows: WindowAvailability[]; available: boolean };

/** How many orders hold a place in each window of each day. */
async function windowCounts(dates: string[], now: Date): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!dates.length) return counts;
  const holdSince = new Date(now.getTime() - CHECKOUT_HOLD_MIN * 60_000);
  const rows = await prisma.bulkOrder.groupBy({
    by: ["date", "windowStart"],
    where: {
      date: { in: dates },
      OR: [{ status: { in: ["new", "cooking", "ready", "done"] } }, { status: "pending_payment", createdAt: { gte: holdSince } }],
    },
    _count: { _all: true },
  });
  for (const r of rows) counts.set(`${r.date}|${r.windowStart}`, r._count._all);
  return counts;
}

/** Every order day with its windows: taken, full, too soon to order. */
export async function availability(s: BulkSettings, now: Date = new Date(), opts: { ignoreNotice?: boolean; allDays?: string[] } = {}): Promise<DayAvailability[]> {
  const dates = opts.allDays ?? orderDays(s);
  const counts = await windowCounts(dates, now);
  return dates.map((date) => {
    const windows = s.windows.map((w) => {
      const taken = counts.get(`${date}|${w.start}`) || 0;
      const full = w.max !== null && taken >= w.max;
      const tooSoon = !opts.ignoreNotice && !hasEnoughNotice(date, w.start, s.noticeHours, now);
      return { start: w.start, end: w.end, label: windowLabel(w.start, w.end), taken, max: w.max, full, tooSoon, available: !full && !tooSoon };
    });
    return { date, label: longDay(date), short: shortDay(date), weekday: weekday(date), day: String(Number(date.slice(8))), windows, available: windows.some((w) => w.available) };
  });
}

// ── Pricing an order ──

export type BasketItem = { packageId: string; qty: number };

export class OrderError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export function parseBasket(raw: unknown): BasketItem[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, number>();
  for (const it of raw) {
    const id = typeof it?.packageId === "string" ? it.packageId : "";
    const qty = Math.floor(Number(it?.qty) || 0);
    if (id && qty > 0) merged.set(id, Math.min(MAX_QTY_PER_PACKAGE, (merged.get(id) || 0) + qty));
  }
  return Array.from(merged, ([packageId, qty]) => ({ packageId, qty }));
}

/** Turns a basket into priced order lines from the current packages. */
export async function priceBasket(basket: BasketItem[], opts: { allowHidden?: boolean } = {}): Promise<{ lines: OrderLine[]; subtotalPence: number }> {
  if (!basket.length) throw new OrderError("Your order is empty. Please add a package.");
  const pkgs = await listPackages();
  const lines: OrderLine[] = [];
  for (const b of basket) {
    const p = pkgs.find((x) => x.id === b.packageId);
    if (!p || (!p.active && !opts.allowHidden)) throw new OrderError("One of the packages in your order is no longer available. Please check your order.", 409);
    lines.push({ packageId: p.id, name: p.name, serves: p.serves, pricePence: p.pricePence, qty: b.qty, items: p.items });
  }
  return { lines, subtotalPence: lines.reduce((n, l) => n + l.pricePence * l.qty, 0) };
}

// ── Delivery ──

const branchCoords = new Map<BulkBranch, PostcodeInfo>();

async function branchLocation(b: BulkBranch): Promise<PostcodeInfo> {
  const hit = branchCoords.get(b);
  if (hit) return hit;
  const info = await lookupPostcode(BULK_BRANCHES[b].postcode);
  if (!info) throw new PostcodeServiceError(`Branch postcode not found: ${b}`);
  branchCoords.set(b, info);
  return info;
}

export type DeliveryQuote = { postcode: string; outcode: string; miles: number; branch: BulkBranch; branchName: string; feePence: number };

/** Checks a postcode is in the delivery area, then prices delivery from the nearest branch. */
export async function quoteDelivery(postcodeInput: string, s: BulkSettings, subtotalPence: number): Promise<DeliveryQuote> {
  if (!s.delivery.on) throw new OrderError("We're not delivering at the moment. Please choose pick up.");
  const pc = normalisePostcode(postcodeInput);
  if (!pc) throw new OrderError("Please enter a full UK postcode, like NW10 4AB.");
  let info: PostcodeInfo | null;
  try {
    info = await lookupPostcode(pc);
  } catch {
    throw new OrderError("We couldn't check that postcode just now. Please try again in a moment.", 503);
  }
  if (!info) throw new OrderError("We can't find that postcode. Please check it.");
  if (!inDeliveryArea(info.outcode, info.region, s.area)) {
    throw new OrderError(s.area.mode === "list" ? `Sorry, we don't deliver to ${info.outcode}.` : "We only deliver to London postcodes.", 422);
  }
  let best: { branch: BulkBranch; miles: number } | null = null;
  try {
    for (const b of BULK_BRANCH_KEYS) {
      const miles = drivingMiles(info, await branchLocation(b));
      if (!best || miles < best.miles) best = { branch: b, miles };
    }
  } catch {
    throw new OrderError("We couldn't work out the delivery distance just now. Please try again in a moment.", 503);
  }
  const { branch, miles } = best!;
  return { postcode: info.postcode, outcode: info.outcode, miles, branch, branchName: BULK_BRANCHES[branch].name, feePence: deliveryFeePence(miles, s.delivery, subtotalPence) };
}

// ── Orders ──

export function newViewToken(): string {
  return randomBytes(18).toString("base64url");
}

export async function uniqueOrderCode(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const code = `XM-${Math.floor(1000 + Math.random() * 9000)}`;
    const clash = await prisma.bulkOrder.findUnique({ where: { code }, select: { id: true } });
    if (!clash) return code;
  }
  return `XM-${randomBytes(3).toString("hex").toUpperCase()}`;
}

export type HistoryEntry = { at: string; by: string; text: string };

export function historyOf(v: unknown): HistoryEntry[] {
  return Array.isArray(v) ? (v as HistoryEntry[]).filter((h) => h && typeof h.text === "string") : [];
}

export async function addHistory(orderId: string, text: string, by = "system"): Promise<void> {
  const o = await prisma.bulkOrder.findUnique({ where: { id: orderId }, select: { history: true } });
  if (!o) return;
  const history = [...historyOf(o.history), { at: new Date().toISOString(), by, text }];
  await prisma.bulkOrder.update({ where: { id: orderId }, data: { history } });
}

export type OrderDraft = {
  basket: BasketItem[];
  fulfilment: "delivery" | "collection";
  branch?: string; // collection branch
  postcode?: string;
  address?: string;
  deliveryNotes?: string;
  date: string;
  windowStart: string;
  name: string;
  email: string;
  phone: string;
  notes?: string;
};

export type ValidatedOrder = {
  lines: OrderLine[];
  subtotalPence: number;
  deliveryPence: number;
  totalPence: number;
  fulfilment: "delivery" | "collection";
  branch: BulkBranch;
  postcode: string;
  address: string;
  deliveryNotes: string;
  distanceMiles: number | null;
  date: string;
  windowStart: string;
  windowEnd: string;
  name: string;
  email: string;
  phone: string;
  notes: string;
  noticeShort: boolean;
};

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * Checks an order against the current packages and settings and prices it.
 * Staff (admin) may take an order with less notice, into a full window, or outside the order
 * days; the website may not.
 */
export async function validateOrder(d: OrderDraft, s: BulkSettings, opts: { staff?: boolean; requireEmail?: boolean; now?: Date } = {}): Promise<ValidatedOrder> {
  const now = opts.now ?? new Date();
  const { lines, subtotalPence } = await priceBasket(d.basket, { allowHidden: opts.staff });

  const name = clean(d.name, 80);
  const email = clean(d.email, 120).toLowerCase();
  const phone = clean(d.phone, 30);
  if (!name) throw new OrderError("Please add your name.");
  if (!phone || (phone.match(/\d/g) || []).length < 7) throw new OrderError("Please add a phone number we can call on the day.");
  if (email && !isEmail(email)) throw new OrderError("Please check the email address.");
  if (!email && opts.requireEmail !== false) throw new OrderError("Please add your email for the receipt.");

  const window = s.windows.find((w) => w.start === d.windowStart);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d.date))) throw new OrderError("Please choose a day.");
  if (!window) throw new OrderError("Please choose a time.");
  const days = await availability(s, now, { ignoreNotice: opts.staff, allDays: opts.staff ? [d.date] : undefined });
  const day = days.find((x) => x.date === d.date);
  if (!day) throw new OrderError("We're not taking orders for that day. Please choose another.", 409);
  const w = day.windows.find((x) => x.start === window.start)!;
  if (!opts.staff) {
    if (w.tooSoon) throw new OrderError(`${w.label} on ${day.short} is now less than ${s.noticeHours} hours away. Please pick a later time.`, 409);
    if (w.full) throw new OrderError(`${w.label} on ${day.short} is now full. Please pick another time.`, 409);
  }
  const noticeShort = !hasEnoughNotice(d.date, window.start, s.noticeHours, now);

  let branch: BulkBranch;
  let postcode = "";
  let address = "";
  let deliveryNotes = "";
  let deliveryPence = 0;
  let distanceMiles: number | null = null;
  if (d.fulfilment === "delivery") {
    const q = await quoteDelivery(String(d.postcode || ""), s, subtotalPence);
    address = clean(d.address, 200);
    if (!address) throw new OrderError("Please add the delivery address.");
    postcode = q.postcode;
    deliveryNotes = clean(d.deliveryNotes, 300);
    deliveryPence = q.feePence;
    distanceMiles = q.miles;
    branch = q.branch;
  } else if (d.fulfilment === "collection") {
    if (!isBulkBranch(d.branch)) throw new OrderError("Please choose which restaurant you'll pick up from.");
    if (!s.collection[d.branch] && !opts.staff) throw new OrderError(`Pick up from ${BULK_BRANCHES[d.branch].name} isn't available. Please choose another option.`, 409);
    branch = d.branch;
  } else {
    throw new OrderError("Please choose delivery or pick up.");
  }

  return {
    lines, subtotalPence, deliveryPence, totalPence: subtotalPence + deliveryPence,
    fulfilment: d.fulfilment, branch, postcode, address, deliveryNotes, distanceMiles,
    date: d.date, windowStart: window.start, windowEnd: window.end,
    name, email, phone, notes: clean(d.notes, 500), noticeShort,
  };
}

/** Stripe line items for an order. */
export function checkoutLines(o: { items: unknown; deliveryPence: number; distanceMiles: number | null }) {
  const lines = (o.items as OrderLine[]).map((l) => ({ name: l.name, description: `Serves ${l.serves}`, pricePence: l.pricePence, qty: l.qty }));
  if (o.deliveryPence > 0) lines.push({ name: "Delivery", description: o.distanceMiles ? `About ${o.distanceMiles} miles` : "", pricePence: o.deliveryPence, qty: 1 });
  return lines;
}

/**
 * Marks an order paid after Stripe confirms it (webhook, or the confirmation page checking
 * the session itself). Safe to call twice: only the first call changes anything or sends emails.
 */
export async function markOrderPaid(orderId: string, p: { sessionId?: string; paymentIntentId?: string; amountPence: number; method: string; by?: string }): Promise<boolean> {
  const order = await prisma.bulkOrder.findUnique({ where: { id: orderId } });
  if (!order) return false;
  if (order.paymentStatus === "paid" || order.paymentStatus === "refunded" || order.status === "cancelled") return false;
  if (p.amountPence < order.totalPence) {
    console.error(`[Bulk orders] ${order.code}: paid ${p.amountPence}p, expected ${order.totalPence}p`);
    await addHistory(order.id, `Payment of ${p.amountPence / 100} received but the order total is ${order.totalPence / 100}. Check in Stripe.`, p.by || "stripe");
    return false;
  }
  const updated = await prisma.bulkOrder.updateMany({
    where: { id: order.id, paymentStatus: { not: "paid" } },
    data: {
      paymentStatus: "paid",
      paymentMethod: p.method,
      paidAt: new Date(),
      status: order.status === "pending_payment" || order.status === "expired" ? "new" : order.status,
      ...(p.sessionId ? { stripeSessionId: p.sessionId } : {}),
      ...(p.paymentIntentId ? { stripePaymentIntentId: p.paymentIntentId } : {}),
    },
  });
  if (updated.count === 0) return false; // another request got there first
  await addHistory(order.id, p.method === "card_online" || p.method === "card_link" ? "Paid by card (Stripe)" : `Marked paid (${methodLabel(p.method)})`, p.by || "stripe");
  return true;
}

export function methodLabel(m: string): string {
  return ({ card_online: "card online", card_link: "card link", card_machine: "card machine", cash: "cash", bank_transfer: "bank transfer" } as Record<string, string>)[m] || m;
}

export function orderPayUrl(o: { code: string; viewToken: string }): string {
  return `/bulk-orders/pay/${encodeURIComponent(o.code)}?t=${encodeURIComponent(o.viewToken)}`;
}

export function orderViewUrl(o: { code: string; viewToken: string }): string {
  return `/bulk-orders/confirmed?code=${encodeURIComponent(o.code)}&t=${encodeURIComponent(o.viewToken)}`;
}
