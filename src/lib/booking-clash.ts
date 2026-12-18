import { prisma } from "@/lib/prisma";
import { kindLabel } from "@/lib/enquiries";

/**
 * Date clash check for admin: does this guest (same phone or email) already have
 * something booked on this day? Looks across every kind of booking, plus open enquiries.
 * Cancelled ones don't count. Used to warn admin before they book someone twice.
 */
export type Clash = { kind: string; ref: string; name: string; time: string; partySize: number; where: string; href: string };

/** Last 10 digits, with +44 turned into 0, so "07700 900011" and "+447700900011" match. */
export function normPhone(p: string | null | undefined): string {
  let d = (p || "").replace(/\D/g, "");
  if (d.startsWith("44")) d = "0" + d.slice(2);
  return d.length >= 7 ? d.slice(-10) : "";
}
const normEmail = (e: string | null | undefined) => (e || "").trim().toLowerCase();

const BRANCH: Record<string, string> = { cricklewood: "Cricklewood", streatham: "Streatham Hill" };
const branch = (s: string | null | undefined) => BRANCH[s || ""] || s || "";

export async function findClashes(q: { date: string; phone?: string; email?: string; excludeEnquiryId?: string }): Promise<Clash[]> {
  const phone = normPhone(q.phone);
  const email = normEmail(q.email);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(q.date) || (!phone && !email)) return [];
  const same = (p?: string | null, e?: string | null) => (!!phone && normPhone(p) === phone) || (!!email && normEmail(e) === email);
  const date = q.date;

  const [tables, buffets, sundays, feasts, eves, orders, groups, enquiries] = await Promise.all([
    prisma.booking
      .findMany({ where: { date, status: { notIn: ["cancelled_guest", "cancelled_admin"] } }, include: { guest: true, location: true } })
      .catch(() => []),
    prisma.buffetBooking.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.sundayBuffetBooking.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.saturdayBrunchBooking.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.christmasEveBooking.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.bulkOrder.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.setMenuGroup.findMany({ where: { date, status: { not: "cancelled" } } }).catch(() => []),
    prisma.enquiry.findMany({ where: { date, status: "open", ...(q.excludeEnquiryId ? { id: { not: q.excludeEnquiryId } } : {}) } }).catch(() => []),
  ]);

  const out: Clash[] = [];
  for (const b of tables)
    if (same(b.guest?.phone, b.guest?.email))
      out.push({ kind: "Table booking", ref: b.confirmationCode, name: b.guest?.name || "", time: b.time, partySize: b.partySize, where: b.location?.name || "", href: `/admin/calendar?date=${date}` });
  for (const b of buffets)
    if (same(b.phone, b.email)) out.push({ kind: "Group Buffet", ref: b.bookingCode, name: b.name, time: b.time, partySize: b.partySize, where: branch(b.locationSlug), href: "/admin/buffet" });
  for (const b of sundays)
    if (same(b.phone, b.email)) out.push({ kind: "Sunday Buffet", ref: "", name: b.name, time: b.arrivalTime, partySize: b.partySize, where: "", href: "/admin/sunday-buffet" });
  for (const b of feasts)
    if (same(b.phone, b.email)) out.push({ kind: "Sunday Feast", ref: "", name: b.name, time: b.arrivalTime, partySize: b.partySize, where: "", href: "/admin/saturday-brunch" });
  for (const b of eves)
    if (same(b.phone, b.email)) out.push({ kind: "Christmas Eve", ref: "", name: b.name, time: b.arrivalTime, partySize: b.partySize, where: branch(b.branch), href: "/admin/christmas-eve" });
  for (const o of orders)
    if (same(o.phone, o.email))
      out.push({ kind: o.status === "pending_payment" ? "Christmas order (not paid yet)" : "Christmas order", ref: o.code, name: o.name, time: `${o.windowStart} to ${o.windowEnd}`, partySize: 0, where: branch(o.branch), href: `/admin/bulk-orders/${o.id}` });
  for (const g of groups)
    if (same(g.organizerPhone, g.organizerEmail)) out.push({ kind: "Set Menu", ref: g.groupCode, name: g.organizerName, time: "", partySize: 0, where: branch(g.locationSlug), href: "/admin/set-menu" });
  for (const e of enquiries)
    if (same(e.phone, e.email))
      out.push({ kind: `Enquiry: ${kindLabel(e.kind)}`, ref: "", name: e.name, time: e.timeText, partySize: e.partySize, where: branch(e.branch), href: `/admin/enquiries?id=${e.id}` });
  return out;
}

/** One-line description for error messages. */
export function clashSummary(c: Clash[]): string {
  const first = c[0];
  if (!first) return "";
  const more = c.length > 1 ? ` and ${c.length - 1} more` : "";
  return `${first.name || "This guest"} already has ${/^[AEIOU]/i.test(first.kind) ? "an" : "a"} ${first.kind.toLowerCase()}${first.time ? ` at ${first.time}` : ""} on this day${more}.`;
}
