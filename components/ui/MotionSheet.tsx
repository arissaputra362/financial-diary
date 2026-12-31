"use client";

import {
  useCallback,
  useRef,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m, useDragControls, type PanInfo } from "motion/react";
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap";
import { triggerHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

export interface MotionSheetProps {
  open: boolean;
  onClose: () => void;
  /** When true, downward swipe applies rubber-band resistance and snaps back instead of closing. */
  dirty?: boolean;
  /** When true, blocks backdrop, Escape, and swipe dismissal while an async action is in flight. */
  busy?: boolean;
  role?: "dialog" | "alertdialog";
  inert?: boolean;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  ariaLabel?: string;
  zIndexClassName?: string;
  panelClassName?: string;
  panelId?: string;
  panelDataTestId?: string;
  overlayClassName?: string;
  dragHandleClassName?: string;
  children: ReactNode | ((helpers: { requestClose: () => void }) => ReactNode);
}

const SHEET_TRANSITION = {
  duration: 0.24,
  ease: [0.22, 1, 0.36, 1] as const,
};

const DESKTOP_TRANSITION = {
  duration: 0.18,
  ease: [0.22, 1, 0.36, 1] as const,
};

function subscribeMobile(callback: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }
  const mq = window.matchMedia("(max-width: 639px)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getMobileSnapshot() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(max-width: 639px)").matches;
}

function getServerMobileSnapshot() {
  return false;
}

function subscribeEmpty() {
  return () => {};
}

function getClientSnapshot() {
  return true;
}

function getServerMountedSnapshot() {
  return false;
}

/**
 * Shared physics-driven bottom sheet (mobile) & spring dialog (desktop) (AC-TACT-2).
 * Integrates `useDialogFocusTrap` so nested sheets peel one layer at a time on Escape.
 */
export function MotionSheet({
  open,
  onClose,
  dirty = false,
  busy = false,
  role = "dialog",
  inert = false,
  ariaLabelledBy,
  ariaDescribedBy,
  ariaLabel,
  zIndexClassName = "z-[90]",
  panelClassName,
  panelId,
  panelDataTestId,
  overlayClassName,
  dragHandleClassName,
  children,
}: MotionSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const isMobile = useSyncExternalStore(
    subscribeMobile,
    getMobileSnapshot,
    getServerMobileSnapshot,
  );
  const isMounted = useSyncExternalStore(
    subscribeEmpty,
    getClientSnapshot,
    getServerMountedSnapshot,
  );

  const requestClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  useDialogFocusTrap(open, panelRef, requestClose);

  const handlePanelPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isMobile) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (!panelRef.current?.contains(target)) return;

    const inHandle = Boolean(target.closest("[data-sheet-drag-handle]"));
    if (!inHandle) {
      /*
        Touch and pen gestures on the scrollable panel belong to native scrolling;
        only the drag handle has `touch-action: none`. Mouse dragging stays available
        when the scroll container is at the top and the target is not a text field.
      */
      if (event.pointerType !== "mouse") return;
      if (target.closest("input, textarea, select, [contenteditable='true']")) {
        return;
      }
      const panel = panelRef.current;
      if (panel && panel.scrollTop > 2) {
        return;
      }
    }
    dragControls.start(event);
  };

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (!isMobile) return;
    if (dirty || busy) {
      return;
    }
    if (info.offset.y > 105 || info.velocity.y > 420) {
      triggerHaptic(6);
      onClose();
    }
  };

  if (!isMounted) return null;

  return createPortal(
    <AnimatePresence>
      {open ? (
        <m.div
          key="motion-sheet-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          onMouseDown={(event) => {
            event.stopPropagation();
            if (event.target === event.currentTarget) requestClose();
          }}
          onPointerDown={(event) => event.stopPropagation()}
          inert={inert ? true : undefined}
          aria-hidden={inert ? true : undefined}
          className={cn(
            "fixed inset-0 flex items-end justify-center bg-scrim/45 p-0 sm:items-center sm:p-4",
            zIndexClassName,
            overlayClassName,
          )}
        >
          <m.div
            ref={panelRef}
            id={panelId}
            role={role}
            aria-modal="true"
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            aria-label={ariaLabel}
            data-testid={panelDataTestId}
            inert={inert ? true : undefined}
            tabIndex={-1}
            style={{
              overscrollBehaviorY: "contain",
            }}
            initial={
              isMobile
                ? { y: "100%", opacity: 1 }
                : { y: 10, scale: 0.985, opacity: 0 }
            }
            animate={
              isMobile
                ? { y: 0, opacity: 1 }
                : { y: 0, scale: 1, opacity: 1 }
            }
            exit={
              isMobile
                ? { y: "100%", opacity: 1 }
                : { y: 8, scale: 0.985, opacity: 0 }
            }
            transition={isMobile ? SHEET_TRANSITION : DESKTOP_TRANSITION}
            drag={isMobile ? "y" : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: dirty || busy ? 0.14 : 0.45 }}
            dragMomentum={false}
            onPointerDown={handlePanelPointerDown}
            onDragEnd={handleDragEnd}
            className={cn(
              "max-h-[90dvh] w-full overflow-y-auto rounded-t-3xl border border-card-border bg-card p-5 shadow-2xl will-change-transform sm:max-w-lg sm:rounded-3xl sm:p-6",
              panelClassName,
            )}
          >
            <div
              data-sheet-drag-handle=""
              aria-hidden="true"
              className={cn(
                "shrink-0 -mt-4 mb-1 flex touch-none cursor-grab justify-center py-3.5 active:cursor-grabbing sm:hidden",
                dragHandleClassName,
              )}
            >
              <span className="h-1.5 w-11 rounded-full bg-input-border" />
            </div>
            {typeof children === "function" ? children({ requestClose }) : children}
          </m.div>
        </m.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
