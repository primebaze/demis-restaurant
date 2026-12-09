import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { currentMeetState } from "@/lib/meet-auth";
import { getClientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST { message, stack, path, kind } : a phone hit an error in the meetings app (the screen
 * went blank, or something failed quietly). Saved as a short line in MeetLog ("client_error"),
 * so problems people only describe as "a white screen" can be traced to the page and the cause.
 */
export async function POST(req: Request) {
  const ip = getClientIp(req);
  if (!rateLimit(`meet-client-error:${ip}`, { maxRequests: 20, windowMs: 10 * 60_000 }).success) return NextResponse.json({ ok: true });
  const b = await req.json().catch(() => ({}));
  const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7e£]/g, "").slice(0, n);
  const who = await currentMeetState().then((s) => (s.state === "approved" ? `${s.person.id}` : s.state)).catch(() => "?");
  const stack = clip(String(b.stack || "").split(/\n/).slice(0, 3).join(" < "), 260);
  const line = [`who=${who}`, `kind=${clip(b.kind, 20)}`, `msg=${clip(b.message, 200)}`, stack && `at=${stack}`, `ua=${clip(req.headers.get("user-agent"), 90)}`].filter(Boolean).join(" ");
  await prisma.meetLog.create({ data: { action: "client_error", target: clip(b.path, 120) || "?", by: line.slice(0, 600) } }).catch(() => {});
  return NextResponse.json({ ok: true });
}
