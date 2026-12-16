import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAlertCc } from "@/lib/alert-cc";
import {
  XMAS_NAME, XMAS_DATES_LABEL, XMAS_BRANCHES, XMAS_PRICE, XMAS_MIN_PARTY, XMAS_MAX_PARTY, XMAS_START, XMAS_END,
  XMAS_WINDOW_MIN, XMAS_PATH, ARRIVAL_SLOTS, isArrivalSlot, isXmasBranch, isXmasDate, prettyDate, type XmasBranch,
} from "@/lib/christmas-eve";
import { xmasAvailability } from "@/lib/christmas-eve-settings";
import { addMinutes } from "@/lib/saturday-brunch";
import { sendRawEmail, sendViaResend, isResendConfigured, type MailAttachment } from "@/lib/email";
import { buildIcs, googleCalendarUrl, londonToUtc, type IcsEvent } from "@/lib/ics";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
import { parseHeardFrom, heardFromLabel } from "@/lib/heard-from";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Max reservations accepted from one IP per hour (blocks scripted floods).
const RESERVE_RATE_LIMIT = { maxRequests: 5, windowMs: 60 * 60 * 1000 };

function esc(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Send via Resend when configured, else SMTP. Reports whether it worked. */
async function deliver(to: string, subject: string, html: string, attachments?: MailAttachment[], cc?: string[]): Promise<boolean> {
  if (isResendConfigured() && (await sendViaResend(to, subject, html, undefined, attachments, cc))) return true;
  return sendRawEmail(to, subject, html, undefined, attachments, cc);
}

/** Cap how long a hung mail server can stall the booking response. */
function withTimeout(p: Promise<boolean>, ms = 8000): Promise<boolean> {
  return Promise.race([p, new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
}

/** The guest's table as a calendar event, from arrival. */
function xmasEvent(o: { id: string; date: string; branch: XmasBranch; arrivalTime: string; partySize: number }): IcsEvent {
  const start = o.arrivalTime || ARRIVAL_SLOTS[0];
  const site = XMAS_BRANCHES[o.branch];
  return {
    uid: `xmas-${o.id}@demisrestaurant.co.uk`,
    start: londonToUtc(o.date, start),
    end: londonToUtc(o.date, addMinutes(start, XMAS_WINDOW_MIN)),
    summary: `${XMAS_NAME} at Demi's ${site.name}`,
    description: `${XMAS_NAME}, party of ${o.partySize}, arriving ${start}. £${XMAS_PRICE} per person, paid at the door.`,
    location: site.address,
    url: `https://www.demisrestaurant.co.uk${XMAS_PATH}`,
    organizerEmail: "bookings@demisrestaurant.co.uk",
  };
}

/** GET: can guests book, and how many spaces are left. */
export async function GET() {
  const a = await xmasAvailability();
  return NextResponse.json(
    {
      bookingsOpen: a.open && !a.over,
      over: a.over,
      // Each night (passed nights left out), and per branch: spaces left (null = no limit), sold out.
      nights: a.nights
        .filter((n) => !n.over)
        .map((n) => ({
          date: n.date,
          prettyDate: n.prettyDate,
          soldOut: n.soldOut,
          branches: n.branches.map((b) => ({ branch: b.branch, name: b.name, address: b.address, spotsLeft: b.spotsLeft, soldOut: b.soldOut })),
        })),
      allSoldOut: a.nights.filter((n) => !n.over).every((n) => n.soldOut),
      datesLabel: XMAS_DATES_LABEL,
      price: XMAS_PRICE,
      minParty: XMAS_MIN_PARTY,
      maxParty: XMAS_MAX_PARTY,
      arrivalSlots: ARRIVAL_SLOTS,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** POST: reserve a table for Christmas Eve. */
export async function POST(req: Request) {
  const a = await xmasAvailability();
  // Checked first, so a page left open from before bookings closed can't get through.
  if (a.over) return NextResponse.json({ error: "Christmas Eve bookings have closed." }, { status: 403 });
  if (!a.open) return NextResponse.json({ error: "Christmas Eve bookings are closed at the moment." }, { status: 403 });

  const body = await req.json().catch(() => ({}));

  // Honeypot: a hidden field real users never fill.
  if (String(body.website || "").trim()) {
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 400 });
  }

  const ip = getClientIp(req);
  const limit = rateLimit(`xmas:${ip}`, RESERVE_RATE_LIMIT);
  if (!limit.success) {
    return NextResponse.json(
      { error: "Too many reservations from this device. Please try again in a little while, or give us a call." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.resetMs / 1000)) } }
    );
  }

  // Cloudflare Turnstile, only enforced when the secret is configured.
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY;
  if (turnstileSecret) {
    const token = String(body.turnstileToken || "");
    if (!token) return NextResponse.json({ error: "Please complete the verification and try again." }, { status: 400 });
    try {
      const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ secret: turnstileSecret, response: token, remoteip: ip }),
      });
      const outcome = (await verify.json()) as { success?: boolean };
      if (!outcome.success) return NextResponse.json({ error: "Verification failed. Please try again." }, { status: 400 });
    } catch {
      return NextResponse.json({ error: "Could not verify. Please try again." }, { status: 400 });
    }
  }

  const name = String(body.name || "").trim().slice(0, 80);
  const email = String(body.email || "").trim().toLowerCase().slice(0, 120);
  const phone = String(body.phone || "").trim().slice(0, 30);
  const requestedParty = parseInt(body.partySize) || 0;
  const partySize = Math.min(XMAS_MAX_PARTY, Math.max(XMAS_MIN_PARTY, requestedParty));
  const arrivalTime = String(body.arrivalTime || "").trim();
  const heardFrom = parseHeardFrom(body.heardFrom);
  const source = body.source === "popup" ? "popup" : "";
  const branch = body.branch;
  const date = body.date;

  if (!isXmasDate(date)) return NextResponse.json({ error: "Please choose a night" }, { status: 400 });
  if (!isXmasBranch(branch)) return NextResponse.json({ error: "Please choose Cricklewood or Streatham Hill" }, { status: 400 });
  if (!name) return NextResponse.json({ error: "Please enter your name" }, { status: 400 });
  if (!phone) return NextResponse.json({ error: "Please enter your phone number" }, { status: 400 });
  if ((phone.match(/\d/g) || []).length < 7) return NextResponse.json({ error: "Please enter a valid phone number" }, { status: 400 });
  if (!email) return NextResponse.json({ error: "Please enter your email" }, { status: 400 });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "Please enter a valid email" }, { status: 400 });
  if (!isArrivalSlot(arrivalTime)) return NextResponse.json({ error: "Please choose what time you'll arrive" }, { status: 400 });
  if (requestedParty < XMAS_MIN_PARTY) {
    return NextResponse.json({ error: `Christmas Eve tables are for ${XMAS_MIN_PARTY} or more people.` }, { status: 400 });
  }
  if (requestedParty > XMAS_MAX_PARTY) {
    return NextResponse.json({ error: `For more than ${XMAS_MAX_PARTY} people, please give us a call.` }, { status: 400 });
  }

  const site = XMAS_BRANCHES[branch];
  const night = a.nights.find((n) => n.date === date)!;
  const day = night.prettyDate;
  if (night.over) return NextResponse.json({ error: `${day} has passed. Please pick another night.` }, { status: 400 });
  const avail = night.branches.find((b) => b.branch === branch)!;
  if (avail.soldOut) return NextResponse.json({ error: `${site.name} is fully booked on ${day}.` }, { status: 409 });
  if (avail.spotsLeft !== null && partySize > avail.spotsLeft) {
    return NextResponse.json({ error: `Only ${avail.spotsLeft} space${avail.spotsLeft === 1 ? "" : "s"} left at ${site.name} on ${day}.` }, { status: 409 });
  }

  // One booking per email per night, at either branch.
  const already = await prisma.christmasEveBooking.findFirst({
    where: { date, email, status: { not: "cancelled" } },
    select: { id: true },
  });
  if (already) {
    return NextResponse.json(
      { error: `You've already got a table on ${day}. To change it, give us a call.` },
      { status: 409 }
    );
  }

  const booking = await prisma.christmasEveBooking.create({
    data: { date, branch, name, email, phone, partySize, arrivalTime, pricePerHead: XMAS_PRICE, heardFrom, source, ip },
  });

  // Must be awaited: Vercel freezes the function once the response is returned.
  const ev = xmasEvent({ id: booking.id, date, branch, arrivalTime, partySize });
  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || "bookings@demisrestaurant.co.uk";
  const adminCc = await getAlertCc(adminEmail);
  const [guestSent, adminSent] = await Promise.all([
    withTimeout(
      deliver(email, `Your ${XMAS_NAME} table is confirmed`, guestEmailHtml({ name, date, branch, partySize, arrivalTime, calendarUrl: googleCalendarUrl(ev) }), [
        { filename: "demis-christmas-eve.ics", content: buildIcs(ev), contentType: "text/calendar; charset=utf-8; method=PUBLISH" },
      ])
    ).catch(() => false),
    withTimeout(
      deliver(adminEmail, `New ${XMAS_NAME} reservation · ${day} · ${site.name} · ${name} (party of ${partySize}, ${arrivalTime})`, adminEmailHtml({ name, email, phone, date, branch, partySize, arrivalTime, heardFrom }), undefined, adminCc)
    ).catch(() => false),
  ]);
  if (!guestSent) console.error(`[Christmas Eve] Guest confirmation email FAILED → ${email}`);
  if (!adminSent) console.error(`[Christmas Eve] Admin notification email FAILED → ${adminEmail}`);

  return NextResponse.json({
    id: booking.id,
    date,
    prettyDate: day,
    branchName: site.name,
    partySize,
    arrivalTime,
    pricePerHead: XMAS_PRICE,
    address: site.address,
  });
}

function adminEmailHtml(o: { name: string; email: string; phone: string; date: string; branch: XmasBranch; partySize: number; arrivalTime: string; heardFrom: string }): string {
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 0;color:#888;font-size:13px;width:120px;">${k}</td><td style="padding:6px 0;color:#111;font-size:14px;font-weight:600;">${v}</td></tr>`;
  return `<!DOCTYPE html><html><body style="margin:0;background:#f4f4f4;font-family:Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 20px;"><tr><td align="center">
<table width="520" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:10px;overflow:hidden;">
  <tr><td style="background:#141210;padding:18px 28px;color:#e8cc9c;font-size:14px;font-weight:700;letter-spacing:1px;">NEW CHRISTMAS EVE RESERVATION</td></tr>
  <tr><td style="padding:22px 28px;"><table width="100%" cellpadding="0" cellspacing="0">
    ${row("Branch", XMAS_BRANCHES[o.branch].name)}
    ${row("Name", esc(o.name))}
    ${row("Party size", String(o.partySize))}
    ${row("Price", `&pound;${XMAS_PRICE} pp (&pound;${XMAS_PRICE * o.partySize} total)`)}
    ${row("Arriving", esc(o.arrivalTime))}
    ${row("Date", prettyDate(o.date))}
    ${row("Email", esc(o.email))}
    ${row("Phone", esc(o.phone))}
    ${row("Heard about us", heardFromLabel(o.heardFrom) || "Not said")}
  </table></td></tr>
</table></td></tr></table></body></html>`;
}

function guestEmailHtml(o: { name: string; date: string; branch: XmasBranch; partySize: number; arrivalTime: string; calendarUrl: string }): string {
  const site = XMAS_BRANCHES[o.branch];
  return `<!DOCTYPE html><html><body style="margin:0;background:#f0f0f0;font-family:Georgia,serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f0;padding:40px 20px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td align="center" style="padding:36px 40px 24px;">
  <div style="font-family:Georgia,serif;font-size:34px;color:#e8cc9c;letter-spacing:2px;">Demi&rsquo;s</div>
  <div style="font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:3px;color:#999;text-transform:uppercase;margin-top:4px;">Restaurant</div>
</td></tr>
<tr><td style="padding:8px 44px 36px;font-family:Helvetica,Arial,sans-serif;color:#333;font-size:15px;line-height:1.7;">
  <p style="margin:0 0 16px;">Hi ${esc(o.name)},</p>
  <p style="margin:0 0 16px;">Your table for our ${XMAS_NAME} at ${site.name} is <strong>confirmed</strong>. We can't wait to celebrate with you.</p>
  <table width="100%" style="background:#faf7f0;border-radius:8px;margin:0 0 16px;"><tr><td style="padding:20px;text-align:center;">
    <div style="font-family:Georgia,serif;font-size:22px;color:#8b0000;">${prettyDate(o.date)}</div>
    <div style="font-size:13px;color:#666;margin-top:6px;">Party of ${o.partySize} &middot; arriving ${esc(o.arrivalTime)}</div>
    <div style="font-size:13px;color:#666;margin-top:4px;">${XMAS_NAME} &mdash; &pound;${XMAS_PRICE} per person, paid at the door</div>
    <div style="font-size:13px;color:#666;margin-top:4px;">Served ${XMAS_START} to ${XMAS_END}</div>
  </td></tr></table>
  <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px;"><tr><td align="center">
    <a href="${o.calendarUrl}" style="display:inline-block;border:1px solid #e0a98c;color:#b85e2c;font-family:Helvetica,Arial,sans-serif;font-size:13px;font-weight:600;text-decoration:none;padding:11px 22px;border-radius:6px;">Add to Google Calendar</a>
  </td></tr></table>
  <p style="margin:0;color:#666;font-size:13px;">${site.address}. Questions? Call us on ${site.phone}. See you then!</p>
</td></tr>
</table></td></tr></table></body></html>`;
}
