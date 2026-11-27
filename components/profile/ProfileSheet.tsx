"use client";

import { useEffect, useId, useRef, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { useAnimatedClose } from "@/hooks/useAnimatedClose";
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap";

type ProfileSheetProps = {
  open: boolean;
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
  /** Footer content; pass a function to use the animated close in a Cancel button. */
  footer?: ReactNode | ((requestClose: () => void) => ReactNode);
  /** First control to focus after the dialog opens (typically the primary field). */
  initialFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * Bottom sheet on phones, centered dialog from `sm` up. One sheet per task so
 * the profile page never stacks unrelated forms in a single modal.
 */
export function ProfileSheet({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  initialFocusRef,
}: ProfileSheetProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const { closing, requestClose } = useAnimatedClose(onClose);

  useDialogFocusTrap(open, panelRef, requestClose);

  /*
    Runs after the focus trap's opening effect, so the primary field wins over
    the close button. The trap still restores focus to the trigger on close.
  */
  useEffect(() => {
    if (!open) return;
    initialFocusRef?.current?.focus();
  }, [open, initialFocusRef]);

  if (!open) return null;

  return (
    <div
      className={`modal-overlay fixed inset-0 z-[90] flex items-end justify-center bg-scrim/45 p-0 sm:items-center sm:p-4${closing ? " modal-closing-overlay" : ""}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className={`max-h-[90vh] w-full overflow-y-auto rounded-t-3xl border border-card-border bg-card p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl sm:p-6${closing ? " modal-closing-panel" : ""}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-ink">
              {title}
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-ink-3">
              {description}
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label={`Tutup ${title.toLowerCase()}`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-5">{children}</div>

        {footer ? (
          <div className="mt-6">
            {typeof footer === "function" ? footer(requestClose) : footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}
