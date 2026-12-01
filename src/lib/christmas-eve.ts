import { serviceDate } from "@/lib/checkin-auth";
import { SITE_URL } from "@/lib/sunday-buffet";
import { prettyDate } from "@/lib/saturday-brunch";

export { prettyDate };

/*
 * Christmas Eve at Demi's, at both branches: one evening, booked like the Sunday
 * Feast (reserve free, pay at the door), with the Sunday Feast menu.
 * Guests pick Cricklewood or Streatham Hill. Bookings: ChristmasEveBooking.
 *
 * Database bits (bookings on/off, spaces per branch) are in christmas-eve-settings.ts.
 *
 * Every detail guests see (date, hours, price, party size) is set here, so a change
 * is a one-line edit. The booking form keeps a copy of ARRIVAL_SLOTS; the
 * experiences test fails if the two drift.
 */

export const XMAS_NAME = "Christmas Eve Feast";
export const XMAS_DATE = "2026-12-24";
export const XMAS_PATH = "/christmas-eve";

export const XMAS_BRANCHES = {
  cricklewood: { key: "cricklewood", name: "Cricklewood", address: "89 Cricklewood Broadway, London NW2 3JG", phone: "020 3904 6977" },
  streatham: { key: "streatham", name: "Streatham Hill", address: "67 Streatham Hill, London SW2 4TX", phone: "020 8213 6357" },
} as const;
export type XmasBranch = keyof typeof XMAS_BRANCHES;
export const BRANCH_KEYS = Object.keys(XMAS_BRANCHES) as XmasBranch[];
export function isXmasBranch(v: unknown): v is XmasBranch {
  return v === "cricklewood" || v === "streatham";
}

/** £ per person: the three courses to share, plus one winter warmer each. */
export const XMAS_PRICE = 30;
export const XMAS_MIN_PARTY = 2;
export const XMAS_MAX_PARTY = 15;

/** Serving 5pm to 10pm. Arrival times guests can pick, the last one at 9:30pm. */
export const XMAS_START = "5pm";
export const XMAS_END = "10pm";
export const ARRIVAL_SLOTS = ["17:00", "17:30", "18:00", "18:30", "19:00", "19:30", "20:00", "20:30", "21:00", "21:30"];
/** Once the last arrival time has passed on the night (London), bookings close. */
export const LAST_ARRIVAL_MIN = 21 * 60 + 30;
/** How long a table is held for, used for the calendar invite. */
export const XMAS_WINDOW_MIN = 120;

export function isArrivalSlot(t: string): boolean {
  return ARRIVAL_SLOTS.includes(t);
}

/** The link in the "are you still coming?" email. */
export function xmasConfirmUrl(token: string): string {
  return `${SITE_URL}${XMAS_PATH}/confirm?token=${encodeURIComponent(token)}`;
}

/** Minutes past midnight in London. */
function londonMinutes(d: Date): number {
  const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .format(d)
    .split(":")
    .map(Number);
  return (h % 24) * 60 + m;
}

/** True once the night has been and gone (after the last arrival on the 24th, London time). */
export function xmasIsOver(now: Date = new Date()): boolean {
  const today = serviceDate(now);
  return today > XMAS_DATE || (today === XMAS_DATE && londonMinutes(now) >= LAST_ARRIVAL_MIN);
}

