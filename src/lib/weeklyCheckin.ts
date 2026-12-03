import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireServiceSupabase } from "@/lib/supabase/admin";
import { occursOn } from "@/lib/geo";
import type { TruckSchedule } from "@/lib/types";
import { addDays, zurichDateString, zurichWeekStart } from "@/lib/weekOff";
import { sendEmail, sendWeeklyReport, weeklyCheckinEmail, type CheckinTruckBlock } from "@/lib/email";

/**
 * The weekly loop that keeps truck times honest without anyone phoning trucks:
 *   Monday    every owner gets one mail per week: "are your times right?"
 *   Thursday  one reminder, only to trucks that have not answered
 *   3 weeks   without an answer the profile shows "times not confirmed"
 * Plus a daily job (clears expired week-offs, keeps the free DB awake) and a
 * Monday report to the operator inbox.
 */

const DAY_DE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const SEND_GAP_MS = 600; // Resend allows ~2 requests/second

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface TruckRow {
  id: string;
  name: string;
  is_active: boolean;
  paused: boolean | null;
  claim_status: string | null;
  catering_available: boolean | null;
  schedule_confirmed_at: string | null;
}

interface Owner {
  userId: string;
  email: string;
  notifyToken: string | null;
}

function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://findmytruck.ch";
}

function weekLabel(weekStart: string): string {
  const fmt = (d: string) =>
    new Intl.DateTimeFormat("de-CH", { day: "numeric", month: "numeric", timeZone: "UTC" }).format(
      new Date(`${d}T12:00:00Z`)
    );
  return `${fmt(weekStart)}–${fmt(addDays(weekStart, 6))}`;
}

/** Tour lines for the week starting `weekStart`, e.g. "Mo 11:00–14:00 · Hardbrücke". */
function tourLines(rows: TruckSchedule[], weekStart: string): string[] {
  const out: { day: number; start: string; line: string }[] = [];
  for (const s of rows) {
    if (s.specific_date) continue;
    const date = addDays(weekStart, s.day_of_week);
    const [y, m, d] = date.split("-").map(Number);
    if (!occursOn(s, new Date(y, m - 1, d))) continue;
    out.push({
      day: s.day_of_week,
      start: s.start_time,
      line: `${DAY_DE[s.day_of_week]} ${s.start_time.slice(0, 5)}–${s.end_time.slice(0, 5)} · ${s.location_name}`,
    });
  }
  return out.sort((a, b) => a.day - b.day || a.start.localeCompare(b.start)).map((o) => o.line);
}

async function allUserEmails(db: SupabaseClient): Promise<Map<string, { email: string; createdAt: string }>> {
  const map = new Map<string, { email: string; createdAt: string }>();
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    for (const u of data.users) {
      if (u.email) map.set(u.id, { email: u.email, createdAt: u.created_at });
    }
    if (data.users.length < 200) break;
  }
  return map;
}

function isInternal(email: string): boolean {
  return /@findmytruck\.ch$/i.test(email);
}

async function eligibleTrucksByOwner(db: SupabaseClient) {
  const { data: links, error } = await db.from("truck_owners").select("user_id, truck_id");
  if (error) throw new Error(`truck_owners: ${error.message}`);
  const truckIds = [...new Set((links ?? []).map((l) => l.truck_id as string))];
  const userIds = [...new Set((links ?? []).map((l) => l.user_id as string))];
  if (truckIds.length === 0) return { owners: [] as Owner[], trucksByOwner: new Map<string, TruckRow[]>(), trucks: new Map<string, TruckRow>() };

  const [{ data: trucks }, { data: profiles }, emails] = await Promise.all([
    db
      .from("trucks")
      .select("id, name, is_active, paused, claim_status, catering_available, schedule_confirmed_at")
      .in("id", truckIds),
    db.from("profiles").select("id, notify_weekly_schedule, notify_token, deactivated").in("id", userIds),
    allUserEmails(db),
  ]);

  const truckMap = new Map((trucks ?? []).map((t) => [t.id as string, t as TruckRow]));
  const profileMap = new Map((profiles ?? []).map((p) => [p.id as string, p]));

  const owners: Owner[] = [];
  const trucksByOwner = new Map<string, TruckRow[]>();
  for (const userId of userIds) {
    const email = emails.get(userId)?.email;
    const profile = profileMap.get(userId);
    if (!email || isInternal(email)) continue;
    if (profile && (profile.notify_weekly_schedule === false || profile.deactivated === true)) continue;

    const owned = (links ?? [])
      .filter((l) => l.user_id === userId)
      .map((l) => truckMap.get(l.truck_id as string))
      .filter((t): t is TruckRow => Boolean(t && t.is_active && !t.paused && t.claim_status === "claimed"));
    if (owned.length === 0) continue;

    owners.push({ userId, email, notifyToken: (profile?.notify_token as string | null) ?? null });
    trucksByOwner.set(userId, owned);
  }
  return { owners, trucksByOwner, trucks: truckMap };
}

async function schedulesFor(db: SupabaseClient, truckIds: string[]): Promise<Map<string, TruckSchedule[]>> {
  const map = new Map<string, TruckSchedule[]>();
  if (truckIds.length === 0) return map;
  const { data } = await db.from("truck_schedules").select("*").in("truck_id", truckIds).is("specific_date", null);
  for (const s of (data ?? []) as TruckSchedule[]) {
    const list = map.get(s.truck_id) ?? [];
    list.push(s);
    map.set(s.truck_id, list);
  }
  return map;
}

function unsubscribeUrl(token: string | null): string {
  return token ? `${siteUrl()}/unsubscribe?type=weekly&t=${token}` : `${siteUrl()}/account`;
}

/** Mark trucks stale after three unanswered weeks; clear it for the rest. */
export async function refreshStaleFlags(now: Date = new Date()): Promise<number> {
  const db = requireServiceSupabase();
  const week = zurichWeekStart(now);
  const since = addDays(week, -21);
  const { data } = await db
    .from("schedule_checkins")
    .select("truck_id, responded_at")
    .gte("week_start", since)
    .lt("week_start", week);

  const unanswered = new Map<string, number>();
  const answered = new Set<string>();
  for (const c of data ?? []) {
    if (c.responded_at) answered.add(c.truck_id as string);
    else unanswered.set(c.truck_id as string, (unanswered.get(c.truck_id as string) ?? 0) + 1);
  }
  const cutoff = new Date(now.getTime() - 21 * 86400000).toISOString();
  const candidates = [...unanswered.entries()].filter(([id, n]) => n >= 3 && !answered.has(id)).map(([id]) => id);

  let stale: string[] = [];
  if (candidates.length) {
    const { data: rows } = await db
      .from("trucks")
      .select("id, schedule_confirmed_at")
      .in("id", candidates);
    stale = (rows ?? [])
      .filter((r) => !r.schedule_confirmed_at || (r.schedule_confirmed_at as string) < cutoff)
      .map((r) => r.id as string);
  }

  await db.from("trucks").update({ schedule_stale: false }).eq("schedule_stale", true);
  if (stale.length) await db.from("trucks").update({ schedule_stale: true }).in("id", stale);
  return stale.length;
}

/** Monday: one mail per owner covering all their trucks. Safe to re-run. */
export async function sendWeeklyCheckins(now: Date = new Date()): Promise<{ owners: number; trucks: number; failed: number }> {
  const db = requireServiceSupabase();
  const week = zurichWeekStart(now);
  const { owners, trucksByOwner } = await eligibleTrucksByOwner(db);
  const allTruckIds = [...trucksByOwner.values()].flat().map((t) => t.id);

  const { data: existing } = await db
    .from("schedule_checkins")
    .select("truck_id")
    .eq("week_start", week)
    .in("truck_id", allTruckIds.length ? allTruckIds : ["00000000-0000-0000-0000-000000000000"]);
  const alreadySent = new Set((existing ?? []).map((r) => r.truck_id as string));
  const schedules = await schedulesFor(db, allTruckIds);

  let sentOwners = 0;
  let sentTrucks = 0;
  let failed = 0;
  for (const owner of owners) {
    const trucks = (trucksByOwner.get(owner.userId) ?? []).filter((t) => !alreadySent.has(t.id));
    if (trucks.length === 0) continue;

    const { data: rows, error } = await db
      .from("schedule_checkins")
      .insert(trucks.map((t) => ({ truck_id: t.id, week_start: week, email: owner.email })))
      .select("truck_id, token");
    if (error || !rows) {
      failed++;
      continue;
    }
    const tokenByTruck = new Map(rows.map((r) => [r.truck_id as string, r.token as string]));
    const blocks: CheckinTruckBlock[] = trucks.map((t) => ({
      truckName: t.name,
      token: tokenByTruck.get(t.id)!,
      lines: tourLines(schedules.get(t.id) ?? [], week),
    }));

    const mail = weeklyCheckinEmail({
      trucks: blocks,
      weekLabel: weekLabel(week),
      unsubscribeUrl: unsubscribeUrl(owner.notifyToken),
      reminder: false,
      showCateringTip: trucks.some((t) => !t.catering_available),
    });
    const { ok } = await sendEmail({ to: owner.email, ...mail });
    if (ok) {
      sentOwners++;
      sentTrucks += trucks.length;
    } else {
      failed++;
      // Let a later re-run retry this owner.
      await db.from("schedule_checkins").delete().eq("week_start", week).in("truck_id", trucks.map((t) => t.id));
    }
    await sleep(SEND_GAP_MS);
  }
  return { owners: sentOwners, trucks: sentTrucks, failed };
}

/** Thursday: one reminder, only for trucks that have not answered this week. */
export async function sendCheckinReminders(now: Date = new Date()): Promise<{ owners: number; trucks: number }> {
  const db = requireServiceSupabase();
  const week = zurichWeekStart(now);
  const { data: pending } = await db
    .from("schedule_checkins")
    .select("id, truck_id, token, email, sent_at")
    .eq("week_start", week)
    .is("responded_at", null)
    .is("reminder_sent_at", null);
  if (!pending || pending.length === 0) return { owners: 0, trucks: 0 };

  const truckIds = pending.map((p) => p.truck_id as string);
  const [{ data: trucks }, schedules, { data: profiles }] = await Promise.all([
    db.from("trucks").select("id, name, is_active, paused, catering_available, schedule_confirmed_at").in("id", truckIds),
    schedulesFor(db, truckIds),
    db.from("profiles").select("id, notify_token, notify_weekly_schedule"),
  ]);
  const truckMap = new Map((trucks ?? []).map((t) => [t.id as string, t]));
  const emails = await allUserEmails(db);
  const tokenByEmail = new Map<string, string | null>();
  const optedOut = new Set<string>();
  for (const p of profiles ?? []) {
    const email = emails.get(p.id as string)?.email?.toLowerCase();
    if (!email) continue;
    tokenByEmail.set(email, (p.notify_token as string | null) ?? null);
    if (p.notify_weekly_schedule === false) optedOut.add(email);
  }

  const byEmail = new Map<string, typeof pending>();
  for (const p of pending) {
    const t = truckMap.get(p.truck_id as string);
    if (!t || !t.is_active || t.paused) continue;
    // Saved the tour in the dashboard since Monday's mail: that counts as an answer.
    if (t.schedule_confirmed_at && (t.schedule_confirmed_at as string) >= (p.sent_at as string)) {
      await db
        .from("schedule_checkins")
        .update({ responded_at: t.schedule_confirmed_at, response: "changed" })
        .eq("id", p.id);
      continue;
    }
    const key = (p.email as string).toLowerCase();
    if (optedOut.has(key)) continue;
    byEmail.set(key, [...(byEmail.get(key) ?? []), p]);
  }

  let owners = 0;
  let count = 0;
  for (const [email, items] of byEmail) {
    const mail = weeklyCheckinEmail({
      trucks: items.map((p) => ({
        truckName: (truckMap.get(p.truck_id as string)?.name as string) ?? "Euer Truck",
        token: p.token as string,
        lines: tourLines(schedules.get(p.truck_id as string) ?? [], week),
      })),
      weekLabel: weekLabel(week),
      unsubscribeUrl: unsubscribeUrl(tokenByEmail.get(email) ?? null),
      reminder: true,
      showCateringTip: false,
    });
    const { ok } = await sendEmail({ to: items[0].email as string, ...mail });
    if (ok) {
      owners++;
      count += items.length;
      await db
        .from("schedule_checkins")
        .update({ reminder_sent_at: new Date().toISOString() })
        .in("id", items.map((i) => i.id as string));
    }
    await sleep(SEND_GAP_MS);
  }
  return { owners, trucks: count };
}

/** Daily: clear finished week-offs. Also keeps the free-plan database awake. */
export async function runDailyMaintenance(now: Date = new Date()): Promise<{ cleared: number }> {
  const db = requireServiceSupabase();
  const today = zurichDateString(now);
  const { data } = await db
    .from("trucks")
    .update({ paused_until: null })
    .lte("paused_until", today)
    .select("id");
  return { cleared: data?.length ?? 0 };
}

/** Monday report to the operator inbox (info@findmytruck.ch). */
export async function sendOperatorReport(
  now: Date = new Date(),
  thisMonday?: { owners: number; trucks: number; failed: number },
  staleCount?: number
): Promise<void> {
  const db = requireServiceSupabase();
  const today = zurichDateString(now);
  const weekAgoDate = addDays(today, -7);
  const weekAgoIso = new Date(now.getTime() - 7 * 86400000).toISOString();
  const lastWeek = addDays(zurichWeekStart(now), -7);

  const [visits, views, impressions, trucks, checkins, catering, favorites, emails, qr] = await Promise.all([
    db.from("site_visits").select("visit_count").gte("date", weekAgoDate),
    db.from("truck_page_views").select("id", { count: "exact", head: true }).gte("viewed_at", weekAgoIso),
    db.from("truck_impressions").select("count").gte("date", weekAgoDate),
    db.from("trucks").select("id, is_active, paused, claim_status, catering_available, created_at"),
    db.from("schedule_checkins").select("response, responded_at").eq("week_start", lastWeek),
    db.from("catering_requests").select("id, forwarded_to").gte("created_at", weekAgoIso),
    db.from("user_favorites").select("id", { count: "exact", head: true }).gte("created_at", weekAgoIso),
    allUserEmails(db),
    db.from("qr_redirects").select("scan_count"),
  ]);

  const sum = (rows: { [k: string]: unknown }[] | null, key: string) =>
    (rows ?? []).reduce((acc, r) => acc + Number(r[key] ?? 0), 0);
  const truckRows = trucks.data ?? [];
  const live = truckRows.filter((t) => t.is_active && !t.paused);
  const claimed = live.filter((t) => t.claim_status === "claimed");
  const cateringTrucks = live.filter((t) => t.catering_available);
  const newSignups = [...emails.values()].filter((u) => u.createdAt >= weekAgoIso).length;
  const ci = checkins.data ?? [];
  const confirmed = ci.filter((c) => c.response === "confirmed" || c.response === "changed").length;
  const paused = ci.filter((c) => c.response === "paused").length;
  const cateringRows = catering.data ?? [];

  const lines: [string, string][] = [
    ["Site visits", String(sum(visits.data, "visit_count"))],
    ["Truck profile views", String(views.count ?? 0)],
    ["Truck card impressions", String(sum(impressions.data, "count"))],
    ["New accounts", String(newSignups)],
    ["New favourites", String(favorites.count ?? 0)],
    ["Catering requests", `${cateringRows.length} (${cateringRows.filter((c) => c.forwarded_to > 0).length} forwarded)`],
    ["Check-ins last week", ci.length ? `${confirmed} confirmed, ${paused} off, ${ci.length - confirmed - paused} no reply (of ${ci.length})` : "none sent"],
    ["Check-ins sent today", thisMonday ? `${thisMonday.trucks} trucks, ${thisMonday.owners} owners${thisMonday.failed ? `, ${thisMonday.failed} failed` : ""}` : "—"],
    ["Trucks on the site", `${live.length} (${claimed.length} managed by owners)`],
    ["Trucks offering catering", String(cateringTrucks.length)],
    ["Times not confirmed (3+ weeks)", String(staleCount ?? 0)],
    ["QR scans, all time", String(sum(qr.data, "scan_count"))],
  ];

  const notes: string[] = [];
  if (ci.length && confirmed / ci.length < 0.3) notes.push("Under 30% of owners confirmed last week. The data on the map is getting old.");
  if (cateringRows.some((c) => c.forwarded_to === 0)) notes.push("Some catering requests matched no truck. Answer them from the info@ inbox.");
  if (cateringTrucks.length < 5) notes.push(`Only ${cateringTrucks.length} trucks offer catering. Every Monday mail invites the rest to switch it on.`);

  await sendWeeklyReport(lines, notes);
}
