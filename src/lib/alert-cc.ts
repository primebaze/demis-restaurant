import { prisma } from "@/lib/prisma";

/** AppSetting key holding the managers CC'd on every booking alert (JSON array of emails). */
export const ALERT_CC_KEY = "booking_alert_cc";
export const ALERT_CC_MAX = 20;

const EMAIL_RE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

export function isEmail(s: string): boolean {
  return s.length <= 254 && EMAIL_RE.test(s);
}

/** Clean a list: trimmed, lower case, valid, no repeats, at most ALERT_CC_MAX. */
export function cleanEmails(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const v of list) {
    const e = String(v ?? "").trim().toLowerCase();
    if (isEmail(e) && !out.includes(e)) out.push(e);
  }
  return out.slice(0, ALERT_CC_MAX);
}

export async function readAlertCc(): Promise<string[]> {
  const row = await prisma.appSetting.findUnique({ where: { key: ALERT_CC_KEY } });
  if (!row?.value) return [];
  try {
    return cleanEmails(JSON.parse(row.value));
  } catch {
    return [];
  }
}

/**
 * The managers to CC on a booking alert, minus the main address it is already going to.
 * Never throws: if the list can't be read, the alert still goes to the main address.
 */
export async function getAlertCc(mainTo?: string): Promise<string[]> {
  try {
    const main = (mainTo || "").trim().toLowerCase();
    return (await readAlertCc()).filter((e) => e !== main);
  } catch (error) {
    console.error("[Alerts] Could not read the manager CC list", error);
    return [];
  }
}
