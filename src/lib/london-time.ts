/** Today's date in London, "YYYY-MM-DD" (not UTC: right after midnight in summer they differ). */
export function londonToday(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** The time in London now, "HH:MM" (24-hour). */
export function londonHM(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
}
