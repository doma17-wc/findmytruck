import type { PublicTruck, TruckSchedule } from "./types";

/** Today's calendar date in Europe/Zurich as YYYY-MM-DD. */
export function zurichDateString(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(now);
}

/** Monday (YYYY-MM-DD) of the Europe/Zurich week containing `now`. */
export function zurichWeekStart(now: Date = new Date()): string {
  return addDays(zurichDateString(now), -mondayIndex(zurichDateString(now)));
}

/** 0 = Monday .. 6 = Sunday for a YYYY-MM-DD date. */
export function mondayIndex(date: string): number {
  const d = new Date(`${date}T12:00:00Z`);
  return (d.getUTCDay() + 6) % 7;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The owner said "not out this week" in the weekly check-in. */
export function isOffThisWeek(
  truck: Pick<PublicTruck, "paused_until">,
  now: Date = new Date()
): boolean {
  return Boolean(truck.paused_until) && zurichDateString(now) < String(truck.paused_until);
}

/** Drop the recurring tour while a truck is off this week (dated live pitches stay). */
export function withWeekOff(
  truck: Pick<PublicTruck, "paused_until">,
  schedules: TruckSchedule[],
  now: Date = new Date()
): TruckSchedule[] {
  return isOffThisWeek(truck, now) ? schedules.filter((s) => s.specific_date) : schedules;
}

/** "Mon 14 Dec" style label for a YYYY-MM-DD date. */
export function shortDateLabel(date: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00Z`));
}
