import { prisma } from "@/lib/prisma";
import { XMAS_DATE, XMAS_BRANCHES, BRANCH_KEYS, xmasIsOver, type XmasBranch } from "@/lib/christmas-eve";

/*
 * Christmas Eve settings kept in the database (AppSetting rows), set from the admin page:
 * the bookings on/off switch and the most people each branch takes.
 * Keyed by the date, so next Christmas starts clean.
 */

const OPEN_KEY = `xmas_eve_${XMAS_DATE}_open`; // "off" = closed; anything else (or no row) = open
const capKey = (b: XmasBranch) => `xmas_eve_${XMAS_DATE}_capacity_${b}`; // a number; no row = no limit

export type XmasSettings = { open: boolean; capacity: Record<XmasBranch, number | null> };

export async function xmasSettings(): Promise<XmasSettings> {
  const capacity = { cricklewood: null, streatham: null } as Record<XmasBranch, number | null>;
  try {
    const rows = await prisma.appSetting.findMany({ where: { key: { in: [OPEN_KEY, ...BRANCH_KEYS.map(capKey)] } } });
    for (const b of BRANCH_KEYS) {
      const n = parseInt(rows.find((r) => r.key === capKey(b))?.value || "", 10);
      capacity[b] = Number.isFinite(n) && n >= 0 ? n : null;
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

/** null clears the limit. */
export async function setXmasCapacity(branch: XmasBranch, capacity: number | null): Promise<void> {
  const key = capKey(branch);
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

/** Whether guests can book, and what's left at each branch. */
export async function xmasAvailability(now: Date = new Date()): Promise<{ open: boolean; over: boolean; branches: BranchAvailability[] }> {
  const { open, capacity } = await xmasSettings();
  const booked: Record<string, number> = {};
  try {
    const sums = await prisma.christmasEveBooking.groupBy({
      by: ["branch"],
      where: { date: XMAS_DATE, status: { not: "cancelled" } },
      _sum: { partySize: true },
    });
    for (const s of sums) booked[s.branch] = s._sum.partySize || 0;
  } catch {
    /* table not created yet: nothing booked */
  }
  const branches = BRANCH_KEYS.map((b) => {
    const cap = capacity[b];
    const n = booked[b] || 0;
    const spotsLeft = cap === null ? null : Math.max(0, cap - n);
    return { branch: b, name: XMAS_BRANCHES[b].name, address: XMAS_BRANCHES[b].address, capacity: cap, booked: n, spotsLeft, soldOut: spotsLeft === 0 };
  });
  return { open, over: xmasIsOver(now), branches };
}
