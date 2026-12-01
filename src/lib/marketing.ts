import crypto from "crypto";

/**
 * Marketing / email-blast helpers.
 *
 * Sends from the hello.demisrestaurant.co.uk domain so marketing mail is separate
 * from transactional booking mail. A Resend API key is account-level, so the SAME
 * key sends from any verified domain — the "from" address picks the domain.
 *
 * Requires:
 *   MARKETING_EMAIL_FROM       — e.g. "Demi's Restaurant <hello@hello.demisrestaurant.co.uk>"
 *                                (the hello. domain must be verified in your Resend account)
 *   a Resend key               — reuses RESEND_API_KEY; set RESEND_MARKETING_API_KEY only
 *                                if you want a separate/domain-scoped key
 * Optional:
 *   MARKETING_LOGO_URL         — hosted logo image for the email header
 *   UNSUBSCRIBE_SECRET         — falls back to ADMIN_JWT_SECRET
 *   NEXT_PUBLIC_SITE_URL       — used to build unsubscribe links
 */

function resendKey(): string | undefined {
  return process.env.RESEND_MARKETING_API_KEY || process.env.RESEND_API_KEY;
}

const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.demisrestaurant.co.uk").replace(/\/$/, "");
const MARKETING_FROM =
  process.env.MARKETING_EMAIL_FROM || "Demi's Restaurant <hello@hello.demisrestaurant.co.uk>";
const UNSUB_SECRET = process.env.UNSUBSCRIBE_SECRET || process.env.ADMIN_JWT_SECRET || "demis-marketing-fallback";

export function isMarketingConfigured(): boolean {
  return !!resendKey();
}

// ── Unsubscribe tokens (HMAC of the email, no DB lookup needed to verify) ──
export function unsubToken(email: string): string {
  return crypto.createHmac("sha256", UNSUB_SECRET).update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

export function verifyUnsub(email: string, token: string): boolean {
  const expected = unsubToken(email);
  // constant-time compare
  const a = Buffer.from(expected);
  const b = Buffer.from(token || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function unsubscribeUrl(email: string): string {
  const e = encodeURIComponent(email.trim().toLowerCase());
  return `${SITE_URL}/api/mail/unsubscribe?e=${e}&t=${unsubToken(email)}`;
}

// ── Personalisation ──
/** First name for a friendly greeting; "there" when we have no name. */
export function firstName(name: string): string {
  const n = (name || "").trim().split(/\s+/)[0];
  return n || "there";
}

/** Replace {name} / {{name}} (any casing/spacing) with the recipient's first name. */
export function personalize(text: string, name: string): string {
  return text.replace(/\{\{?\s*name\s*\}?\}/gi, firstName(name));
}

// ── Tracked campaign links ──
/**
 * The /vote link for one recipient. Carries the HMAC token, never the address,
 * so nothing identifying leaks into referrer headers or the voting site's logs.
 */
export function voteUrl(email: string): string {
  return `${SITE_URL}/vote?e=${unsubToken(email)}`;
}

/**
 * Automated fetchers, which must not count as people.
 *
 * Two families: mail security scanners that open every link before the human
 * sees it, and the link-preview fetchers messaging apps run when someone shares
 * a URL in a chat. Both were seen in real data — a WhatsApp unfurl landed in the
 * table looking like a genuine click.
 */
export function looksLikeScanner(ua: string): boolean {
  return /bot|crawler|spider|preview|scan|proofpoint|barracuda|mimecast|safelinks|slurp|curl|wget|python-requests|headless|whatsapp|telegram|slack|discord|skype|viber|line-poker|twitterbot|facebookexternalhit|linkedinbot|pinterest|redditbot|embedly|quora|vkshare|outbrain|flipboard|nuzzel|applebot|google-?(?:read|structured)/i.test(
    ua
  );
}

/** Campaign label from a subject line, so clicks group per blast. */
export function campaignSlug(subject: string): string {
  return (
    subject
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "blast"
  );
}

/**
 * Signs a destination so /r can only ever forward to a URL we put in an email.
 * Without this the redirect would be an open redirect: anyone could hand out
 * demisrestaurant.co.uk/r?u=<anything> and borrow our domain's reputation.
 */
export function signDest(url: string): string {
  return crypto.createHmac("sha256", UNSUB_SECRET).update(url).digest("hex").slice(0, 16);
}

export function verifyDest(url: string, sig: string): boolean {
  // Compare BYTE lengths, not string lengths: a multibyte signature of the same
  // character count makes timingSafeEqual throw.
  const a = Buffer.from(signDest(url));
  const b = Buffer.from(sig || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * A tracked link to one of our OWN pages, for emails that point at a public page.
 *
 * The page itself stays untracked — it gets traffic from the website, search and
 * social, none of which says anything about who opened an email. Routing the
 * email's copy of the link through /r is what makes a click attributable, and
 * anyone arriving by any other route is simply not counted.
 */
export function trackedSiteUrl(path: string, campaign: string, email: string): string {
  return trackedUrl(`${SITE_URL}${path}`, campaign, email);
}

/** Placeholders an admin can type in a blast to get a tracked link to our own pages. */
const SITE_PLACEHOLDER_LINKS: Record<string, { path: string; label: string }> = {
  buffet: { path: "/sunday-buffet", label: "book your place" },
  feast: { path: "/sunday-feast", label: "reserve a table" },
  xmas: { path: "/christmas-eve", label: "book your Christmas Eve table" },
  // The Saturday brunch became the Sunday Feast; old saved emails using {brunch} still work.
  brunch: { path: "/sunday-feast", label: "reserve a table" },
};

/** Wraps one outbound link in the redirect that logs the click. */
export function trackedUrl(dest: string, campaign: string, email: string): string {
  const u = Buffer.from(dest, "utf8").toString("base64url");
  return `${SITE_URL}/r?u=${u}&s=${signDest(dest)}&c=${encodeURIComponent(campaign)}&e=${unsubToken(email)}`;
}

/**
 * Rewrites the links in an already-formatted body so clicks are attributable.
 *
 * Runs AFTER formatBody: {vote} contains no HTML characters, so it survives
 * escaping intact, and the anchors inserted here are not re-escaped.
 *
 * Links already on our own domain are left alone — /vote logs its own clicks,
 * and bouncing our own URLs through a redirect would only slow them down.
 */
export function injectTrackedLinks(html: string, email: string, campaign = "blast"): string {
  const anchor = (href: string, label: string) =>
    `<a href="${href}" style="color:#b8862f;text-decoration:underline;">${label}</a>`;

  // {vote} goes through /vote, which logs its own clicks.
  let out = html.replace(/\{\{?\s*vote\s*\}?\}/gi, anchor(voteUrl(email), "Vote for Demi's"));

  // {buffet} / {feast} point at our own public pages, so they go through /r to
  // become attributable. The pages themselves stay untracked.
  out = out.replace(/\{\{?\s*(buffet|feast|brunch|xmas)\s*\}?\}/gi, (_whole, key: string) => {
    const link = SITE_PLACEHOLDER_LINKS[key.toLowerCase()];
    return anchor(trackedSiteUrl(link.path, campaign, email), link.label);
  });

  // Any remaining external link. Our own URLs are left alone: /vote logs itself,
  // and bouncing the rest through a redirect would only slow them down.
  return out.replace(/href="(https?:\/\/[^"]+)"/gi, (whole, url: string) =>
    url.startsWith(SITE_URL) ? whole : `href="${trackedUrl(url, campaign, email)}"`
  );
}

/**
 * For the Guests "Send Email" screen, whose message is plain text escaped into
 * paragraphs with no links at all. Run on those paragraphs, BEFORE the layout is
 * wrapped around them, so the layout's own markup is never touched.
 *
 * Unlike a blast, a web address typed here is tracked even when it is one of our
 * own pages: this screen has no other way to tell whether anyone clicked.
 */
export function linkGuestBody(html: string, email: string, campaign: string): string {
  const style = "color:#b8862f;text-decoration:underline;";
  const linked = html.replace(/https?:\/\/[^\s<]+/g, (raw) => {
    // A full stop or bracket after the address belongs to the sentence, not the link.
    const tail = raw.match(/(?:&[a-z]+;|[.,!?;:)\]])+$/i)?.[0] ?? "";
    const shown = tail ? raw.slice(0, -tail.length) : raw;
    const dest = shown.replace(/&amp;/g, "&");
    // Links that already log themselves, or are personal to the recipient, go direct.
    const direct = /^https?:\/\/(?:www\.)?demisrestaurant\.co\.uk\/(?:vote|r|api)(?:[/?#]|$)/i.test(dest);
    const href = direct ? shown : trackedUrl(dest, campaign, email);
    return `<a href="${href}" style="${style}">${shown}</a>${tail}`;
  });
  // {feast} / {buffet} / {vote}. Everything linked above already points at our own domain.
  return injectTrackedLinks(linked, email, campaign);
}

// ── Body formatting: treat the admin's input as plain text, safely ──
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Turns the admin's plain-text message into safe HTML: paragraphs, line breaks, auto-linked URLs. */
export function formatBody(text: string): string {
  const paras = text.trim().split(/\n{2,}/);
  return paras
    .map((p) => {
      const withBreaks = escapeHtml(p).replace(/\n/g, "<br>");
      const linked = withBreaks.replace(
        /(https?:\/\/[^\s<]+)/g,
        '<a href="$1" style="color:#b8862f;text-decoration:underline;">$1</a>'
      );
      return `<p style="margin:0 0 16px;">${linked}</p>`;
    })
    .join("");
}

// ── Branded email template (matches the booking-confirmation look that lands in the inbox) ──
const SERIF = "'Georgia','Times New Roman',serif";
const SANS = "'Helvetica Neue',Helvetica,Arial,sans-serif";

export function buildMarketingEmail(opts: {
  subject: string;
  bodyHtml: string;
  unsubUrl: string;
  preheader?: string;
}): string {
  const logoUrl = process.env.MARKETING_LOGO_URL;
  const header = logoUrl
    ? `<img src="${logoUrl}" alt="Demi's Restaurant" width="150" style="display:block;margin:0 auto;border:0;">`
    : `<h1 style="margin:0;font-family:${SERIF};font-size:36px;font-weight:400;color:#e8cc9c;letter-spacing:2px;">Demi&rsquo;s</h1>
       <p style="margin:4px 0 0;font-family:${SANS};font-size:10px;text-transform:uppercase;letter-spacing:3px;color:#999;">Restaurant</p>`;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${escapeHtml(opts.subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f0f0f0;font-family:${SERIF};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(opts.preheader || "")}</span>
<table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f0f0f0;padding:40px 20px;">
  <tr><td align="center">
    <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;">

      <!-- Logo header -->
      <tr><td align="center" style="padding:40px 40px 28px;background-color:#fff;border-radius:12px 12px 0 0;">
        ${header}
      </td></tr>

      <!-- Body. No CTA button by design: the message links to wherever it needs to. -->
      <tr><td style="background-color:#fff;padding:8px 40px 36px;font-family:${SANS};font-size:15px;line-height:1.75;color:#333;border-radius:0 0 12px 12px;">
        ${opts.bodyHtml}
      </td></tr>

      <!-- Footer -->
      <tr><td align="center" style="padding:28px 40px 36px;background-color:#f0f0f0;">
        <p style="margin:0;font-family:${SANS};color:#666;font-size:12px;font-weight:700;letter-spacing:0.5px;">Demi&rsquo;s Nigerian Restaurant</p>
        <p style="margin:8px 0 0;font-family:${SANS};color:#999;font-size:11px;line-height:1.7;">
          89 Cricklewood Broadway, London NW2 3JG<br/>
          67 Streatham Hill, London SW2 4TX
        </p>
        <p style="margin:10px 0 0;font-family:${SANS};color:#999;font-size:11px;line-height:1.7;">
          020 3904 6977
          &middot;
          <a href="mailto:bookings@demisrestaurant.co.uk" style="color:#999;text-decoration:none;">bookings@demisrestaurant.co.uk</a>
        </p>
        <p style="margin:16px 0 0;font-family:${SANS};color:#bbb;font-size:10px;line-height:1.7;">
          You&rsquo;re receiving this because you joined Demi&rsquo;s mailing list.
          <a href="${opts.unsubUrl}" style="color:#bbb;text-decoration:underline;">Unsubscribe</a>.
        </p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

/**
 * Plain / personal template — minimal HTML, no images, no button, no logo band.
 * Reads like a normal one-to-one email, which Gmail is far more likely to place
 * in the Primary tab than a designed marketing template.
 */
export function buildPlainEmail(opts: { bodyHtml: string; unsubUrl: string }): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#ffffff;">
<div style="font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#222222;max-width:560px;margin:0 auto;padding:20px;">
  ${opts.bodyHtml}
  <p style="color:#9a9a9a;font-size:12px;line-height:1.6;margin-top:28px;">
    Demi's Nigerian Restaurant &mdash; Cricklewood &amp; Streatham Hill, London.<br>
    020 3904 6977 &middot;
    <a href="${SITE_URL}" style="color:#9a9a9a;">demisrestaurant.co.uk</a> &middot;
    <a href="${opts.unsubUrl}" style="color:#9a9a9a;">Unsubscribe</a>.
  </p>
</div>
</body></html>`;
}

// ── Send via Resend batch (up to 100 per call), personalised unsubscribe headers ──
type Msg = { to: string; subject: string; html: string; unsubUrl: string };

export async function sendMarketingBatch(
  messages: Msg[]
): Promise<{ sent: number; failed: number }> {
  const key = resendKey();
  if (!key) return { sent: 0, failed: messages.length };

  let sent = 0;
  let failed = 0;

  for (let i = 0; i < messages.length; i += 100) {
    const chunk = messages.slice(i, i + 100);
    try {
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify(
          chunk.map((m) => ({
            from: MARKETING_FROM,
            to: m.to,
            subject: m.subject,
            html: m.html,
            headers: {
              "List-Unsubscribe": `<${m.unsubUrl}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }))
        ),
      });
      if (res.ok) sent += chunk.length;
      else failed += chunk.length;
    } catch {
      failed += chunk.length;
    }
  }

  return { sent, failed };
}
