"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { resizeImage } from "@/lib/imageResize";
import { removeImageByUrl, uploadImageBlob } from "@/lib/photoUpload";

interface Props {
  value: string | null;
  onChange: (url: string | null) => void;
  className?: string;
}

/**
 * Poster / flyer / venue-photo uploader for events. Uploads into
 * `truck-photos/events/<uuid>.<ext>` — a path both anon (/admin) and any
 * authenticated truck owner may write (see migration 0012).
 */
export default function EventImageDropzone({ value, onChange, className = "" }: Props) {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const deleteFromStorage = async (target: string | null) => {
    await removeImageByUrl(target);
  };

  const handleFile = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("That doesn't look like an image file.");
      return;
    }
    setError(null);
    setUploading(true);
    const previous = value;
    try {
      const { blob, ext, contentType } = await resizeImage(file, 1600);
      const path = `events/${crypto.randomUUID()}.${ext}`;
      let publicUrl: string;
      try {
        publicUrl = await uploadImageBlob(path, blob, contentType);
      } catch (e) {
        setError(`Upload failed: ${e instanceof Error ? e.message : "unknown error"}`);
        return;
      }
      onChange(publicUrl);
      void deleteFromStorage(previous);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const handleRemove = () => {
    void deleteFromStorage(value);
    onChange(null);
    setError(null);
  };

  return (
    <div className={className}>
      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleFile(file);
        }}
      />

      {value ? (
        <div className="group relative w-full overflow-hidden rounded-xl border border-line bg-paper-deep aspect-[3/2]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Event poster" className="h-full w-full object-cover" />
          {uploading && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/60">
              <Loader2 className="h-5 w-5 animate-spin text-neutral-600" />
            </div>
          )}
          <div className="absolute right-1.5 top-1.5 flex gap-1.5">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="rounded-lg bg-black/60 px-2 py-1 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-black/75"
            >
              Replace
            </button>
            <button
              type="button"
              onClick={handleRemove}
              aria-label="Remove poster"
              className="flex h-6 w-6 items-center justify-center rounded-lg bg-black/60 text-white backdrop-blur-sm transition hover:bg-black/75"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          className={`flex aspect-[3/2] w-full cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-4 text-center transition ${
            dragOver
              ? "border-brand bg-brand-50"
              : "border-line bg-paper-deep/50 hover:border-neutral-400 hover:bg-paper-deep"
          }`}
        >
          {uploading ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted" />
          ) : (
            <ImagePlus className="h-5 w-5 text-muted" />
          )}
          <span className="text-xs font-medium text-muted">
            {uploading ? "Uploading…" : "Add a poster, flyer, or venue photo"}
          </span>
        </label>
      )}

      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}
