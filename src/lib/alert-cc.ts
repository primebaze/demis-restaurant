import { getClockinStaff, isManagerRole, type ClockinStaff } from "@/lib/clockin";
import { prisma } from "@/lib/prisma";

/**
 * Managers copied in on every new booking email come from the clock-in app:
 * anyone there with the manager role who is still active and has an email.
 * Turn someone off in the clock-in app (they've left) and they stop getting them.
 */

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export type AlertManager = { name: string; email: string | null };

function managersOf(staff: ClockinStaff[]): AlertManager[] {
  return staff
    .filter((s) => s.active && isManagerRole(s.role))
    .map((s) => {
      const e = String(s.email || "").trim().toLowerCase();
      return { name: s.name, email: EMAIL_RE.test(e) ? e : null };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Active managers from the clock-in app, with their email (null if none saved there). */
export async function alertManagers(): Promise<AlertManager[]> {
  return managersOf(await getClockinStaff());
}

/** The last good staff list the site saved (see clockin.ts), for when the clock-in app is slow or down. */
async function savedManagers(): Promise<AlertManager[]> {
  const row = await prisma.meetSetting.findUnique({ where: { key: "clockin_staff_copy" } });
  if (!row) return [];
  const staff = (JSON.parse(row.value) as ClockinStaff[]).map((s) => ({ ...s, role: String(s.role || "").toLowerCase(), active: !!s.active }));
  return managersOf(staff);
}

/**
 * The managers to CC on a booking alert, minus the main address it already goes to.
 * Never throws and never holds a booking up for long: if the clock-in app can't be
 * reached in time, the alert still goes to the main address.
 */
export async function getAlertCc(mainTo?: string): Promise<string[]> {
  const main = (mainTo || "").trim().toLowerCase();
  let managers: AlertManager[] = [];
  try {
    managers = await Promise.race([
      alertManagers(),
      new Promise<AlertManager[]>((_, reject) => setTimeout(() => reject(new Error("timed out")), 3000)),
    ]);
  } catch (error) {
    console.error("[Alerts] Clock-in app not answering, using the last saved staff list", error);
    managers = await savedManagers().catch(() => []);
  }
  const out: string[] = [];
  for (const m of managers) if (m.email && m.email !== main && !out.includes(m.email)) out.push(m.email);
  return out;
}
