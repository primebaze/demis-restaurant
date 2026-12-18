import { prisma } from "@/lib/prisma";
import { londonToday } from "@/lib/london-time";
import { sendAdminEnquiryNudge } from "@/lib/email";
import type { EnquiryNote, EnquiryRow } from "@/lib/enquiries";

type Raw = Awaited<ReturnType<typeof prisma.enquiry.findMany>>[number];

export function toRow(e: Raw): EnquiryRow {
  return {
    id: e.id, kind: e.kind, via: e.via, branch: e.branch, date: e.date, timeText: e.timeText, partySize: e.partySize,
    name: e.name, phone: e.phone, email: e.email, status: e.status as EnquiryRow["status"], closedReason: e.closedReason,
    confirmedRef: e.confirmedRef, notes: (Array.isArray(e.notes) ? e.notes : []) as EnquiryNote[], createdBy: e.createdBy,
    createdAt: e.createdAt.toISOString(), doneAt: e.doneAt ? e.doneAt.toISOString() : null,
  };
}

/** Open enquiries whose date has gone (London) close themselves. */
export async function closePastEnquiries() {
  const today = londonToday();
  const past = await prisma.enquiry.findMany({ where: { status: "open", date: { lt: today } }, select: { id: true, notes: true } });
  for (const e of past) {
    const notes = [...((Array.isArray(e.notes) ? e.notes : []) as EnquiryNote[]), { at: new Date().toISOString(), by: "System", text: "Closed: the date passed with no follow-up." }];
    await prisma.enquiry.update({ where: { id: e.id }, data: { status: "closed", closedReason: "Date passed", doneAt: new Date(), notes } });
  }
  return past.length;
}

/** Whole London days between two dates ("YYYY-MM-DD"). */
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/** Daily job: close past ones, then email the admin address a list of what's still open (nothing if none). */
export async function runEnquiryDaily() {
  const closed = await closePastEnquiries();
  const open = await prisma.enquiry.findMany({ where: { status: "open" }, orderBy: { createdAt: "asc" } });
  const today = londonToday();
  if (open.length) {
    await sendAdminEnquiryNudge(
      open.map((e) => ({
        kind: e.kind, branch: e.branch, date: e.date, timeText: e.timeText, partySize: e.partySize, name: e.name, phone: e.phone,
        waitingDays: daysBetween(londonToday(e.createdAt), today),
      })),
    );
  }
  return { closed, open: open.length };
}
