import { prisma } from "@/lib/prisma";
import { XMAS_DATES, XMAS_BRANCHES, BRANCH_KEYS, nightIsOver, xmasIsOver, prettyDate, type XmasBranch } from "@/lib/christmas-eve";

/*
 * Christmas Eve Set Menu settings kept in the database (AppSetting rows), set from the admin
 * page: the bookings on/off switch (all nights) and the most people each branch takes on
 * each night. Keyed by date, so next Christmas starts clean.
 */

const OPEN_KEY = `xmas_eve_${XMAS_DATES[XMAS_DATES.length - 1]}_open`; // "off" = closed; anything else (or no row) = open
const capKey = (date: string, b: XmasBranch) => `xmas_eve_${date}_capacity_${b}`; // a number; no row = no limit

async function readSettings(): Promise<{ open: boolean; capacity: Map<string, number | null> }> {
  const capacity = new Map<string, number | null>();
  const keys = XMAS_DATES.flatMap((d) => BRANCH_KEYS.map((b) => capKey(d, b)));
  try {
    const rows = await prisma.appSetting.findMany({ where: { key: { in: [OPEN_KEY, ...keys] } } });
    for (const k of keys) {
      const n = parseInt(rows.find((r) => r.key === k)?.value || "", 10);
      capacity.set(k, Number.isFinite(n) && n >= 0 ? n : null);
    }
    return { open: rows.find((r) => r.key === OPEN_KEY)?.value !== "off", capacity };
  } catch {
    return { open: true, capacity };
  }
}

export async function setXmasOpen(open: boolean): Promise<void> {
  const value = open ? "on" : "off";
  await prisma.appSetting.upsert({ where: { key: OPEN_KEY }, create: { key: OPEN_KEY, value }, update: { value } });
}

/** The most people a branch takes on one night; null clears the limit. */
export async function setXmasCapacity(date: string, branch: XmasBranch, capacity: number | null): Promise<void> {
  const key = capKey(date, branch);
  if (capacity === null) {
    await prisma.appSetting.deleteMany({ where: { key } });
    return;
  }
  const value = String(Math.max(0, Math.floor(capacity)));
  await prisma.appSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export type BranchAvailability = {
  branch: XmasBranch;
  name: string;
  address: string;
  capacity: number | null;
  booked: number; // covers, not counting cancelled
  spotsLeft: number | null;
  soldOut: boolean;
};

export type NightAvailability = {
  date: string;
  prettyDate: string;
  over: boolean; // this night has passed
  branches: BranchAvailability[];
  soldOut: boolean; // every branch full
};

/** Whether guests can book, and what's left at each branch on each night. */
export async function xmasAvailability(now: Date = new Date()): Promise<{ open: boolean; over: boolean; nights: NightAvailability[] }> {
  const { open, capacity } = await readSettings();
  const booked = new Map<string, number>();
  try {
    const sums = await prisma.christmasEveBooking.groupBy({
      by: ["date", "branch"],
      where: { date: { in: XMAS_DATES }, status: { not: "cancelled" } },
      _sum: { partySize: true },
    });
    for (const s of sums) booked.set(`${s.date}|${s.branch}`, s._sum.partySize || 0);
  } catch {
    /* table not created yet: nothing booked */
  }
  const nights = XMAS_DATES.map((date) => {
    const branches = BRANCH_KEYS.map((b) => {
      const cap = capacity.get(capKey(date, b)) ?? null;
      const n = booked.get(`${date}|${b}`) || 0;
      const spotsLeft = cap === null ? null : Math.max(0, cap - n);
      return { branch: b, name: XMAS_BRANCHES[b].name, address: XMAS_BRANCHES[b].address, capacity: cap, booked: n, spotsLeft, soldOut: spotsLeft === 0 };
    });
    return { date, prettyDate: prettyDate(date), over: nightIsOver(date, now), branches, soldOut: branches.every((b) => b.soldOut) };
  });
  return { open, over: xmasIsOver(now), nights };
}
