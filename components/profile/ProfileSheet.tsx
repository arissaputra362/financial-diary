"use client";

import { useEffect, useId, type ReactNode, type RefObject } from "react";
import { X } from "lucide-react";
import { MotionSheet } from "@/components/ui/MotionSheet";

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
  dirty?: boolean;
  busy?: boolean;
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
  dirty = false,
  busy = false,
}: ProfileSheetProps) {
  const titleId = useId();
  const descriptionId = useId();

  /*
    Runs after the focus trap's opening effect, so the primary field wins over
    the close button. The trap still restores focus to the trigger on close.
  */
  useEffect(() => {
    if (!open) return;
    initialFocusRef?.current?.focus();
  }, [open, initialFocusRef]);

  return (
    <MotionSheet
      open={open}
      onClose={onClose}
      dirty={dirty}
      busy={busy}
      ariaLabelledBy={titleId}
      ariaDescribedBy={descriptionId}
      zIndexClassName="z-[90]"
      panelClassName="max-w-lg p-5 sm:p-6"
    >
      {({ requestClose }) => (
        <>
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
        </>
      )}
    </MotionSheet>
  );
}
