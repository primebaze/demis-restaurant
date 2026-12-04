import type { BulkOrder } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sendRawEmail, sendViaResend, isResendConfigured, type MailAttachment } from "@/lib/email";
import { buildIcs, googleCalendarUrl, londonToUtc, type IcsEvent } from "@/lib/ics";
import { BULK_BRANCHES, longDay, money, windowLabel, itemLines, isBulkBranch, type OrderLine } from "@/lib/bulk-orders";
import { alertEmails, getBulkSettings, orderPayUrl, addHistory } from "@/lib/bulk-orders-server";
import { siteUrl } from "@/lib/bulk-stripe";

/*
 * Christmas bulk order emails, in the same look as the booking confirmations:
 *  - the customer's confirmation (paid, or "pay on the day"), with a calendar invite
 *  - a payment link email for phone orders paid by card link
 *  - the "new order" alert to the admin emails in settings
 */

function esc(s: string): string {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function deliver(to: string, subject: string, html: string, attachments?: MailAttachment[]): Promise<boolean> {
  if (isResendConfigured() && (await sendViaResend(to, subject, html, undefined, attachments))) return true;
  return sendRawEmail(to, subject, html, undefined, attachments);
}

function withTimeout(p: Promise<boolean>, ms = 8000): Promise<boolean> {
  return Promise.race([p, new Promise<boolean>((r) => setTimeout(() => r(false), ms))]);
}

const lines = (o: BulkOrder) => o.items as unknown as OrderLine[];
const branchOf = (o: BulkOrder) => (isBulkBranch(o.branch) ? BULK_BRANCHES[o.branch] : BULK_BRANCHES.cricklewood);

function whereText(o: BulkOrder): string {
  return o.fulfilment === "delivery" ? `${o.address}, ${o.postcode}` : `Pick up from Demi's ${branchOf(o).name}, ${branchOf(o).address}`;
}

function calendarEvent(o: BulkOrder): IcsEvent {
  const what = o.fulfilment === "delivery" ? "Demi's Christmas order delivery" : `Collect your Demi's Christmas order (${branchOf(o).name})`;
  return {
    uid: `bulk-${o.id}@demisrestaurant.co.uk`,
    start: londonToUtc(o.date, o.windowStart),
    end: londonToUtc(o.date, o.windowEnd),
    summary: what,
    description: `Order ${o.code}: ${lines(o).map((l) => `${l.qty} × ${l.name}`).join(", ")}. Questions? Call ${branchOf(o).phone}.`,
    location: o.fulfilment === "delivery" ? `${o.address}, ${o.postcode}` : branchOf(o).address,
    url: siteUrl("/bulk-orders"),
    organizerEmail: "bookings@demisrestaurant.co.uk",
  };
}

function shell(inner: string): string {
  return `<!DOCTYPE html><html><body style="margin:0;background:#f0f0f0;font-family:Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f0f0f0;padding:40px 20px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;">
<tr><td align="center" style="padding:36px 40px 20px;">
  <div style="font-family:Georgia,serif;font-size:34px;color:#c9a86a;letter-spacing:2px;">Demi&rsquo;s</div>
  <div style="font-size:10px;letter-spacing:3px;color:#999;text-transform:uppercase;margin-top:4px;">Restaurant</div>
</td></tr>
<tr><td style="padding:8px 44px 36px;color:#333;font-size:15px;line-height:1.7;">${inner}</td></tr>
</table>
<p style="margin:16px 0 0;font-size:11px;color:#a8a29e;">Demi&rsquo;s Restaurant &middot; ${BULK_BRANCHES.cricklewood.address}</p>
</td></tr></table></body></html>`;
}

function orderTable(o: BulkOrder, totalLabel: string): string {
  const row = (a: string, b: string, bold = false) =>
    `<tr><td style="padding:${bold ? "12px 0 0" : "8px 0"};${bold ? "font-weight:700;" : "border-bottom:1px solid #eee;"}">${a}</td><td style="padding:${bold ? "12px 0 0" : "8px 0"};text-align:right;${bold ? "font-weight:700;" : "border-bottom:1px solid #eee;"}">${b}</td></tr>`;
  return `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px;margin:22px 0 0;">
    ${lines(o).map((l) => row(`${esc(l.name)} &times; ${l.qty} <span style="color:#78716c">(serves ${esc(l.serves)})</span>`, money(l.pricePence * l.qty))).join("")}
    ${o.fulfilment === "delivery" ? row("Delivery", o.deliveryPence ? money(o.deliveryPence) : "Free") : row("Pick up", "Free")}
    ${row(totalLabel, money(o.totalPence), true)}
  </table>
  <p style="margin:22px 0 6px;font-size:14px;font-weight:700;">What&rsquo;s in it</p>
  ${lines(o).map((l) => `<p style="margin:0 0 6px;font-size:13px;color:#57534e;">${esc(l.name)}: ${esc(itemLines(l.items).join(", "))}.</p>`).join("")}`;
}

function whenBlock(o: BulkOrder): string {
  const verb = o.fulfilment === "delivery" ? "Delivered between" : "Ready to collect between";
  return `<div style="background:#faf7f0;border-radius:8px;padding:20px;text-align:center;">
    <div style="font-family:Georgia,serif;font-size:22px;color:#8b0000;">${longDay(o.date)}</div>
    <div style="margin-top:6px;font-size:14px;color:#57534e;">${verb} ${windowLabel(o.windowStart, o.windowEnd)}</div>
    <div style="margin-top:4px;font-size:14px;color:#57534e;">${esc(whereText(o))}</div>
    <div style="margin-top:10px;font-size:13px;color:#78716c;">Order ${o.code}</div>
  </div>`;
}

function button(href: string, text: string, solid = false): string {
  return solid
    ? `<a href="${href}" style="display:inline-block;background:#1c1917;color:#fff;font-size:14px;font-weight:600;text-decoration:none;padding:13px 26px;border-radius:6px;">${text}</a>`
    : `<a href="${href}" style="display:inline-block;border:1px solid #e0a98c;color:#b85e2c;font-size:13px;font-weight:600;text-decoration:none;padding:11px 22px;border-radius:6px;">${text}</a>`;
}

/** The customer's confirmation, sent once the order is paid (or taken as "pay on the day"). */
export async function sendCustomerConfirmation(o: BulkOrder): Promise<boolean> {
  if (!o.email) return false;
  const paid = o.paymentStatus === "paid";
  const ev = calendarEvent(o);
  const html = shell(`
    <p style="margin:0 0 16px;">Hi ${esc(o.name.split(" ")[0])},</p>
    <p style="margin:0 0 18px;">Thank you for your Christmas order. It&rsquo;s <strong>${paid ? "paid and confirmed" : "confirmed"}</strong>, and we&rsquo;ll cook it fresh on the day.${paid ? "" : ` Please pay ${money(o.totalPence)} ${o.fulfilment === "delivery" ? "when it&rsquo;s delivered" : "when you collect"}.`}</p>
    ${whenBlock(o)}
    ${orderTable(o, paid ? "Paid" : "To pay on the day")}
    <div style="margin:24px 0 0;text-align:center;">${button(googleCalendarUrl(ev), "Add to Google Calendar")}</div>
    <p style="margin:24px 0 0;font-size:13px;color:#78716c;">Need to change something? Call ${branchOf(o).phone} at least 24 hours before and quote ${o.code}. A calendar invite is attached.</p>`);
  const ok = await withTimeout(
    deliver(o.email, `Your Christmas bulk order ${o.code} is confirmed`, html, [
      { filename: "demis-christmas-order.ics", content: buildIcs(ev), contentType: "text/calendar; charset=utf-8; method=PUBLISH" },
    ])
  ).catch(() => false);
  if (ok) await prisma.bulkOrder.update({ where: { id: o.id }, data: { confirmationSentAt: new Date() } }).catch(() => {});
  else console.error(`[Bulk orders] Confirmation email FAILED → ${o.email} (${o.code})`);
  return ok;
}

/** For phone orders paid by card: a link to Stripe's secure page. */
export async function sendPaymentLink(o: BulkOrder, by = "system"): Promise<boolean> {
  if (!o.email) return false;
  const url = siteUrl(orderPayUrl(o));
  const html = shell(`
    <p style="margin:0 0 16px;">Hi ${esc(o.name.split(" ")[0])},</p>
    <p style="margin:0 0 18px;">Thanks for ordering by phone. Here&rsquo;s the secure link to pay for your Christmas order.</p>
    ${whenBlock(o)}
    ${orderTable(o, "To pay")}
    <div style="margin:26px 0 0;text-align:center;">${button(url, `Pay ${money(o.totalPence)}`, true)}</div>
    <p style="margin:24px 0 0;font-size:13px;color:#78716c;">You&rsquo;ll get a confirmation as soon as it&rsquo;s paid. Questions? Call ${branchOf(o).phone} and quote ${o.code}.</p>`);
  const ok = await withTimeout(deliver(o.email, `Pay for your Christmas order ${o.code}`, html)).catch(() => false);
  await addHistory(o.id, ok ? `Payment link emailed to ${o.email}` : `Payment link email to ${o.email} FAILED`, by);
  return ok;
}

/** The "new order" alert for the admin emails in settings. */
export async function sendAdminAlert(o: BulkOrder): Promise<void> {
  const s = await getBulkSettings();
  const row = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#78716c;font-size:13px;width:110px;vertical-align:top;">${k}</td><td style="padding:6px 0;color:#111;font-size:14px;">${v}</td></tr>`;
  const payText =
    o.paymentStatus === "paid" ? `${money(o.totalPence)} paid${o.paymentMethod === "card_online" || o.paymentMethod === "card_link" ? " by card (Stripe)" : ""}`
    : o.paymentStatus === "on_the_day" ? `${money(o.totalPence)} to take on the day`
    : `${money(o.totalPence)} not paid yet (card link sent)`;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f4f4f4;font-family:Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 20px;"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:10px;overflow:hidden;">
  <tr><td style="padding:24px 28px 0;font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#78716c;">New Christmas bulk order &middot; ${o.source === "phone" ? "phone order" : "website"}</td></tr>
  <tr><td style="padding:6px 28px 0;font-family:Georgia,serif;font-size:24px;color:#8b0000;">${longDay(o.date)}, ${windowLabel(o.windowStart, o.windowEnd)}</td></tr>
  <tr><td style="padding:14px 28px 24px;"><table width="100%" cellpadding="0" cellspacing="0">
    ${row("Order", o.code)}
    ${row("Customer", `${esc(o.name)} &middot; ${esc(o.phone)}${o.email ? ` &middot; ${esc(o.email)}` : ""}`)}
    ${row(o.fulfilment === "delivery" ? "Delivery" : "Pick up", o.fulfilment === "delivery" ? `${esc(o.address)}, ${esc(o.postcode)}${o.distanceMiles ? ` (${o.distanceMiles} miles, from ${branchOf(o).name})` : ""}` : `Demi&rsquo;s ${branchOf(o).name}`)}
    ${row("Packages", lines(o).map((l) => `${esc(l.name)} &times; ${l.qty}`).join(", "))}
    ${row("Payment", payText)}
    ${o.deliveryNotes ? row("Delivery notes", esc(o.deliveryNotes)) : ""}
    ${row("Notes", o.notes ? esc(o.notes) : "None")}
  </table>
  <div style="margin:18px 0 0;">${button(siteUrl(`/admin/bulk-orders/${o.id}`), "Open the order in admin", true)}</div>
  </td></tr>
</table></td></tr></table></body></html>`;
  const subject = `New Christmas bulk order ${o.code}, ${o.paymentStatus === "paid" ? `paid ${money(o.totalPence)}` : money(o.totalPence)}`;
  const results = await Promise.all(alertEmails(s).map((to) => withTimeout(deliver(to, subject, html)).catch(() => false)));
  if (results.some((r) => !r)) console.error(`[Bulk orders] Admin alert email FAILED for ${o.code}`);
}

/** After payment (or a phone order): customer confirmation and the admin alert, together. */
export async function sendPaidEmails(orderId: string): Promise<void> {
  const o = await prisma.bulkOrder.findUnique({ where: { id: orderId } });
  if (!o) return;
  await Promise.all([o.confirmationSentAt ? Promise.resolve(true) : sendCustomerConfirmation(o), sendAdminAlert(o)]);
}
