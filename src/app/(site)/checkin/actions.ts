"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireServiceSupabase } from "@/lib/supabase/admin";
import { addDays, zurichWeekStart } from "@/lib/weekOff";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Answer a weekly check-in from its emailed link (no login: the token is the key). */
export async function respondToCheckin(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const answer = String(formData.get("answer") ?? "");
  if (!UUID_RE.test(token) || (answer !== "confirm" && answer !== "pause")) redirect("/");

  const db = requireServiceSupabase();
  const { data: checkin } = await db
    .from("schedule_checkins")
    .select("id, truck_id, week_start, trucks(slug)")
    .eq("token", token)
    .maybeSingle();
  if (!checkin) redirect(`/checkin/${token}`);

  // Only this week's link can change anything.
  if (checkin.week_start !== zurichWeekStart()) redirect(`/checkin/${token}`);

  const now = new Date().toISOString();
  await db
    .from("schedule_checkins")
    .update({ responded_at: now, response: answer === "confirm" ? "confirmed" : "paused" })
    .eq("id", checkin.id);

  await db
    .from("trucks")
    .update({
      schedule_confirmed_at: now,
      schedule_stale: false,
      paused_until: answer === "pause" ? addDays(checkin.week_start as string, 7) : null,
    })
    .eq("id", checkin.truck_id);

  const slug = (checkin.trucks as unknown as { slug?: string } | null)?.slug;
  revalidatePath("/");
  if (slug) revalidatePath(`/trucks/${slug}`);
  redirect(`/checkin/${token}?done=${answer}`);
}
