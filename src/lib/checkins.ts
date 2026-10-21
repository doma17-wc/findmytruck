/**
 * Weekly owner check-ins: shared helpers for the cron route (e-mail) and the
 * public /confirm page. Pure, no React.
 */
import type { TruckSchedule } from "./types";
import { computeTruckDayPlan, getMondayFirstDay, zurichCalendarDate } from "./geo";

export const DAY_DE = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
export const DAY_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export interface WeekDayPlan {
  dayIndex: number; // 0 = Mon
  dateLabel: string; // "21.10."
  stops: { location: string; start: string; end: string }[];
}

/** Monday..Sunday of the current Europe/Zurich week with every stop that runs. */
export function currentWeekPlan(schedules: TruckSchedule[], now: Date = new Date()): WeekDayPlan[] {
  const today = zurichCalendarDate(now);
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - getMondayFirstDay(today));
  const days: WeekDayPlan[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const plan = computeTruckDayPlan(schedules, date);
    days.push({
      dayIndex: i,
      dateLabel: `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.`,
      stops: (plan?.all ?? []).map((s) => ({
        location: s.schedule.location_name.trim(),
        start: s.start,
        end: s.end,
      })),
    });
  }
  return days;
}

export const hasAnyStop = (week: WeekDayPlan[]) => week.some((d) => d.stops.length > 0);
