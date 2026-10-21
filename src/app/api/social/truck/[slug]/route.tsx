import { ImageResponse } from "next/og";
import type { NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { CARD_H, CARD_W, TruckCard, loadFonts } from "@/lib/social/cards";
import { summarizeWeeklyTour } from "@/lib/tour";
import type { TruckSchedule } from "@/lib/types";

/**
 * GET /api/social/truck/<slug>?photo=<index>  ->  1080x1350 PNG spotlight card.
 * Only for claimed trucks: their photos and menu were added by the owner.
 */
export const runtime = "edge";
export const dynamic = "force-dynamic";

interface MenuRow {
  name?: string;
  price?: number | null;
  sold_out?: boolean;
}

export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const { data: truck } = await supabase
    .from("trucks")
    .select("id, slug, name, cover_photo_url, cuisine_type, food_type, menu_items, is_claimed, is_active, paused")
    .eq("slug", params.slug)
    .maybeSingle();

  if (!truck || !truck.is_claimed || !truck.is_active || truck.paused) {
    return new Response("not available", { status: 404 });
  }

  const [{ data: photos }, { data: scheds }] = await Promise.all([
    supabase.from("truck_photos").select("url, sort_order").eq("truck_id", truck.id).order("sort_order"),
    supabase.from("truck_schedules").select("*").eq("truck_id", truck.id),
  ]);

  const gallery = [truck.cover_photo_url, ...(photos ?? []).map((p: { url: string }) => p.url)].filter(Boolean) as string[];
  const idx = Math.max(0, Number(req.nextUrl.searchParams.get("photo") ?? 0) || 0);
  const photoUrl = gallery.length ? gallery[idx % gallery.length] : null;

  const tags = [...(truck.cuisine_type ?? []), ...(truck.food_type ?? [])].filter(
    (t: string, i: number, a: string[]) => t && t !== "Other" && a.indexOf(t) === i
  );
  const menu = ((truck.menu_items ?? []) as MenuRow[])
    .filter((m) => m.name && !m.sold_out)
    .map((m) => ({ name: m.name as string, price: typeof m.price === "number" ? m.price : null }))
    .sort((a, b) => Number(b.price != null) - Number(a.price != null));

  const tour = summarizeWeeklyTour((scheds ?? []) as TruckSchedule[], -1).groups.map((g) => ({
    days: g.daysLabel,
    place: g.locationName,
    time: g.timeLabel,
  }));

  return new ImageResponse(
    <TruckCard d={{ name: truck.name, photoUrl, tags, menu, tour, slug: truck.slug }} />,
    { width: CARD_W, height: CARD_H, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=600" } }
  );
}
