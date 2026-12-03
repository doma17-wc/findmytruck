"use server";

import { cookies } from "next/headers";
import { ADMIN_COOKIE, isValidAdminToken } from "@/lib/adminAuth";
import { createClient } from "@/lib/supabase/server";
import { getServiceSupabase } from "@/lib/supabase/admin";
import { PHOTO_BUCKET } from "@/lib/storage";

/**
 * Image uploads go through short-lived signed upload URLs issued here, after a
 * server-side check of who is uploading where. The public key has no storage
 * write access of its own (except review photos, which anyone may attach).
 *
 *   <truckId>/...  admin, or a signed-in owner of that truck
 *   events/...     admin, or any signed-in truck owner
 *   reviews/...    anyone (reviews can be anonymous)
 */

// <folder>/<file> or reviews/<truckId>/<file>
const PATH_RE = /^[a-z0-9-]{3,64}(\/[a-z0-9-]{3,64})?\/[A-Za-z0-9._-]{1,120}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function isAdmin(): Promise<boolean> {
  return isValidAdminToken(cookies().get(ADMIN_COOKIE)?.value);
}

async function ownedTruckIds(): Promise<string[] | null> {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("truck_owners").select("truck_id").eq("user_id", user.id);
  return ((data ?? []) as { truck_id: string }[]).map((r) => r.truck_id);
}

async function mayWrite(path: string, purpose: "upload" | "remove"): Promise<boolean> {
  if (!PATH_RE.test(path) || path.includes("..")) return false;
  const folder = path.split("/")[0];
  if (folder !== "events" && folder !== "reviews" && !UUID_RE.test(folder)) return false;

  if (await isAdmin()) return true;
  if (folder === "reviews") return purpose === "upload";

  const owned = await ownedTruckIds();
  if (!owned || owned.length === 0) return false;
  if (folder === "events") return true;
  return owned.includes(folder);
}

export async function signImageUpload(
  path: string
): Promise<{ token?: string; error?: string }> {
  if (!(await mayWrite(path, "upload"))) return { error: "Not allowed to upload here." };
  const service = getServiceSupabase();
  if (!service) return { error: "Uploads are not configured on the server." };

  const { data, error } = await service.storage.from(PHOTO_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: error?.message ?? "Could not prepare the upload." };
  return { token: data.token };
}

export async function removeImages(paths: string[]): Promise<void> {
  const allowed: string[] = [];
  for (const p of paths.slice(0, 20)) {
    if (await mayWrite(p, "remove")) allowed.push(p);
  }
  if (allowed.length === 0) return;
  const service = getServiceSupabase();
  if (!service) return;
  await service.storage.from(PHOTO_BUCKET).remove(allowed);
}
