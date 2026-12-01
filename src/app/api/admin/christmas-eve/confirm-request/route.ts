import { NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { sendViaResend, sendRawEmail, isResendConfigured } from "@/lib/email";
import { XMAS_DATES, XMAS_NAME, XMAS_BRANCHES, XMAS_START, XMAS_END, isXmasBranch, isXmasDate, xmasConfirmUrl, prettyDate } from "@/lib/christmas-eve";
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

function confirmEmailHtml(name: string, date: string, branch: string, url: string): string {
  const site = isXmasBranch(branch) ? XMAS_BRANCHES[branch] : XMAS_BRANCHES.cricklewood;
  return `<!DOCTYPE html><html><body style="margin:0;background:#f0f0f0;font-family:Georgia,serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f0;padding:40px 20px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td align="center" style="padding:36px 40px 20px;">
  <div style="font-family:Georgia,serif;font-size:34px;color:#e8cc9c;letter-spacing:2px;">Demi&rsquo;s</div>
  <div style="font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:3px;color:#999;text-transform:uppercase;margin-top:4px;">Restaurant</div>
</td></tr>
<tr><td style="padding:8px 44px 8px;font-family:Helvetica,Arial,sans-serif;color:#333;font-size:15px;line-height:1.7;">
  <p style="margin:0 0 16px;">Hi ${esc(name) || "there"},</p>
  <p style="margin:0 0 20px;">We can&rsquo;t wait to see you at our ${XMAS_NAME} at ${site.name} on <strong>${prettyDate(date)}</strong>. Could you let us know you&rsquo;re still coming? It helps us save your table.</p>
</td></tr>
<tr><td align="center" style="padding:6px 44px 8px;">
  <a href="${url}" style="display:inline-block;background:#e3c07a;color:#141210;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;text-decoration:none;padding:15px 44px;border-radius:8px;">Yes, I&rsquo;ll be there</a>
</td></tr>
<tr><td style="padding:14px 44px 36px;font-family:Helvetica,Arial,sans-serif;color:#888;font-size:12px;line-height:1.6;">
  <p style="margin:0 0 6px;">Can&rsquo;t make it? Just call us on ${site.phone} and we&rsquo;ll free up your table.</p>
  <p style="margin:0;">${esc(site.address)} &middot; ${XMAS_START} to ${XMAS_END}.</p>
</td></tr>
</table></td></tr></table></body></html>`;
}

/** POST { date?, branch? } or { id }: email booked guests (one night or both, one branch or both), asking them to confirm they're coming. */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { date, branch, id } = await req.json().catch(() => ({}));

  // With an `id`, just that one guest; otherwise everyone booked (at one branch, or both).
  const bookings = await prisma.christmasEveBooking.findMany({
    where: id
      ? { id: String(id), status: { not: "cancelled" }, email: { not: "" } }
      : { date: isXmasDate(date) ? date : { in: XMAS_DATES }, status: { not: "cancelled" }, email: { not: "" }, ...(isXmasBranch(branch) ? { branch } : {}) },
    select: { id: true, name: true, email: true, date: true, branch: true, confirmToken: true },
  });
  if (bookings.length === 0) return NextResponse.json({ error: "No reservation with an email to send to." }, { status: 400 });

  let sent = 0, failed = 0;
  for (const b of bookings) {
    // A stable token, made the first time we ask.
    let token = b.confirmToken;
    if (!token) {
      token = randomUUID();
      await prisma.christmasEveBooking.update({ where: { id: b.id }, data: { confirmToken: token } });
    }
    const ok = await deliver(b.email, `Confirm your ${XMAS_NAME} table`, confirmEmailHtml(b.name, b.date, b.branch, xmasConfirmUrl(token))).catch(() => false);
    if (ok) {
      sent++;
      await prisma.christmasEveBooking.update({ where: { id: b.id }, data: { confirmSentAt: new Date() } });
    } else {
      failed++;
    }
  }
  return NextResponse.json({ sent, failed, total: bookings.length });
}
