"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CircleAlertIcon, CircleCheckIcon, UploadIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";
import { formatBytes, ImageError, prepareImageUpload } from "./image-utils";

export interface PreparedImage {
  blob: Blob;
  name: string;
  /** Local object URL for the preview; revoked when the image is replaced or unmounted. */
  url: string;
}

export function toPreparedImage(blob: Blob, name: string): PreparedImage {
  return { blob, name, url: URL.createObjectURL(blob) };
}

/** Call in the component that owns the image state: revokes the preview URL when it changes or unmounts. */
export function useRevokeOnChange(image: PreparedImage | null) {
  useEffect(() => {
    if (!image) return;
    return () => URL.revokeObjectURL(image.url);
  }, [image]);
}

/**
 * Native file input styled as a drop target: PNG/JPG, compressed to ≤ 2MB when needed.
 * The chosen image stays in memory only and is shown as a local preview.
 */
export function ImageFileField({
  label,
  hint,
  value,
  onChange,
  error,
  capture,
}: {
  label: string;
  hint?: string;
  value: PreparedImage | null;
  onChange: (image: PreparedImage | null) => void;
  error?: string;
  capture?: "user" | "environment";
}) {
  const id = useId();
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only the latest pick may land, and never after unmount.
  const pickRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  // The owner of `value` revokes its URL (useRevokeOnChange); this field may unmount while the image is still shown.
  const preview = value?.url ?? null;

  const message = localError ?? error;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium text-fg" id={`${id}-label`}>
        {label}
      </span>
      <label
        htmlFor={id}
        className={cn(
          "flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-(--radius-lg) border-2 border-dashed p-4 text-center text-sm has-focus-visible:shadow-(--focus-ring)",
          message ? "border-(--input-border-invalid)" : "border-line-default hover:bg-hover",
        )}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element -- local blob preview
          <img src={preview} alt={`Preview of ${label.toLowerCase()}`} className="max-h-40 rounded-(--radius-md) object-contain" />
        ) : (
          <UploadIcon width={24} height={24} aria-hidden="true" className="text-fg-secondary" />
        )}
        <span className="font-medium text-link">{busy ? "Preparing photo…" : value ? "Choose a different photo" : "Choose a photo"}</span>
        <input
          id={id}
          type="file"
          accept="image/jpeg,image/png"
          capture={capture}
          className="sr-only"
          aria-labelledby={`${id}-label`}
          aria-describedby={[message ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined}
          aria-invalid={message ? true : undefined}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            const pick = ++pickRef.current;
            const current = () => mountedRef.current && pick === pickRef.current;
            setLocalError(null);
            setBusy(true);
            try {
              const blob = await prepareImageUpload(file);
              // The Customer's file name is never kept or sent.
              if (current()) onChange(toPreparedImage(blob, "photo.jpg"));
            } catch (caught) {
              if (!current()) return;
              onChange(null);
              setLocalError(caught instanceof ImageError ? caught.message : "We couldn't use this photo. Try another one.");
            } finally {
              if (current()) setBusy(false);
            }
          }}
        />
      </label>
      {/* Always mounted so busy and ready changes are announced. */}
      <p className="flex items-center gap-1.5 text-sm text-success empty:hidden" aria-live="polite">
        {busy ? (
          <span className="text-fg-secondary">Preparing photo…</span>
        ) : value && !message ? (
          <>
            <CircleCheckIcon width={16} height={16} aria-hidden="true" className="text-success-icon" />
            Photo ready ({formatBytes(value.blob.size)})
          </>
        ) : null}
      </p>
      {message && (
        <p id={errorId} role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <CircleAlertIcon className="mt-0.5 shrink-0" />
          {message}
        </p>
      )}
      {hint && (
        <p id={hintId} className="text-sm text-fg-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
