import { NextResponse, type NextRequest } from "next/server";
import { supabase } from "@/lib/supabase";
import { notifyOwnerCheckin } from "@/lib/email";
import { currentWeekPlan, DAY_DE, DAY_EN } from "@/lib/checkins";
import type { TruckSchedule } from "@/lib/types";

/**
 * Weekly owner check-in mailer. Called by pg_cron (Supabase) on Monday
 * ("weekly") and Wednesday ("nudge") mornings.
 *
 * Auth: the `x-cron-secret` header is checked inside the database against the
 * Vault secret `fmt_cron_secret` (see migration 0025), so a wrong secret gets
 * nothing and nothing is sent. Re-running is safe: each truck gets at most one
 * mail per kind per week, and rows already sent are skipped.
 *
 * Body: { "kind": "weekly" | "nudge", "previewTo"?: string }
 * previewTo sends ONE sample (the first truck) to that address and marks
 * nothing as sent. Used for testing.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface PreparedRow {
  checkin_id: string;
  token: string;
  email: string;
  truck_id: string;
  truck_name: string;
  truck_slug: string;
}

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret") ?? "";
  let body: { kind?: string; previewTo?: string } = {};
  try {
    body = await req.json();
  } catch {
    /* empty body */
  }
  const kind = body.kind === "nudge" ? "nudge" : "weekly";

  const { data, error } = await supabase.rpc("checkin_prepare", { p_secret: secret, p_kind: kind });
  if (error) {
    const forbidden = /forbidden/i.test(error.message);
    return NextResponse.json({ ok: false, error: forbidden ? "forbidden" : error.message }, { status: forbidden ? 401 : 500 });
  }

  const rows = (data ?? []) as PreparedRow[];
  const preview = typeof body.previewTo === "string" && body.previewTo.includes("@") ? body.previewTo : null;
  const batch = preview ? rows.slice(0, 1) : rows;
  if (batch.length === 0) return NextResponse.json({ ok: true, kind, sent: 0, pending: 0 });

  const truckIds = [...new Set(batch.map((r) => r.truck_id))];
  const { data: schedData } = await supabase.from("truck_schedules").select("*").in("truck_id", truckIds);
  const byTruck = new Map<string, TruckSchedule[]>();
  for (const s of (schedData ?? []) as TruckSchedule[]) {
    const list = byTruck.get(s.truck_id) ?? [];
    list.push(s);
    byTruck.set(s.truck_id, list);
  }

  const sentIds: string[] = [];
  const failed: string[] = [];
  for (const r of batch) {
    const week = currentWeekPlan(byTruck.get(r.truck_id) ?? []);
    const res = await notifyOwnerCheckin({
      to: preview ?? r.email,
      kind,
      truckName: r.truck_name,
      confirmUrl: `${SITE_URL}/confirm?t=${r.token}`,
      dashboardUrl: `${SITE_URL}/dashboard?truck=${r.truck_id}`,
      profileUrl: `${SITE_URL}/trucks/${r.truck_slug}`,
      unsubscribeUrl: `${SITE_URL}/confirm?t=${r.token}&stop=1`,
      week: week.map((d) => ({
        dayDe: DAY_DE[d.dayIndex],
        dayEn: DAY_EN[d.dayIndex],
        date: d.dateLabel,
        stops: d.stops.map((s) => `${s.location} · ${s.start}–${s.end}`),
      })),
    });
    if (res.ok) sentIds.push(r.checkin_id);
    else failed.push(r.truck_name);
    await sleep(600); // stay under Resend's per-second limit
  }

  if (!preview && sentIds.length > 0) {
    await supabase.rpc("checkin_mark_sent", { p_secret: secret, p_ids: sentIds });
  }

  return NextResponse.json({
    ok: failed.length === 0,
    kind,
    preview: Boolean(preview),
    sent: sentIds.length,
    failed,
    pending: rows.length - (preview ? 0 : sentIds.length),
  });
}
