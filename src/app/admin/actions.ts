"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getServiceSupabase, requireServiceSupabase } from "@/lib/supabase/admin";
import { normalizeMenuItems } from "@/lib/menu";
import { setAppSetting } from "@/lib/settings";
import { ADMIN_COOKIE, hashAdminPassword, isValidAdminToken } from "@/lib/adminAuth";
import type { EventTruckStatus } from "@/lib/types";

// Server Actions are callable directly (by action reference) regardless of
// which page/path they were invoked from -- the middleware's `pathname
// .startsWith("/admin")` check never runs for a direct action POST. Every
// mutating action below must therefore re-check the admin cookie itself.
async function requireAdmin(): Promise<void> {
  const token = cookies().get(ADMIN_COOKIE)?.value;
  if (!(await isValidAdminToken(token))) {
    throw new Error("Not authorized.");
  }
}

// ---------- Auth ----------

export async function loginAction(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  if (password !== process.env.ADMIN_PASSWORD) {
    redirect("/admin/login?error=1");
  }
  const token = await hashAdminPassword(password);
  cookies().set(ADMIN_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 12,
  });
  redirect("/admin");
}

export async function logoutAction() {
  cookies().delete(ADMIN_COOKIE);
  redirect("/admin/login");
}

// ---------- helpers ----------

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function revalidatePublic(slug?: string | null) {
  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/zurich");
  revalidatePath("/trucks/[slug]", "page");
  if (slug) revalidatePath(`/trucks/${slug}`);
}

// ---------- Trucks ----------

export interface TruckFormState {
  error?: string;
  success?: boolean;
}

export async function saveTruckAction(
  truckId: string | null,
  _prevState: TruckFormState,
  formData: FormData
): Promise<TruckFormState> {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Name is required." };

  // Writes to `trucks` require the service-role key -- the anon-write policy
  // that used to let this go through the plain client has been removed
  // (see migration 0018_lock_down_trucks_rls.sql).
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const csv = (key: string) =>
    String(formData.get(key) ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

  const claimStatusRaw = String(formData.get("claim_status") ?? "unclaimed");
  const claimStatus = ["unclaimed", "pending", "claimed"].includes(claimStatusRaw)
    ? claimStatusRaw
    : "unclaimed";

  const slug = String(formData.get("slug") ?? "").trim() || slugify(name);

  const payload = {
    name,
    slug,
    description: String(formData.get("description") ?? "") || null,
    cuisine_type: csv("cuisine_type"),
    price_range: String(formData.get("price_range") ?? "") || null,
    logo_url: String(formData.get("logo_url") ?? "") || null,
    // cover_photo_url is owned by the photo gallery (synced by syncCoverPhoto
    // in the PHOTOS section below) — never overwritten from this form.
    menu_text: String(formData.get("menu_text") ?? "") || null,
    instagram: String(formData.get("instagram") ?? "") || null,
    tiktok: String(formData.get("tiktok") ?? "") || null,
    website: String(formData.get("website") ?? "") || null,
    phone: String(formData.get("phone") ?? "") || null,
    owner_name: String(formData.get("owner_name") ?? "") || null,
    owner_email: String(formData.get("owner_email") ?? "") || null,
    languages: csv("languages"),
    food_type: csv("food_type"),
    dietary_options: csv("dietary_options"),
    payment_methods: csv("payment_methods"),
    features: csv("features"),
    is_active: formData.get("is_active") === "on",
    claim_status: claimStatus,
    is_claimed: claimStatus === "claimed",
    source_region: String(formData.get("source_region") ?? "") || null,
    source_website: String(formData.get("source_website") ?? "") || null,
    show_phone: formData.get("show_phone") === "on",
    show_email: formData.get("show_email") === "on",
    show_catering_contact: formData.get("show_catering_contact") === "on",
  };

  // Boost override (columns from migration 0007).
  const boostOn = formData.get("boost_enabled") === "on";
  const rawExpires = String(formData.get("boost_expires_at") ?? "").trim();
  const boostPayload = boostOn
    ? {
        boosted: true,
        boost_started_at: new Date().toISOString(),
        boost_expires_at: rawExpires
          ? new Date(rawExpires).toISOString()
          : new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      }
    : {
        boosted: false,
        boost_started_at: null,
        boost_expires_at: null,
        boost_lat: null,
        boost_lng: null,
      };

  // `paused` is migration 0008 -- keep it in its own update so the rest still
  // saves if the migration hasn't been applied yet.
  const paused = formData.get("paused") === "on";

  let id = truckId;
  if (truckId) {
    const { error } = await service
      .from("trucks")
      .update({ ...payload, ...boostPayload })
      .eq("id", truckId);
    if (error) return { error: error.message };
  } else {
    const { data, error } = await service
      .from("trucks")
      .insert({ ...payload, ...boostPayload })
      .select("id")
      .single();
    if (error) return { error: error.message };
    id = data.id;
  }

  const { error: pausedErr } = await service
    .from("trucks")
    .update({ paused })
    .eq("id", id!);
  if (pausedErr && !/column .*paused.* does not exist/i.test(pausedErr.message)) {
    return { error: pausedErr.message };
  }

  revalidatePublic(slug);
  revalidatePath(`/admin/trucks/${id}`);

  if (!truckId) redirect(`/admin/trucks/${id}`);
  return { success: true };
}

export async function saveTruckMenuAction(truckId: string, items: unknown) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const menuItems = normalizeMenuItems(items);
  const { error } = await service
    .from("trucks")
    .update({ menu_items: menuItems })
    .eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  revalidatePath(`/admin/trucks/${truckId}`);
  return { success: true };
}

export async function deleteTruckAction(truckId: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  // Detach any owner account first so no profile is left pointing at a dead truck.
  await service.rpc("admin_unlink_truck_owner", { p_truck_id: truckId });

  const { error } = await service.from("trucks").delete().eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

export async function pauseTruckAction(truckId: string, paused: boolean) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const { error } = await service.from("trucks").update({ paused }).eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

export async function setBoostOverrideAction(truckId: string, on: boolean) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const payload = on
    ? {
        boosted: true,
        boost_started_at: new Date().toISOString(),
        boost_expires_at: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      }
    : {
        boosted: false,
        boost_started_at: null,
        boost_expires_at: null,
        boost_lat: null,
        boost_lng: null,
      };
  const { error } = await service.from("trucks").update(payload).eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

// ---------- Platform settings ----------

/** Toggle "only logged-in customers can leave reviews" (migration 0013). */
export async function setReviewsRequireLoginAction(on: boolean) {
  await requireAdmin();
  const res = await setAppSetting("reviews_require_login", on);
  if (res.error) return { error: res.error };
  revalidatePublic();
  revalidatePath("/admin");
  return { success: true };
}

// ---------- Claims ----------

/** Approve a pending claim: mark the profile fully claimed + verified. */
export async function approveClaimAction(truckId: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const { error } = await service
    .from("trucks")
    .update({ claim_status: "claimed", is_claimed: true })
    .eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

export async function setClaimStatusAction(
  truckId: string,
  status: "unclaimed" | "pending" | "claimed"
) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage trucks." };

  const { error } = await service
    .from("trucks")
    .update({ claim_status: status, is_claimed: status === "claimed" })
    .eq("id", truckId);
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

/** Link a truck-owner account (by email) to a truck. Needs the service key. */
export async function assignOwnerByEmailAction(truckId: string, email: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) {
    return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage owner accounts." };
  }
  const { error } = await service.rpc("admin_link_truck_owner", {
    p_email: email.trim(),
    p_truck_id: truckId,
  });
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

export async function unassignOwnerAction(truckId: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) {
    return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage owner accounts." };
  }
  const { error } = await service.rpc("admin_unlink_truck_owner", { p_truck_id: truckId });
  if (error) return { error: error.message };
  revalidatePublic();
  return { success: true };
}

/** Unassign ONE truck from ONE owner, leaving that owner's other trucks (and any
 *  other owners of this truck) untouched. Migration 0014. */
export async function adminUnlinkOneTruckAction(userId: string, truckId: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) {
    return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage owner accounts." };
  }
  const { error } = await service.rpc("admin_unlink_one_truck_owner", {
    p_user_id: userId,
    p_truck_id: truckId,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin");
  revalidatePublic();
  return { success: true };
}

// ---------- Users ----------

export async function deleteUserAction(userId: string) {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) {
    return { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to delete user accounts." };
  }

  // Release every truck this user owns back to "unclaimed" (multi-truck per
  // account, migration 0014) so no truck is left orphaned behind a dead account.
  const { data: ownedLinks } = await service
    .from("truck_owners")
    .select("truck_id")
    .eq("user_id", userId);
  for (const link of (ownedLinks ?? []) as { truck_id: string }[]) {
    await service.rpc("admin_unlink_one_truck_owner", {
      p_user_id: userId,
      p_truck_id: link.truck_id,
    });
  }

  const { error } = await service.auth.admin.deleteUser(userId);
  if (error) return { error: error.message };

  revalidatePath("/admin");
  revalidatePublic();
  return { success: true };
}

// ---------- Schedules ----------

export async function saveScheduleAction(
  truckId: string,
  scheduleId: string | null,
  formData: FormData
) {
  await requireAdmin();
  const frequencyRaw = String(formData.get("frequency") ?? "weekly");
  const frequency = ["weekly", "alternate", "monthly_weeks"].includes(frequencyRaw)
    ? frequencyRaw
    : "weekly";
  const frequencyWeeks = formData
    .getAll("frequency_weeks")
    .map((v) => Number(v))
    .filter((n) => n >= 1 && n <= 4);

  const payload = {
    truck_id: truckId,
    day_of_week: Number(formData.get("day_of_week")),
    location_name: String(formData.get("location_name") ?? ""),
    location_lat: Number(formData.get("location_lat")),
    location_lng: Number(formData.get("location_lng")),
    start_time: String(formData.get("start_time")),
    end_time: String(formData.get("end_time")),
    is_recurring: formData.get("is_recurring") === "on",
    notes: String(formData.get("notes") ?? "") || null,
    frequency,
    frequency_parity: frequency === "alternate" ? String(formData.get("frequency_parity") ?? "odd") : null,
    frequency_weeks: frequency === "monthly_weeks" ? frequencyWeeks : null,
  };

  const db = requireServiceSupabase();
  if (scheduleId) {
    await db.from("truck_schedules").update(payload).eq("id", scheduleId);
  } else {
    await db.from("truck_schedules").insert(payload);
  }
  await db
    .from("trucks")
    .update({ schedule_confirmed_at: new Date().toISOString(), schedule_stale: false })
    .eq("id", truckId);

  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

export async function deleteScheduleAction(truckId: string, scheduleId: string) {
  await requireAdmin();
  await requireServiceSupabase().from("truck_schedules").delete().eq("id", scheduleId);
  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

// ---------- Events ----------
// A "general" event (no single created_by_truck_id) can have many trucks
// linked via event_trucks -- e.g. a street food festival. A per-truck event
// created from that truck's admin page auto-links to just that truck.
//
// Writes to `events` / `event_trucks` require the service-role key -- the
// anon-write policies these used to rely on have been removed (see migration
// 0019_lock_down_events_rls.sql), same as trucks in migration 0018.

export interface EventFormResult {
  error?: string;
  id?: string;
}

function revalidateEvents(truckId?: string | null) {
  revalidatePublic();
  revalidatePath("/events");
  revalidatePath("/events/[id]", "page");
  if (truckId) revalidatePath(`/admin/trucks/${truckId}`);
}

const noServiceRole = { error: "Set SUPABASE_SERVICE_ROLE_KEY in the environment to manage events." };

export async function saveEventAction(
  eventId: string | null,
  formData: FormData
): Promise<EventFormResult> {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return noServiceRole;

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Name is required." };
  const startDate = String(formData.get("start_date") ?? "");
  if (!startDate) return { error: "Start date is required." };
  const endDate = String(formData.get("end_date") ?? "") || startDate;

  const createdByTruckId = String(formData.get("created_by_truck_id") ?? "") || null;

  const eventTypeRaw = String(formData.get("event_type") ?? "other");
  const eventType = ["festival", "market", "catering", "street_food", "opening", "other"].includes(
    eventTypeRaw
  )
    ? eventTypeRaw
    : "other";

  const payload = {
    name,
    description: String(formData.get("description") ?? "") || null,
    start_date: startDate,
    end_date: endDate,
    start_time: String(formData.get("start_time") ?? "") || null,
    end_time: String(formData.get("end_time") ?? "") || null,
    location_name: String(formData.get("location_name") ?? ""),
    location_lat: Number(formData.get("location_lat")),
    location_lng: Number(formData.get("location_lng")),
    link: String(formData.get("link") ?? "") || null,
    image_url: String(formData.get("image_url") ?? "") || null,
    event_type: eventType,
    created_by_truck_id: createdByTruckId,
  };

  if (eventId) {
    const { error } = await service.from("events").update(payload).eq("id", eventId);
    if (error) return { error: error.message };
    revalidateEvents(createdByTruckId);
    return { id: eventId };
  }

  const { data, error } = await service.from("events").insert(payload).select("id").single();
  if (error) return { error: error.message };

  // Comma-separated truck ids to link immediately on create (the calling
  // truck's own id from the per-truck manager, or a multi-select from admin).
  const truckIds = String(formData.get("truck_ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (truckIds.length > 0) {
    await service
      .from("event_trucks")
      .insert(truckIds.map((truck_id) => ({ event_id: data.id, truck_id, status: "confirmed" })));
  }

  revalidateEvents(createdByTruckId);
  return { id: data.id };
}

/** Add a truck to an event, or change its invite/confirm/decline status if
 * already linked -- used by the admin Events tab's collaborator manager. */
export async function setEventTruckStatusAction(
  eventId: string,
  truckId: string,
  status: EventTruckStatus
): Promise<EventFormResult> {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return noServiceRole;

  const { error } = await service
    .from("event_trucks")
    .upsert({ event_id: eventId, truck_id: truckId, status }, { onConflict: "event_id,truck_id" });
  if (error) return { error: error.message };
  revalidateEvents();
  return {};
}

/** Unlink a truck from an event entirely. */
export async function removeEventTruckAction(
  eventId: string,
  truckId: string
): Promise<EventFormResult> {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return noServiceRole;

  const { error } = await service
    .from("event_trucks")
    .delete()
    .eq("event_id", eventId)
    .eq("truck_id", truckId);
  if (error) return { error: error.message };
  revalidateEvents();
  return {};
}

export async function deleteEventAction(
  eventId: string,
  truckId?: string | null
): Promise<EventFormResult> {
  await requireAdmin();
  const service = getServiceSupabase();
  if (!service) return noServiceRole;

  const { error } = await service.from("events").delete().eq("id", eventId);
  if (error) return { error: error.message };
  revalidateEvents(truckId);
  return {};
}

// ---------- Photos ----------
// One unified gallery — the first photo (sort_order 0) is always the cover;
// trucks.cover_photo_url is kept in sync so every existing reader (map pins,
// DetailSheet hero, JSON-LD, OG image) needs no changes. See PhotoGalleryManager.

async function syncCoverPhoto(truckId: string) {
  const { data: first } = await requireServiceSupabase()
    .from("truck_photos")
    .select("url")
    .eq("truck_id", truckId)
    .order("sort_order", { ascending: true })
    .limit(1)
    .maybeSingle();

  // Best-effort cosmetic mirror -- skip quietly if the service key isn't set
  // rather than failing the photo action that called this.
  const service = getServiceSupabase();
  if (!service) return;
  await service.from("trucks").update({ cover_photo_url: first?.url ?? null }).eq("id", truckId);
}

export async function addPhotoAction(truckId: string, url: string, caption: string) {
  await requireAdmin();
  const { count } = await requireServiceSupabase()
    .from("truck_photos")
    .select("id", { count: "exact", head: true })
    .eq("truck_id", truckId);

  await requireServiceSupabase().from("truck_photos").insert({
    truck_id: truckId,
    url,
    caption: caption || null,
    sort_order: count ?? 0,
  });

  await syncCoverPhoto(truckId);
  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

export async function deletePhotoAction(truckId: string, photoId: string) {
  await requireAdmin();
  await requireServiceSupabase().from("truck_photos").delete().eq("id", photoId);
  await syncCoverPhoto(truckId);
  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

export async function reorderPhotoAction(truckId: string, orderedIds: string[]) {
  await requireAdmin();
  await Promise.all(
    orderedIds.map((id, index) =>
      requireServiceSupabase().from("truck_photos").update({ sort_order: index }).eq("id", id).eq("truck_id", truckId)
    )
  );
  await syncCoverPhoto(truckId);
  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

/** Move one photo to the front (sort_order 0) — used by "Set as cover". */
export async function setCoverPhotoAction(truckId: string, photoId: string) {
  await requireAdmin();
  const { data: rows } = await requireServiceSupabase()
    .from("truck_photos")
    .select("id")
    .eq("truck_id", truckId)
    .order("sort_order", { ascending: true });

  const ordered = (rows ?? []).map((r) => r.id);
  const idx = ordered.indexOf(photoId);
  if (idx > 0) {
    ordered.splice(idx, 1);
    ordered.unshift(photoId);
  }

  await Promise.all(
    ordered.map((id, index) =>
      requireServiceSupabase().from("truck_photos").update({ sort_order: index }).eq("id", id).eq("truck_id", truckId)
    )
  );

  await syncCoverPhoto(truckId);
  revalidatePath(`/admin/trucks/${truckId}`);
  revalidatePublic();
}

// ---------- QR codes ----------

function randomShortCode(): string {
  return Math.random().toString(36).slice(2, 8);
}

export async function generateQrCodeAction(truckId: string, slug: string) {
  await requireAdmin();
  const shortCode = randomShortCode();
  const destinationUrl = `https://findmytruck.ch/trucks/${slug}`;

  await requireServiceSupabase().from("qr_redirects").insert({
    short_code: shortCode,
    truck_id: truckId,
    destination_url: destinationUrl,
  });

  // trucks.short_code is just a display mirror (the redirect itself resolves
  // via qr_redirects above) -- skip quietly if the service key isn't set.
  const service = getServiceSupabase();
  if (service) {
    await service.from("trucks").update({ short_code: shortCode }).eq("id", truckId);
  }

  revalidatePath(`/admin/trucks/${truckId}`);
}
