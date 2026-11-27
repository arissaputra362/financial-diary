"use client";

import { useEffect, useRef } from "react";
import { AlertTriangle, CheckCircle2, X } from "lucide-react";

export type ProfileToastTone = "success" | "error";

type ProfileToastProps = {
  message: string;
  tone?: ProfileToastTone;
  onDismiss: () => void;
  /** Auto-dismiss delay in milliseconds. */
  duration?: number;
};

/**
 * One consistent confirmation for every profile save. Visual language matches
 * the shared dark toast; it dismisses itself so the page never grows a
 * permanent status block.
 */
export function ProfileToast({
  message,
  tone = "success",
  onDismiss,
  duration = 5000,
}: ProfileToastProps) {
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const timeout = window.setTimeout(() => onDismissRef.current(), duration);
    return () => window.clearTimeout(timeout);
  }, [message, duration]);

  const Icon = tone === "error" ? AlertTriangle : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-navy/95 px-4 py-2.5 text-sm font-medium text-white shadow-hover sm:bottom-8"
    >
      <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup notifikasi"
        className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
