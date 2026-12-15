import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { sendViaResend, sendRawEmail, isResendConfigured } from "@/lib/email";
import { prettyDate, FEAST_NAME, BRUNCH_ADDRESS } from "@/lib/saturday-brunch";
import { SITE_URL } from "@/lib/sunday-buffet";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const SUBJECT = `Your ${FEAST_NAME} table has been cancelled`;

function esc(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Normal transactional delivery (Resend bookings@ domain, SMTP fallback). NOT the marketing domain. */
async function deliver(to: string, subject: string, html: string): Promise<boolean> {
  if (isResendConfigured() && (await sendViaResend(to, subject, html))) return true;
  return sendRawEmail(to, subject, html);
}

/**
 * The admin's own words (the reason, the apology, any offer) become paragraphs; a blank line
 * starts a new one. {people} becomes this booking's group size, e.g. "all {people} of you".
 */
function messageHtml(message: string, partySize: number): string {
  return message
    .replace(/\{people\}/g, String(partySize))
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 16px;">${esc(p)
      .replace(/\n/g, "<br>")
      // **bold** for the parts that matter (the offer)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")}</p>`)
    .join("\n  ");
}

function cancelEmailHtml(name: string, partySize: number, dateLabel: string, message: string): string {
  const bookUrl = `${SITE_URL}/sunday-feast`;
  return `<!DOCTYPE html><html><body style="margin:0;background:#f0f0f0;font-family:Georgia,serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f0;padding:40px 20px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td align="center" style="padding:36px 40px 20px;">
  <div style="font-family:Georgia,serif;font-size:34px;color:#e8cc9c;letter-spacing:2px;">Demi&rsquo;s</div>
  <div style="font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:3px;color:#999;text-transform:uppercase;margin-top:4px;">Restaurant</div>
</td></tr>
<tr><td style="padding:8px 44px 4px;font-family:Helvetica,Arial,sans-serif;color:#333;font-size:15px;line-height:1.7;">
  <p style="margin:0 0 16px;">Hi ${esc(name) || "there"},</p>
  <p style="margin:0 0 16px;">Your table for <strong>${partySize}</strong> at our ${FEAST_NAME} on <strong>${esc(dateLabel)}</strong> has been cancelled.</p>
  ${messageHtml(message, partySize)}
</td></tr>
<tr><td align="center" style="padding:6px 44px 8px;">
  <a href="${bookUrl}" style="display:inline-block;background:#e3c07a;color:#141210;font-family:Helvetica,Arial,sans-serif;font-size:15px;font-weight:700;text-decoration:none;padding:15px 44px;border-radius:8px;">Book another Sunday</a>
</td></tr>
<tr><td style="padding:14px 44px 36px;font-family:Helvetica,Arial,sans-serif;color:#888;font-size:12px;line-height:1.6;">
  <p style="margin:0 0 6px;">Think this is a mistake? Just reply to this email or give us a call.</p>
  <p style="margin:0;">${esc(BRUNCH_ADDRESS)}.</p>
</td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * POST { id } or { date }, plus { notify, message }: cancel one booking, or every booking
 * still on for that Sunday. With notify, each guest with an email is told, in the admin's words.
 * { preview: true } returns the email for the first booking without changing anything.
 */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const id = body.id ? String(body.id) : "";
  const date = String(body.date || "");
  const notify = !!body.notify;
  const message = String(body.message || "").slice(0, 4000);
  if (!id && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Pick a booking or a Sunday" }, { status: 400 });
  if (notify && !message.trim()) return NextResponse.json({ error: "Write the message for the email first" }, { status: 400 });

  const bookings = await prisma.saturdayBrunchBooking.findMany({
    where: id ? { id, status: { not: "cancelled" } } : { date, status: { not: "cancelled" } },
    orderBy: { createdAt: "asc" },
  });
  if (bookings.length === 0) return NextResponse.json({ error: "Nothing to cancel: already cancelled" }, { status: 404 });

  if (body.preview) {
    const b = bookings[0];
    return NextResponse.json({ subject: SUBJECT, html: cancelEmailHtml(b.name.split(" ")[0], b.partySize, prettyDate(b.date), message) });
  }

  let cancelled = 0, emailed = 0, failed = 0, noEmail = 0;
  for (const b of bookings) {
    await prisma.saturdayBrunchBooking.update({ where: { id: b.id }, data: { status: "cancelled" } });
    cancelled++;
    if (!notify) continue;
    if (!b.email) { noEmail++; continue; }
    const ok = await deliver(b.email, SUBJECT, cancelEmailHtml(b.name.split(" ")[0], b.partySize, prettyDate(b.date), message)).catch(() => false);
    if (ok) emailed++; else failed++;
    if (bookings.length > 1) await new Promise((r) => setTimeout(r, 250)); // gentle on the mail service
  }
  return NextResponse.json({ ok: true, cancelled, emailed, failed, noEmail });
}
