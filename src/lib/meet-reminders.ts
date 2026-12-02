import { prisma } from "@/lib/prisma";
import { notifyPeople } from "@/lib/meet-notify";
import { firstNameOf } from "@/lib/meet-people";
import { londonHM } from "@/lib/meet-meetings";

/**
 * "Starting soon" reminders, about 10 minutes before a meeting's start time.
 *
 * Meetings never start themselves: a manager presses Start. This only tells people it's
 * coming up: everyone invited ("you'll be let in when Ada starts it") and the manager who set
 * it up ("start it when everyone's ready").
 *
 * Run by the 5-minute timer (/api/meet/lateness/check) and, at most once a minute, by the
 * app's own badge and alert checks, so it lands between about 5 and 12 minutes before.
 * Each meeting is reminded once (a MeetSetting row claims it, keyed with the start time so a
 * moved meeting is reminded again for its new time).
 */
const WINDOW_MIN = 12;
const THROTTLE_KEY = "soon_check_at";

export async function remindSoonMeetings(force = false): Promise<number> {
  if (!force) {
    const last = await prisma.meetSetting.findUnique({ where: { key: THROTTLE_KEY } });
    if (last && Date.now() - Number(last.value) < 60_000) return 0;
  }
  await prisma.meetSetting.upsert({ where: { key: THROTTLE_KEY }, create: { key: THROTTLE_KEY, value: String(Date.now()) }, update: { value: String(Date.now()) } });

  const now = Date.now();
  const soon = await prisma.meetMeeting.findMany({
    // Set up in the last 15 minutes: they've only just had the invite, so no reminder on top.
    where: { status: "scheduled", startsAt: { gt: new Date(now), lte: new Date(now + WINDOW_MIN * 60_000) }, createdAt: { lt: new Date(now - 15 * 60_000) } },
  });

  let sent = 0;
  for (const m of soon) {
    // Claim it first, so two checks at once can't both send.
    const key = `meet_soon:${m.id}:${m.startsAt.getTime()}`;
    const claimed = await prisma.meetSetting.create({ data: { key, value: String(now) } }).then(() => true).catch(() => false);
    if (!claimed) continue;

    const at = londonHM(m.startsAt);
    const mins = Math.max(1, Math.round((m.startsAt.getTime() - now) / 60_000));
    const host = firstNameOf(m.hostName || "") || "a manager";
    const what = m.kind === "room" ? "Room recording" : "Video call";
    const invited = (await prisma.meetAttendee.findMany({ where: { meetingId: m.id, invited: true } }))
      .map((a) => a.clockinId)
      .filter((id) => id !== m.hostId);

    if (invited.length) {
      await notifyPeople(invited, {
        title: `Starting soon: ${m.title}`,
        body: `${what} at ${at}, in ${mins} min. You'll be let in when ${host} starts it.`,
        url: `/meet?join=${m.id}`,
        tag: `meet-${m.id}`,
        icon: "schedule",
      }, { email: false }).catch(() => null);
    }
    await notifyPeople([m.hostId], {
      title: `Starting soon: ${m.title}`,
      body: `${what} at ${at}, in ${mins} min. Start it from the app when everyone's ready.`,
      url: m.kind === "room" ? `/meet/room/${m.id}` : `/meet?join=${m.id}`,
      tag: `meet-${m.id}`,
      icon: "schedule",
    }, { email: false }).catch(() => null);
    sent++;
  }

  // Tidy reminder claims more than two days old.
  await prisma.meetSetting.deleteMany({ where: { key: { startsWith: "meet_soon:" }, updatedAt: { lt: new Date(now - 2 * 86_400_000) } } }).catch(() => {});
  return sent;
}
