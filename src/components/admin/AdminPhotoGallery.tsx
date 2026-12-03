"use client";

import { resizeImage } from "@/lib/imageResize";
import { removeImageByUrl, uploadImageBlob } from "@/lib/photoUpload";
import type { TruckPhoto } from "@/lib/types";
import {
  addPhotoAction,
  deletePhotoAction,
  reorderPhotoAction,
  setCoverPhotoAction,
} from "@/app/admin/actions";
import PhotoGalleryManager from "@/components/shared/PhotoGalleryManager";

async function uploadToStorage(truckId: string, file: File): Promise<string> {
  const { blob, ext, contentType } = await resizeImage(file, 2000);
  const path = `${truckId}/gallery-${crypto.randomUUID()}.${ext}`;
  return uploadImageBlob(path, blob, contentType);
}

async function removeFromStorage(url: string) {
  await removeImageByUrl(url);
}

export default function AdminPhotoGallery({
  truckId,
  photos,
}: {
  truckId: string;
  photos: TruckPhoto[];
}) {
  return (
    <PhotoGalleryManager
      truckId={truckId}
      photos={photos}
      uploadToStorage={uploadToStorage}
      removeFromStorage={removeFromStorage}
      onAdd={(url) => addPhotoAction(truckId, url, "")}
      onDelete={(id) => deletePhotoAction(truckId, id)}
      onReorder={(ids) => reorderPhotoAction(truckId, ids)}
      onSetCover={(id) => setCoverPhotoAction(truckId, id)}
    />
  );
}
