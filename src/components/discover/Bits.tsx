import { Star } from "lucide-react";
import type { NextAppearance as NextUp, TruckStatus } from "@/lib/geo";
import { timeToMinutes, zurichMinutesNow } from "@/lib/geo";
import { useLang, weekdayName, type Lang } from "@/lib/i18n";
import type { DayPlan, TruckRating } from "./types";

/** How soon "opens in X min" gives way to "opens at HH:MM". */
const SOON_THRESHOLD_MIN = 90;

/** Monday, noon UTC — a fixed weekday-0 anchor. Picking a weekday NAME only
 *  needs a calendar day-of-week, not a real instant, so anchoring at noon UTC
 *  (never within a few hours of a date rollover in any real timezone) keeps
 *  the lookup correct regardless of the runtime's or visitor's own timezone. */
const WEEKDAY_ANCHOR_UTC_MS = Date.UTC(2024, 0, 1, 12);

function weekdayRefDate(mondayFirstDayOfWeek: number): Date {
  return new Date(WEEKDAY_ANCHOR_UTC_MS + mondayFirstDayOfWeek * 86_400_000);
}

function rangeLabel(start: string, end: string): string {
  if (start && end) return `${start}–${end}`;
  return start || end || "";
}

/** Small star + score, used on cards and in the detail sheet. */
export function RatingBadge({
  rating,
  size = "sm",
}: {
  rating: TruckRating | null;
  size?: "sm" | "lg";
}) {
  if (!rating || rating.count === 0) return null;
  const lg = size === "lg";
  return (
    <span
      className={`inline-flex items-center gap-1 font-mono font-bold text-ink ${
        lg ? "text-base" : "text-xs"
      }`}
    >
      <Star
        className={lg ? "h-4 w-4" : "h-3.5 w-3.5"}
        fill="#F59E0B"
        color="#F59E0B"
      />
      {rating.avg.toFixed(1)}
      <span className="font-sans font-medium text-muted">({rating.count})</span>
    </span>
  );
}

/**
 * Forward-looking "when they're next out" line for a closed truck — just the
 * day and time range ("Heute 11:30–13:30", "Morgen 11:30–13:30", "Fr
 * 11:30–13:30"). Renders nothing when there's no known next appearance.
 */
export function NextUpLine({
  next,
  className = "",
}: {
  next: NextUp | null | undefined;
  className?: string;
}) {
  const { lang, t } = useLang();
  if (!next) return null;

  const dayLabel =
    next.daysAhead === 0
      ? t("today")
      : next.daysAhead === 1
      ? t("tomorrow")
      : weekdayName(weekdayRefDate(next.dayOfWeek), lang, "short");

  return (
    <p className={`text-[12px] font-medium text-ink-soft ${className}`}>
      {dayLabel} {rangeLabel(next.start, next.end)}
    </p>
  );
}

/**
 * Soft-green "planned for this day" badge shown when the day selector is set to
 * a specific day (not Today). Carries the planned hours; live open/boosted
 * treatment does not apply on a non-today view.
 */
export function DayPlanBadge({
  plan,
  className = "",
}: {
  plan: DayPlan;
  className?: string;
}) {
  const { lang } = useLang();
  const day = weekdayName(plan.date, lang, "short");
  const range = plan.slotsLabel ?? rangeLabel(plan.start, plan.end);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full bg-green-100 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-green-700 ring-1 ring-inset ring-green-500/25 ${className}`}
    >
      {plan.fromEvent && <span className="normal-case">🎪</span>}
      {day}
      {range && ` · ${range}`}
    </span>
  );
}

interface StatusPillProps {
  status: TruckStatus;
  unclaimed?: boolean;
  className?: string;
}

/** Closed-tier badge text: how far off (and how soon) the next slot is. */
function closedBadgeLabel(
  next: NextUp | null | undefined,
  t: (key: string, vars?: Record<string, string | number>) => string,
  lang: Lang
): string {
  if (!next) return t("planned"); // no schedule at all yet
  if (next.daysAhead === 0) {
    const minutesUntil = timeToMinutes(next.start) - zurichMinutesNow();
    return minutesUntil <= SOON_THRESHOLD_MIN
      ? t("opensInMin", { min: Math.max(0, minutesUntil) })
      : t("opensAt", { time: next.start });
  }
  const day =
    next.daysAhead === 1 ? t("tomorrow") : weekdayName(weekdayRefDate(next.dayOfWeek), lang, "short");
  return t("opensOnDay", { day, time: next.start });
}

/**
 * The three-tier status badge:
 *   Boosted — bright green, pulsing beacon
 *   Open    — soft green, "Geöffnet bis HH:MM"
 *   Closed  — grey, time-aware ("Öffnet in X Min" / "Öffnet um HH:MM" / "Fr 11:30")
 */
export function StatusPill({ status, unclaimed, className = "" }: StatusPillProps) {
  const { t, lang } = useLang();
  if (unclaimed) {
    return (
      <span
        className={`inline-flex items-center rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-neutral-600 shadow-sm ${className}`}
      >
        Unclaimed
      </span>
    );
  }

  const { tier } = status;
  const label =
    tier === "closed"
      ? closedBadgeLabel(status.next, t, lang)
      : tier === "open"
      ? t("openUntil", { time: status.openUntil ?? "" })
      : status.label;
  const tone =
    tier === "boosted"
      ? "bg-[#16a34a] text-white"
      : tier === "open"
      ? "bg-green-100 text-green-700 ring-1 ring-inset ring-green-500/25"
      : "bg-neutral-200 text-neutral-600";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide shadow-sm ${tone} ${className}`}
    >
      {tier === "boosted" && (
        <span className="relative flex h-1.5 w-1.5 text-white/90">
          <span className="live-beacon absolute inset-0" />
          <span className="relative h-1.5 w-1.5 rounded-full bg-current" />
        </span>
      )}
      {label}
    </span>
  );
}
