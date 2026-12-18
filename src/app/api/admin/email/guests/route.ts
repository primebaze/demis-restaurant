import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { buildGuestEmailHtml, sendResendBatch, sendByProvider, isResendConfigured } from "@/lib/email";
import { personalize, linkGuestBody, campaignSlug } from "@/lib/marketing";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: { guestId?: string; to?: string; all?: boolean; subject: string; message: string; provider?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { guestId, all, subject, message } = body;
  // Resend only if explicitly chosen AND configured; otherwise SMTP.
  const provider = body.provider === "resend" && isResendConfigured() ? "resend" : "smtp";

  if (!subject?.trim() || subject.trim().length > 200)
    return NextResponse.json({ error: "Subject is required (max 200 chars)" }, { status: 400 });
  if (!message?.trim() || message.trim().length > 5000)
    return NextResponse.json({ error: "Message is required (max 5000 chars)" }, { status: 400 });

  // One email per person: {name} becomes their first name, and every link
  // ({feast}, {buffet}, or a typed web address) is routed through /r so the
  // Link Clicks screen can show who clicked.
  const clickCampaign = campaignSlug(subject.trim());
  const render = (to: string, name: string) =>
    buildGuestEmailHtml(personalize(message.trim(), name), (html) => linkGuestBody(html, to, clickCampaign));

  if (all) {
    const guests = (await prisma.guest.findMany({
      where: { AND: [{ email: { not: null } }, { email: { not: "" } }] },
      select: { email: true, name: true },
    })).map((g) => ({ email: g.email as string, name: g.name }));

    if (guests.length === 0)
      return NextResponse.json({ error: "No guests with email addresses found" }, { status: 400 });

    const subj = subject.trim();
    const campaign = `${subj} · ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;

    if (provider === "resend") {
      // Resend has high limits — send now in batches of 100.
      let sent = 0;
      let failed = 0;
      for (let i = 0; i < guests.length; i += 100) {
        const chunk = guests.slice(i, i + 100).map((g) => ({ email: g.email, html: render(g.email, g.name) }));
        const ok = await sendResendBatch(chunk.map((g) => ({ to: g.email, subject: subj, html: g.html })));
        await prisma.emailLog.createMany({
          data: chunk.map((g) => ({
            recipient: g.email,
            subject: subj,
            type: "bulk",
            provider: "resend",
            status: ok ? "sent" : "failed",
            error: ok ? "" : "resend batch failed",
            bodyHtml: g.html,
            campaign,
            sentAt: ok ? new Date() : null,
          })),
        });
        if (ok) sent += chunk.length;
        else failed += chunk.length;
      }
      return NextResponse.json({ sent, failed, provider: "resend" });
    }

    // SMTP: queue — the keep-alive drain sends at max 15/hour.
    await prisma.emailLog.createMany({
      data: guests.map((g) => ({
        recipient: g.email,
        subject: subj,
        type: "bulk",
        provider: "smtp",
        status: "queued",
        bodyHtml: render(g.email, g.name),
        campaign,
      })),
    });

    return NextResponse.json({ queued: guests.length, provider: "smtp" });
  }

  // Single recipient: by guestId, or a raw `to` address (used by the dashboard icon)
  let recipient = "";
  let recipientName = "";
  let greetingName = "";
  if (guestId) {
    const guest = await prisma.guest.findUnique({ where: { id: guestId }, select: { email: true, name: true } });
    if (!guest) return NextResponse.json({ error: "Guest not found" }, { status: 404 });
    if (!guest.email) return NextResponse.json({ error: "This guest has no email address on file" }, { status: 400 });
    recipient = guest.email;
    recipientName = guest.name;
    greetingName = guest.name;
  } else if (typeof body.to === "string" && body.to.trim()) {
    const to = body.to.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to))
      return NextResponse.json({ error: "Invalid recipient email" }, { status: 400 });
    recipient = to;
    recipientName = to;
    greetingName = ""; // no name on file, so {name} reads "there"
  } else {
    return NextResponse.json({ error: "Provide guestId, to, or all: true" }, { status: 400 });
  }

  const html = render(recipient, greetingName);
  const ok = await sendByProvider(recipient, subject.trim(), html, provider);

  await prisma.emailLog.create({
    data: {
      recipient,
      subject: subject.trim(),
      type: "direct",
      provider,
      status: ok ? "sent" : "failed",
      error: ok ? "" : "send failed",
      bodyHtml: html,
      sentAt: ok ? new Date() : null,
    },
  }).catch(() => {});

  return ok
    ? NextResponse.json({ sent: 1, failed: 0, failures: [], provider })
    : NextResponse.json({ sent: 0, failed: 1, failures: [{ name: recipientName, email: recipient }], provider });
}
