import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { sendViaResend, sendRawEmail, isResendConfigured } from "@/lib/email";
import { XMAS_DATES, XMAS_PATH, XMAS_BRANCHES, isXmasBranch, isXmasDate } from "@/lib/christmas-eve";
import { serviceDate } from "@/lib/checkin-auth";
import { trackedSiteUrl } from "@/lib/marketing";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function esc(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Normal transactional delivery (Resend bookings@ domain, SMTP fallback). NOT the marketing domain. */
async function deliver(to: string, subject: string, html: string): Promise<boolean> {
  if (isResendConfigured() && (await sendViaResend(to, subject, html))) return true;
  return sendRawEmail(to, subject, html);
}

/**
 * Plain, personal-note style email (no logo or buttons), so Gmail is more likely to
 * file it under Primary. {xmas} in the message becomes a tracked link to the booking
 * page; it's substituted after escaping, so the anchor isn't re-escaped.
 */
function buildHtml(name: string, message: string, email: string, campaign: string, signOff: string): string {
  const link = trackedSiteUrl(XMAS_PATH, campaign, email);
  const body = esc(message)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;">${p.replace(/\n/g, "<br>")}</p>`)
    .join("")
    .replace(/(https?:\/\/[^\s<"]+)/g, '<a href="$1" style="color:#b8862f;text-decoration:underline;">$1</a>')
    .replace(/\{\{?\s*(?:xmas|christmas)\s*\}?\}/gi, `<a href="${link}" style="color:#b8862f;text-decoration:underline;">book your table</a>`);
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#ffffff;">
<div style="max-width:560px;margin:0 auto;padding:20px 16px;font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#222;font-size:15px;line-height:1.6;">
  <p style="margin:0 0 14px;">Hi ${esc(name) || "there"},</p>
  ${body}
  <p style="margin:18px 0 0;">Thanks,<br>${signOff}</p>
</div>
</body></html>`;
}

const PAGE_SIZE = 25;
/** Gap between sends, to stay under Resend's per-second limit. */
const SEND_GAP_MS = 550;

/**
 * Everyone who has been to the Sunday Feast or the Sunday Buffet (a Sunday already
 * gone), one entry per email, greeted by their latest name. Leaves out anyone already
 * booked for Christmas Eve and anyone who unsubscribed from our emails.
 * Sorted by email so paging is stable between calls.
 */
async function pastGuests(): Promise<{ email: string; name: string }[]> {
  const today = serviceDate();
  const where = { date: { lt: today }, status: { not: "cancelled" }, email: { not: "" } };
  const [feast, buffet, booked, unsubbed] = await Promise.all([
    prisma.saturdayBrunchBooking.findMany({ where, orderBy: { createdAt: "desc" }, select: { email: true, name: true, createdAt: true } }),
    prisma.sundayBuffetBooking.findMany({ where, orderBy: { createdAt: "desc" }, select: { email: true, name: true, createdAt: true } }),
    prisma.christmasEveBooking.findMany({ where: { date: { in: XMAS_DATES }, status: { not: "cancelled" } }, select: { email: true } }),
    prisma.mailingContact.findMany({ where: { unsubscribed: true }, select: { email: true } }),
  ]);
  const skip = new Set([...booked, ...unsubbed].map((r) => r.email.trim().toLowerCase()));
  const rows = [...feast, ...buffet].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const byEmail = new Map<string, { email: string; name: string }>();
  for (const r of rows) {
    const key = r.email.trim().toLowerCase();
    if (key && !skip.has(key) && !byEmail.has(key)) byEmail.set(key, { email: r.email.trim(), name: r.name });
  }
  return Array.from(byEmail.values()).sort((a, b) => a.email.toLowerCase().localeCompare(b.email.toLowerCase()));
}

/** GET ?scope=all: how many past Feast and Buffet guests "All past guests" would reach. */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (new URL(req.url).searchParams.get("scope") !== "all") return NextResponse.json({ error: "Unknown scope" }, { status: 400 });
  return NextResponse.json({ total: (await pastGuests()).length });
}

/**
 * POST { subject, message, date?, branch?, offset } everyone booked (one night or both, one branch or both)
 * POST { subject, message, scope: "all", offset }   past Feast and Buffet guests
 * Sends 25 per call; the admin screen calls again with nextOffset until it comes back null.
 */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { subject, message, date, branch, scope, offset: rawOffset } = await req.json().catch(() => ({}));
  if (!subject?.trim() || !message?.trim()) return NextResponse.json({ error: "Subject and message are required" }, { status: 400 });
  const subj = String(subject).slice(0, 150);
  const all = scope === "all";

  const list: { email: string; name: string; signOff: string }[] = all
    ? (await pastGuests()).map((g) => ({ ...g, signOff: "Demi&rsquo;s Restaurant" }))
    : (
        await prisma.christmasEveBooking.findMany({
          where: { date: isXmasDate(date) ? date : { in: XMAS_DATES }, status: { not: "cancelled" }, email: { not: "" }, ...(isXmasBranch(branch) ? { branch } : {}) },
          orderBy: { createdAt: "asc" },
          select: { email: true, name: true, branch: true },
        })
      ).map((b) => ({ email: b.email, name: b.name, signOff: `Demi&rsquo;s Restaurant, ${isXmasBranch(b.branch) ? XMAS_BRANCHES[b.branch].name : ""}` }));
  if (list.length === 0) {
    return NextResponse.json({ error: all ? "No past guests with an email to send to." : "No reservation with an email to send to." }, { status: 400 });
  }

  const offset = Math.max(0, Math.floor(Number(rawOffset) || 0));
  const page = list.slice(offset, offset + PAGE_SIZE);
  // One campaign per send day for the past-guest invite, one for the booked guests, so Link Clicks counts them apart.
  const campaign = all ? `xmas-all-${serviceDate()}` : `xmas-${isXmasDate(date) ? date : "booked"}`;
  let sent = 0, failed = 0;
  for (let i = 0; i < page.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, SEND_GAP_MS));
    const g = page[i];
    const ok = await deliver(g.email, subj, buildHtml(g.name, message, g.email, campaign, g.signOff)).catch(() => false);
    if (ok) sent++; else failed++;
  }
  const next = offset + page.length;
  return NextResponse.json({ sent, failed, total: list.length, nextOffset: next < list.length ? next : null });
}
