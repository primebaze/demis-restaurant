import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { requireMeet } from "@/lib/meet-auth";
import { activePeople } from "@/lib/meet-people";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = "claude-opus-5-5";
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"] as const;

const Read = z.object({
  shifts: z.array(
    z.object({
      day: z.enum(DAYS).describe("Column the name is in."),
      nameOnSheet: z.string().describe("The name exactly as written on the sheet."),
      staffName: z.string().describe("The matching name from the staff list, exactly as written there. Empty if nobody on the list matches."),
      start: z.string().describe("Start time, 24-hour HH:MM. 12pm is 12:00, 12 on its own is 12:00, 4pm is 16:00."),
      end: z.string().describe("Finish time, 24-hour HH:MM. 'close' is 00:00; 12pm as a finish after a 5pm start means midnight, 00:00. Empty if no finish is written."),
      branch: z.enum(["streatham", "cricklewood"]).describe("Yellow or gold rows are Streatham; every other colour is Cricklewood. A name marked (Streatham) is Streatham whatever the row."),
      unsure: z.string().describe("Empty if clear. Otherwise a short reason, e.g. 'text cut off', 'finish time cut off', 'name hard to read'."),
    }),
  ),
});

/**
 * POST { file: base64, mime, week } : read a weekly timetable (a PDF or a photo) and return the
 * shifts on it, matched to the staff list, for a manager to check before anything is saved.
 * Nothing is written to the rota here; the rota page saves the shifts the manager keeps.
 */
export async function POST(req: Request) {
  const me = await requireMeet(true);
  if (!me) return NextResponse.json({ error: "Managers only" }, { status: 403 });
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "Reading timetables isn't set up yet" }, { status: 503 });
  if (!rateLimit(`rota-import:${me.person.id}`, { maxRequests: 10, windowMs: 60 * 60_000 }).success) {
    return NextResponse.json({ error: "That's a lot of timetables in an hour. Try again later." }, { status: 429 });
  }
  const body = await req.json().catch(() => ({}));
  const mime = String(body.mime || "");
  const file = String(body.file || "");
  if (!(TYPES as readonly string[]).includes(mime)) return NextResponse.json({ error: "Send a PDF or a photo (JPEG or PNG)" }, { status: 400 });
  if (!file || file.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(file.slice(0, 200))) return NextResponse.json({ error: "That file is too big or couldn't be read" }, { status: 400 });

  const staff = await activePeople();
  const list = staff.map((s) => `${s.name}${s.role ? ` (${s.role}${s.branch ? `, ${s.branch}` : ""})` : ""}`).join("\n");
  const doc =
    mime === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: file } } as const)
      : ({ type: "image", source: { type: "base64", media_type: mime as "image/jpeg" | "image/png" | "image/webp", data: file } } as const);

  try {
    const client = new Anthropic();
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high", format: betaZodOutputFormat(Read) },
      system:
        "You read weekly staff timetables for Demi's, a restaurant with branches in Cricklewood and Streatham. " +
        "The sheet has days across the top (Mon to Sun) and coloured rows down the left. Each box holds one or more names with times. " +
        "Return one shift per person per day. '+' joins people: 'Stella + Henry 12' is two shifts, both at 12:00; when only the last name has a time, it applies to all of them. " +
        "Never invent people or times. If text is cut off or unclear, still return your best reading and say why in 'unsure'. " +
        "Match names to the staff list by first name (or a clear nickname); leave staffName empty if there is no clear single match.",
      messages: [
        {
          role: "user",
          content: [
            doc,
            { type: "text", text: `Staff list (name, role, home branch):\n${list}\n\nRead every shift on this timetable.` },
          ],
        },
      ],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return NextResponse.json({ error: "Couldn't read that timetable. Try a clearer photo or the PDF." }, { status: 422 });

    const byName = new Map(staff.map((s) => [s.name.toLowerCase(), s]));
    const okTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
    const shifts = response.parsed_output.shifts.map((s) => {
      const p = byName.get(s.staffName.trim().toLowerCase());
      return {
        day: DAYS.indexOf(s.day),
        nameOnSheet: s.nameOnSheet.slice(0, 60),
        staffId: p?.id || 0,
        start: okTime(s.start) ? s.start : "",
        end: okTime(s.end) ? s.end : "",
        endOnSheet: okTime(s.end),
        branch: s.branch,
        unsure: s.unsure.slice(0, 80),
      };
    });
    await prisma.meetLog.create({ data: { action: "rota_import_read", target: String(body.week || "").slice(0, 10), by: `${me.person.name.slice(0, 60)} (${shifts.length} shifts)` } }).catch(() => {});
    return NextResponse.json({ ok: true, shifts, people: staff.map((s) => ({ id: s.id, name: s.name })) });
  } catch (e) {
    console.error(`[rota-import] ${e instanceof Error ? e.message : e}`);
    return NextResponse.json({ error: "Couldn't read that timetable right now. Try again in a minute." }, { status: 502 });
  }
}
