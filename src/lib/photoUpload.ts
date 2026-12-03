"use client";

import { createClient } from "@/lib/supabase/client";
import { resizeImage } from "@/lib/imageResize";
import { PHOTO_BUCKET, storagePathFromPublicUrl } from "@/lib/storage";
import { removeImages, signImageUpload } from "@/app/storage-actions";

/**
 * Upload one already-resized image to `path` in the shared bucket through a
 * server-signed upload URL, returning its public URL. Throws on failure.
 */
export async function uploadImageBlob(
  path: string,
  blob: Blob,
  contentType: string
): Promise<string> {
  const signed = await signImageUpload(path);
  if (!signed.token) throw new Error(signed.error ?? "Upload not allowed.");

  const supabase = createClient();
  const { error } = await supabase.storage
    .from(PHOTO_BUCKET)
    .uploadToSignedUrl(path, signed.token, blob, { cacheControl: "3600", contentType });
  if (error) throw new Error(error.message);
  return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Best-effort delete of a previously uploaded image by its public URL. */
export async function removeImageByUrl(url: string | null | undefined): Promise<void> {
  const path = storagePathFromPublicUrl(url);
  if (!path) return;
  try {
    await removeImages([path]);
  } catch {
    /* best effort */
  }
}

/**
 * Resize + upload one image under a truck, returning its public URL. `kind` is
 * just a filename prefix so uploads are easy to tell apart ("gallery", "dish"…).
 */
export async function uploadTruckImage(
  truckId: string,
  file: File,
  kind: string,
  maxWidth = 2000
): Promise<string> {
  const { blob, ext, contentType } = await resizeImage(file, maxWidth);
  const path = `${truckId}/${kind}-${crypto.randomUUID()}.${ext}`;
  return uploadImageBlob(path, blob, contentType);
}
