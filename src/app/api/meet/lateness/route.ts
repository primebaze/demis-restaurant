import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireMeet } from "@/lib/meet-auth";
import { addDays, londonToday, isDate, isBranch } from "@/lib/meet-rota";
import { shiftResults, patternOf, streakOf, GRACE_MIN, ALERT_MIN, type ShiftResult } from "@/lib/meet-lateness";
import { notifyPeople, managerIds } from "@/lib/meet-notify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const done = (r: ShiftResult) => r.status !== "upcoming" && r.status !== "not_in_yet";
const slim = (r: ShiftResult) => ({ date: r.date, start: r.start, end: r.end, branch: r.branch, clockIn: r.clockIn, minsLate: r.minsLate, status: r.status, reason: r.reason, excusedBy: r.excusedBy, runningLateMins: r.runningLateMins });

/**
 * GET ?period=week|4w|3m&branch=  : managers, everyone's lateness.
 * GET ?me=1                       : my own (this month), and my shift today for "Running late".
 */
export async function GET(req: Request) {
  const me = await requireMeet();
  if (!me) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const url = new URL(req.url);
  const today = londonToday();

  try {
    if (url.searchParams.get("me")) {
      const from = today.slice(0, 8) + "01";
      const { results } = await shiftResults(addDays(today, -60) < from ? addDays(today, -60) : from, today, me.person.id);
      const month = results.filter((r) => r.date >= from);
      const counted = month.filter(done);
      const nowShift = results.find((r) => r.date === today && (r.status === "upcoming" || r.status === "not_in_yet"));
      return NextResponse.json({
        grace: GRACE_MIN,
        month: { shifts: counted.length, onTime: counted.filter((r) => r.status === "on_time" || r.status === "excused").length },
        streak: streakOf(results),
        last20: results.filter(done).slice(-20).map((r) => r.status),
        lates: month.filter((r) => r.status === "late" || r.status === "no_show" || (r.status === "excused" && r.minsLate > GRACE_MIN)).reverse().map(slim),
        today: nowShift ? slim(nowShift) : null,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    if (!me.manager) return NextResponse.json({ error: "Managers only" }, { status: 403 });
    const period = url.searchParams.get("period") || "4w";
    const from = period === "week" ? addDays(today, -6) : period === "3m" ? addDays(today, -89) : addDays(today, -27);
    const branch = url.searchParams.get("branch") || "";
    const { results: all, staff } = await shiftResults(from, today);
    const results = isBranch(branch) ? all.filter((r) => r.branch === branch) : all;
    const nameOf = (id: number) => staff.find((s) => s.id === id)?.name || "Someone";

    const counted = results.filter(done);
    const late = counted.filter((r) => r.status === "late");
    const noShows = counted.filter((r) => r.status === "no_show");
    const onTime = counted.filter((r) => r.status === "on_time").length;
    const judged = onTime + late.length + noShows.length; // excused shifts don't count either way
    const minsLost = late.reduce((n, r) => n + r.minsLate, 0);

    // Flag: late (not excused) 3 times or more in the last 4 weeks.
    const fourWeeks = addDays(today, -27);
    const byPerson = new Map<number, ShiftResult[]>();
    for (const r of results) byPerson.set(r.staffId, [...(byPerson.get(r.staffId) || []), r]);
    const people = Array.from(byPerson.entries()).map(([id, rs]) => {
      const fin = rs.filter(done);
      const lates = fin.filter((r) => r.status === "late");
      const recentLates = lates.filter((r) => r.date >= fourWeeks).length;
      return {
        id, name: nameOf(id), branch: rs[rs.length - 1]?.branch || "",
        shifts: fin.map((r) => ({ date: r.date, start: r.start, status: r.status, minsLate: r.minsLate })),
        late: lates.length, noShows: fin.filter((r) => r.status === "no_show").length, excused: fin.filter((r) => r.status === "excused" && r.minsLate > GRACE_MIN).length,
        minsLost: lates.reduce((n, r) => n + r.minsLate, 0), pattern: patternOf(lates), streak: streakOf(rs), flagged: recentLates >= 3,
      };
    }).sort((a, b) => Number(b.flagged) - Number(a.flagged) || b.late + b.noShows - (a.late + a.noShows) || a.name.localeCompare(b.name));

    const live = results.filter((r) => r.date === today && r.status === "not_in_yet");
    // Said they're running late: shown from the moment they say so, before the shift starts too.
    const toldUs = results.filter((r) => r.date === today && r.runningLateMins != null && (r.status === "upcoming" || r.status === "not_in_yet"));
    return NextResponse.json({
      period, from, to: today, grace: GRACE_MIN, alertAfter: ALERT_MIN,
      stats: {
        shifts: counted.length, onTimePct: judged ? Math.round((onTime / judged) * 100) : null, late: late.length, noShows: noShows.length,
        minsLost, avgLate: late.length ? Math.round(minsLost / late.length) : 0, flagged: people.filter((p) => p.flagged).map((p) => first(p.name)),
      },
      people,
      notInYet: live.filter((r) => r.runningLateMins == null).map((r) => ({ id: r.staffId, name: nameOf(r.staffId), ...slim(r), lateThisMonth: (byPerson.get(r.staffId) || []).filter((x) => x.date >= today.slice(0, 8) + "01" && x.status === "late").length })),
      runningLate: toldUs.map((r) => ({ id: r.staffId, name: nameOf(r.staffId), ...slim(r) })),
      recent: counted.filter((r) => r.status === "late" || r.status === "no_show" || (r.status === "excused" && r.minsLate > GRACE_MIN)).reverse().slice(0, 12).map((r) => ({ id: r.staffId, name: nameOf(r.staffId), ...slim(r) })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Can't load lateness" }, { status: 502 });
  }
}

/**
 * POST
 *   { action: "excuse", clockinId, date, start, excused }   managers
 *   { action: "nudge", clockinId, date, start }               managers: "Are you on your way?"
 *   { action: "reason", date, start, reason }                 your own shift: say what happened
 *   { action: "running_late", date, start, minutes, reason }  your own shift today, before or just after it starts
 */
export async function POST(req: Request) {
  const me = await requireMeet();
  if (!me) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const date = String(body.date || "");
  const start = String(body.start || "");
  if (!isDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return NextResponse.json({ error: "Which shift?" }, { status: 400 });

  if (body.action === "excuse" || body.action === "nudge") {
    if (!me.manager) return NextResponse.json({ error: "Managers only" }, { status: 403 });
    const clockinId = Number(body.clockinId);
    if (!Number.isInteger(clockinId)) return NextResponse.json({ error: "Who?" }, { status: 400 });
    if (body.action === "nudge") {
      await notifyPeople([clockinId], { title: `Your shift started at ${start}`, body: "Are you on your way? Tap Running late to let your manager know.", url: "/meet", tag: `late-${clockinId}-${date}-${start}`, icon: "alarm" }, { email: false }).catch(() => null);
      return NextResponse.json({ ok: true });
    }
    const excused = body.excused !== false;
    await prisma.meetLateNote.upsert({
      where: { clockinId_date_start: { clockinId, date, start } },
      create: { clockinId, date, start, excused, excusedBy: excused ? me.person.name.slice(0, 80) : "" },
      update: { excused, excusedBy: excused ? me.person.name.slice(0, 80) : "" },
    });
    return NextResponse.json({ ok: true });
  }

  // Your own shift.
  const { results } = await shiftResults(date, date, me.person.id);
  const shift = results.find((r) => r.start === start);
  if (!shift) return NextResponse.json({ error: "That shift isn't on your rota" }, { status: 404 });
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 200) : "";
  const key = { clockinId_date_start: { clockinId: me.person.id, date, start } };

  if (body.action === "reason") {
    await prisma.meetLateNote.upsert({ where: key, create: { clockinId: me.person.id, date, start, reason }, update: { reason } });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "running_late") {
    if (date !== londonToday() || !(shift.status === "upcoming" || shift.status === "not_in_yet")) return NextResponse.json({ error: "You can only say you're running late before you clock in today" }, { status: 400 });
    const minutes = Math.round(Number(body.minutes));
    if (!Number.isFinite(minutes) || minutes < 5 || minutes > 120) return NextResponse.json({ error: "Pick how late, 5 to 120 minutes" }, { status: 400 });
    await prisma.meetLateNote.upsert({ where: key, create: { clockinId: me.person.id, date, start, reason, runningLateMins: minutes, runningLateAt: new Date() }, update: { reason, runningLateMins: minutes, runningLateAt: new Date() } });
    const managers = (await managerIds()).filter((id) => id !== me.person.id);
    await notifyPeople(managers, { title: `${first(me.person.name)} is running late`, body: `About ${minutes} min for the ${start} shift${reason ? `: "${reason}"` : ""}.`, url: "/meet?tab=manage", tag: `late-${me.person.id}-${date}-${start}`, icon: "alarm" }, { email: false }).catch(() => null);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
