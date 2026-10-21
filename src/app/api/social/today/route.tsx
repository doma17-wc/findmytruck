import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { CARD_H, CARD_W, TodayCard, loadFonts, type TodayRow } from "@/lib/social/cards";
import { computeTruckDayPlan, distanceKm, zurichCalendarDate } from "@/lib/geo";
import { CITIES } from "@/lib/cities";
import type { TruckSchedule } from "@/lib/types";

/**
 * GET /api/social/today?date=YYYY-MM-DD&city=zurich  ->  1080x1350 PNG
 *
 * "Out today" card for Instagram. Only trucks whose owner confirmed (or
 * edited) this week's tour are shown, so we never send people to an empty
 * spot. Returns 404 when fewer than `min` (default 3) trucks qualify; the
 * daily social task then posts a truck spotlight instead.
 */
export const runtime = "edge";
export const dynamic = "force-dynamic";

const DAY_EN = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTH_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parseDate(raw: string | null): Date {
  const m = raw?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return zurichCalendarDate(new Date());
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const date = parseDate(sp.get("date"));
  const city = CITIES[sp.get("city") ?? "zurich"] ?? CITIES.zurich;
  const radius = Number(sp.get("km") ?? 25);
  const min = Number(sp.get("min") ?? 3);
  const dow = (date.getDay() + 6) % 7;
  const dayLabel = `${DAY_EN[dow]} ${date.getDate()} ${MONTH_EN[date.getMonth()]}`;

  const { data: ids } = await supabase.rpc("social_confirmed_truck_ids");
  const truckIds = ((ids ?? []) as { truck_id: string }[]).map((r) => r.truck_id);
  if (truckIds.length === 0) return new Response("no confirmed trucks", { status: 404 });

  const [{ data: trucks }, { data: scheds }] = await Promise.all([
    supabase.from("trucks").select("id, name, cuisine_type").in("id", truckIds),
    supabase.from("truck_schedules").select("*").in("truck_id", truckIds),
  ]);

  const byTruck = new Map<string, TruckSchedule[]>();
  for (const s of (scheds ?? []) as TruckSchedule[]) {
    byTruck.set(s.truck_id, [...(byTruck.get(s.truck_id) ?? []), s]);
  }

  const rows: (TodayRow & { sort: string })[] = [];
  for (const t of (trucks ?? []) as { id: string; name: string; cuisine_type: string[] | null }[]) {
    const plan = computeTruckDayPlan(byTruck.get(t.id) ?? [], date);
    if (!plan) continue;
    const s = plan.primary.schedule;
    if (distanceKm(city.center[1], city.center[0], s.location_lat, s.location_lng) > radius) continue;
    rows.push({
      name: t.name,
      location: s.location_name.trim(),
      time: `${plan.primary.start}–${plan.primary.end}`,
      cuisine: t.cuisine_type?.find((c) => c && c !== "Other") ?? null,
      sort: plan.primary.start,
    });
  }

  if (rows.length < min) return new Response(`only ${rows.length} trucks`, { status: 404 });
  rows.sort((a, b) => a.sort.localeCompare(b.sort) || a.name.localeCompare(b.name));

  const shown = rows.slice(0, 5);
  return new ImageResponse(
    <TodayCard city={city.name} dayLabel={dayLabel} rows={shown} more={rows.length - shown.length} />,
    { width: CARD_W, height: CARD_H, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=600" } }
  );
}
