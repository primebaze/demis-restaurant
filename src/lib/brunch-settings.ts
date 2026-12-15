import { prisma } from "@/lib/prisma";
import { upcomingFeastDates } from "@/lib/saturday-brunch";

/**
 * Master switch for Saturday brunch bookings, set from the admin page.
 * Separate from the per-Saturday sold-out / hide settings: when this is off,
 * no Saturday can be booked at all.
 *
 * Stored as "off" when closed. Anything else (including no row yet) means open,
 * so bookings stay on unless an admin deliberately turns them off.
 */
const KEY = "brunch_bookings_open";

export async function brunchBookingsOpen(): Promise<boolean> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
    return row?.value !== "off";
  } catch {
    return true;
  }
}

export async function setBrunchBookingsOpen(open: boolean): Promise<void> {
  const value = open ? "on" : "off";
  await prisma.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value },
    update: { value },
  });
}

/*
 * Extra Sundays: guests normally book only the upcoming Sunday. When that one sells out, an
 * admin can open a later Sunday early ("Open another Sunday" on the admin page). Those dates
 * are kept here as a JSON list. No database change needed.
 */
const EXTRA_KEY = "feast_extra_dates";
const SUNDAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** How far ahead an admin can open a Sunday: this many Sundays after the upcoming one. */
export const FEAST_OPEN_AHEAD = 8;

async function readExtra(): Promise<string[]> {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: EXTRA_KEY } });
    const list = row ? (JSON.parse(row.value) as unknown) : [];
    return Array.isArray(list) ? list.filter((d): d is string => typeof d === "string" && SUNDAY_RE.test(d)) : [];
  } catch {
    return [];
  }
}

/** Later Sundays an admin has opened early (only ones still after the upcoming Sunday). */
export async function feastExtraDates(): Promise<string[]> {
  const first = upcomingFeastDates(1)[0];
  return (await readExtra()).filter((d) => d > first).sort();
}

/** The Sundays guests can book: the upcoming one, plus any opened early. */
export async function bookableFeastDates(): Promise<string[]> {
  return Array.from(new Set([...upcomingFeastDates(), ...(await feastExtraDates())])).sort();
}

/** The Sundays an admin could open next (after the upcoming one, not already open). */
export async function feastOpenableDates(): Promise<string[]> {
  const ahead = upcomingFeastDates(FEAST_OPEN_AHEAD + 1).slice(1);
  const open = new Set(await bookableFeastDates());
  return ahead.filter((d) => !open.has(d));
}

/** Open a later Sunday for booking, or take one back off (remove). */
export async function setFeastExtraDate(date: string, open: boolean): Promise<void> {
  const current = await feastExtraDates(); // drops dates that have already come round
  const next = open ? Array.from(new Set([...current, date])).sort() : current.filter((d) => d !== date);
  const value = JSON.stringify(next);
  await prisma.appSetting.upsert({ where: { key: EXTRA_KEY }, create: { key: EXTRA_KEY, value }, update: { value } });
}
