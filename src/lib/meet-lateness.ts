/**
 * Lateness: each rota shift against when the person clocked in.
 *
 * - The start time is the one on the rota they were SENT (the latest "Send" before the shift
 *   started). If the week was never sent, the rota as it is on the day.
 * - The clock-in time comes from the clock-in app. An approved hours fix replaces it; a fix for
 *   "Tablet not working" means that day isn't counted against them.
 * - Late = clocked in more than GRACE_MIN minutes after the start. No clock-in by the end of the
 *   shift = no-show. During the shift, no clock-in yet = "not in yet" (managers alerted at ALERT_MIN).
 * - A manager can excuse a late shift; telling the manager "running late" in advance excuses it
 *   if they're in within the time they said.
 */
import { prisma } from "@/lib/prisma";
import { getClockinStaff, getShifts, getTimesheets, type ClockinStaff } from "@/lib/clockin";
import { ALL, addDays, mondayOf, londonToday, shiftBranch, isBranch } from "@/lib/meet-rota";
import { londonToDate } from "@/lib/meet-meetings";
import { notifyPeople, managerIds } from "@/lib/meet-notify";

export const GRACE_MIN = 5;
export const ALERT_MIN = 10;

export type ShiftStatus = "on_time" | "late" | "excused" | "no_show" | "not_in_yet" | "upcoming";
export type ShiftResult = {
  staffId: number; date: string; start: string; end: string; branch: string;
  clockIn: string | null; minsLate: number; status: ShiftStatus;
  reason: string; excusedBy: string; runningLateMins: number | null; tablet: boolean;
};

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const nowLondon = () => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  return { date: londonToday(), min: toMin(p) };
};

type Expected = { staffId: number; date: string; start: string; end: string; branch: string };

/** Shifts people were expected to work, as they were told (see top). */
async function expectedShifts(from: string, to: string, staff: ClockinStaff[]): Promise<Expected[]> {
  const out: Expected[] = [];
  const known = new Set(staff.map((s) => s.id));
  const extras = await prisma.meetStaff.findMany();
  const homeOf = new Map(extras.map((e) => [e.clockinId, e.branch]));
  for (let monday = mondayOf(from); monday <= to; monday = addDays(monday, 7)) {
    const sunday = addDays(monday, 6);
    const sends = await prisma.meetRotaPublish.findMany({ where: { branch: ALL, weekStart: monday }, orderBy: { publishedAt: "asc" } });
    // The rota as it is now, for weeks (or days) nobody was sent anything before.
    const current = await getShifts(monday, sunday);
    const tags = await prisma.meetShiftBranch.findMany({ where: { shiftId: { in: current.map((s) => s.id) } } });
    const tagOf = new Map(tags.map((t) => [t.shiftId, t.branch]));
    const parsed = sends.map((p) => ({
      at: p.publishedAt.getTime(),
      shifts: ((p.snapshot as string[]) || []).map((k) => {
        const [id, date, start, end, branch] = k.split("|");
        return { staffId: Number(id), date, start, end, branch: branch || "" };
      }),
    }));
    for (let d = monday; d <= sunday; d = addDays(d, 1)) {
      if (d < from || d > to) continue;
      const people = new Set<number>([...current.filter((s) => s.date === d).map((s) => s.staffId), ...parsed.flatMap((p) => p.shifts.filter((s) => s.date === d).map((s) => s.staffId))]);
      for (const id of Array.from(people)) {
        if (!known.has(id)) continue;
        // The latest send that reached them before their first shift that day started.
        let chosen: Expected[] | null = null;
        for (let i = parsed.length - 1; i >= 0 && !chosen; i--) {
          const mine = parsed[i].shifts.filter((s) => s.staffId === id && s.date === d);
          const firstStart = mine.length ? londonToDate(d, mine.map((s) => s.start).sort()[0]).getTime() : londonToDate(d, "00:00").getTime();
          if (parsed[i].at <= firstStart) chosen = mine.map((s) => ({ ...s, branch: isBranch(s.branch) ? s.branch : shiftBranch(0, id, new Map(), homeOf) }));
        }
        if (!chosen) {
          chosen = current.filter((s) => s.staffId === id && s.date === d).map((s) => ({ staffId: id, date: d, start: s.start, end: s.end, branch: shiftBranch(s.id, id, tagOf, homeOf) }));
        }
        out.push(...chosen);
      }
    }
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** Every expected shift between two dates (inclusive) with how it went. */
export async function shiftResults(from: string, to: string, onlyStaff?: number): Promise<{ results: ShiftResult[]; staff: ClockinStaff[] }> {
  const staff = (await getClockinStaff()).filter((s) => s.active);
  let expected = await expectedShifts(from, to, staff);
  if (onlyStaff) expected = expected.filter((e) => e.staffId === onlyStaff);
  const [sheets, fixes, notes] = await Promise.all([
    getTimesheets(from, to, onlyStaff),
    prisma.meetHoursFix.findMany({ where: { status: "approved", date: { gte: from, lte: to }, ...(onlyStaff ? { clockinId: onlyStaff } : {}) } }),
    prisma.meetLateNote.findMany({ where: { date: { gte: from, lte: to }, ...(onlyStaff ? { clockinId: onlyStaff } : {}) } }),
  ]);
  const ins = new Map<string, string[]>(); // "staffId|date" -> clock-in times
  for (const t of sheets) for (const day of t.days) ins.set(`${t.staffId}|${day.date}`, day.shifts.map((s) => s.in).filter(Boolean));
  const tablet = new Set<string>();
  for (const f of fixes) {
    const k = `${f.clockinId}|${f.date}`;
    if (/tablet not working/i.test(f.reason)) tablet.add(k);
    const list = (ins.get(k) || []).filter((t) => t !== f.wasStart);
    ins.set(k, [...list, f.start]);
  }
  const noteOf = new Map(notes.map((n) => [`${n.clockinId}|${n.date}|${n.start}`, n]));
  const used = new Set<string>();
  const now = nowLondon();

  const results = expected.map((e): ShiftResult => {
    const k = `${e.staffId}|${e.date}`;
    const note = noteOf.get(`${k}|${e.start}`);
    const s = toMin(e.start);
    let end = toMin(e.end);
    if (end <= s) end += 1440; // overnight
    // The clock-in closest to the start, from 3 hours before it to the end of the shift.
    const candidates = (ins.get(k) || []).filter((t) => !used.has(`${k}|${t}`) && toMin(t) >= s - 180 && toMin(t) <= end).sort((a, b) => Math.abs(toMin(a) - s) - Math.abs(toMin(b) - s));
    const clockIn = candidates[0] || null;
    if (clockIn) used.add(`${k}|${clockIn}`);
    const base = { ...e, clockIn, reason: note?.reason || "", excusedBy: note?.excusedBy || "", runningLateMins: note?.runningLateMins ?? null, tablet: tablet.has(k) };
    if (clockIn) {
      const minsLate = Math.max(0, toMin(clockIn) - s);
      if (minsLate <= GRACE_MIN) return { ...base, minsLate, status: "on_time" };
      const toldUs = note?.runningLateMins != null && minsLate <= note.runningLateMins + GRACE_MIN;
      return { ...base, minsLate, status: note?.excused || toldUs || tablet.has(k) ? "excused" : "late" };
    }
    if (tablet.has(k)) return { ...base, minsLate: 0, status: "excused" };
    const over = e.date < now.date || (e.date === now.date && now.min >= end);
    if (over) return { ...base, minsLate: 0, status: note?.excused ? "excused" : "no_show" };
    if (e.date === now.date && now.min > s + GRACE_MIN) return { ...base, minsLate: now.min - s, status: "not_in_yet" };
    return { ...base, minsLate: 0, status: "upcoming" };
  });
  return { results, staff };
}

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const weekday = (date: string) => DAY[new Date(`${date}T12:00:00Z`).getUTCDay()];

/** "Mostly Saturday mornings", "Every late start is 10:00", or "" when there's no pattern. */
export function patternOf(lates: ShiftResult[]): string {
  if (lates.length < 2) return "";
  const most = <T,>(xs: T[]) => {
    const c = new Map<T, number>();
    xs.forEach((x) => c.set(x, (c.get(x) || 0) + 1));
    return Array.from(c.entries()).sort((a, b) => b[1] - a[1])[0];
  };
  const [day, dn] = most(lates.map((l) => weekday(l.date)));
  const [start, sn] = most(lates.map((l) => l.start));
  if (sn / lates.length >= 0.6 && sn >= 2) return `Every late start is ${start}`;
  if (dn / lates.length >= 0.6 && dn >= 2) {
    const morning = lates.filter((l) => weekday(l.date) === day).every((l) => toMin(l.start) < 12 * 60);
    return `Mostly ${day}${morning ? " mornings" : "s"}`;
  }
  return "";
}

/** On time (or excused) in a row, counting back from the latest finished shift. */
export function streakOf(rs: ShiftResult[]): number {
  let n = 0;
  for (const r of [...rs].reverse()) {
    if (r.status === "upcoming" || r.status === "not_in_yet") continue;
    if (r.status === "on_time" || r.status === "excused") n++;
    else break;
  }
  return n;
}

/**
 * "Not in yet" alerts: anyone whose shift started ALERT_MIN minutes ago without a clock-in (and
 * who didn't say they're running late) gets their managers told, once per shift. Throttled to
 * once every 2 minutes; run from requests the app makes anyway, and from the clock-in server's cron.
 */
export async function checkNotInYet(force = false): Promise<number> {
  const KEY = "late_check_at";
  if (!force) {
    const last = await prisma.meetSetting.findUnique({ where: { key: KEY } });
    if (last && Date.now() - Number(last.value) < 2 * 60_000) return 0;
  }
  await prisma.meetSetting.upsert({ where: { key: KEY }, create: { key: KEY, value: String(Date.now()) }, update: { value: String(Date.now()) } });
  const today = londonToday();
  const { results, staff } = await shiftResults(today, today);
  const due = results.filter((r) => r.status === "not_in_yet" && r.minsLate >= ALERT_MIN && r.runningLateMins == null);
  let sent = 0;
  for (const r of due) {
    const key = { clockinId_date_start: { clockinId: r.staffId, date: r.date, start: r.start } };
    await prisma.meetLateNote.upsert({ where: key, create: { clockinId: r.staffId, date: r.date, start: r.start }, update: {} });
    // Only the request that marks it alerted sends it (two at once can't both).
    const claimed = await prisma.meetLateNote.updateMany({ where: { clockinId: r.staffId, date: r.date, start: r.start, alertedAt: null }, data: { alertedAt: new Date() } });
    if (!claimed.count) continue;
    const name = staff.find((s) => s.id === r.staffId)?.name.split(" ")[0] || "Someone";
    const managers = (await managerIds()).filter((id) => id !== r.staffId);
    const where = r.branch === "streatham" ? "Streatham" : r.branch === "cricklewood" ? "Cricklewood" : "";
    await notifyPeople(managers, { title: `${name} hasn't clocked in`, body: `Shift started ${r.start}${where ? ` at ${where}` : ""}, ${r.minsLate} min ago.`, url: "/meet?tab=manage", tag: `late-${r.staffId}-${r.date}-${r.start}`, icon: "alarm" }, { email: false }).catch(() => null);
    sent++;
  }
  return sent;
}
