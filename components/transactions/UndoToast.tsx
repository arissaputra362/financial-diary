"use client";

import { useEffect, useRef, useState } from "react";
import { m, type PanInfo } from "motion/react";
import { Trash2, Undo2, X } from "lucide-react";

export interface UndoToastProps {
  message: string;
  onUndo: () => void;
  onExpire: () => void;
  onDismiss: () => void;
  seconds?: number;
  undoLabel?: string;
}

const TOAST_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.85,
};

/*
  Floating pill shown right after a soft delete (design 03 §4.2). The server
  already committed the delete; Undo triggers the separate restore call. The
  countdown is announced politely and the Undo control is keyboard reachable.
  Tutup notifikasi ≥44 x 44 (SAV-17). Swipe horizontal atau ke bawah menutup
  toast tanpa membatalkan soft delete di server.
*/
export function UndoToast({ message, onUndo, onExpire, onDismiss, seconds = 5, undoLabel = "Undo" }: UndoToastProps) {
  const [remaining, setRemaining] = useState(seconds);
  const undoRef = useRef<HTMLButtonElement>(null);
  const onExpireRef = useRef(onExpire);

  useEffect(() => {
    undoRef.current?.focus();
  }, []);

  useEffect(() => {
    onExpireRef.current = onExpire;
  }, [onExpire]);

  useEffect(() => {
    if (remaining <= 0) {
      onExpireRef.current();
      return;
    }
    const timer = setTimeout(() => setRemaining((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [remaining]);

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    const flungSideways = Math.abs(info.offset.x) > 82 || Math.abs(info.velocity.x) > 460;
    const pulledDown = info.offset.y > 62 || info.velocity.y > 420;
    if (flungSideways || pulledDown) {
      onDismiss();
    }
  };

  return (
    <m.div
      role="status"
      aria-live="polite"
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={TOAST_SPRING}
      drag
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragElastic={0.35}
      dragMomentum={false}
      onDragEnd={handleDragEnd}
      className="fixed inset-x-4 bottom-24 z-50 mx-auto flex max-w-md touch-none items-center gap-3 overflow-hidden rounded-full bg-navy/95 px-5 py-3 text-white shadow-2xl backdrop-blur-md lg:bottom-8"
    >
      <Trash2 className="h-4 w-4 shrink-0 text-on-dark-muted" aria-hidden="true" />
      <p className="min-w-0 flex-1 truncate text-sm">{message}</p>
      <button
        ref={undoRef}
        type="button"
        onClick={onUndo}
        className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-[#DCFCE7] hover:bg-white/10"
      >
        <Undo2 className="h-4 w-4" aria-hidden="true" />
        {undoLabel} ({remaining}s)
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Tutup notifikasi"
        className="flex h-11 w-11 items-center justify-center rounded-full text-on-dark-muted hover:bg-white/10"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      <span
        aria-hidden="true"
        className="toast-countdown absolute bottom-0 left-0 h-0.5 w-full bg-white/80"
        style={{ animationDuration: `${seconds}s` }}
      />
    </m.div>
  );
}
