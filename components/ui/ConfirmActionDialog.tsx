"use client";

import { AlertTriangle, Info } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";

type ConfirmActionDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  /** `danger` for destructive actions, `info` for a neutral confirmation. */
  tone?: "danger" | "info";
  cancelLabel?: string;
  error?: string | null;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmActionDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "danger",
  cancelLabel = "Batal",
  error = null,
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmActionDialogProps) {
  return (
    <MotionSheet
      open={open}
      onClose={onCancel}
      busy={busy}
      role="alertdialog"
      ariaLabelledBy="confirm-action-title"
      ariaDescribedBy="confirm-action-description"
      zIndexClassName="z-[100]"
      panelClassName="sm:max-w-md"
    >
      {({ requestClose }) => (
        <>
          <div className="flex items-start gap-3">
            <span
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
                tone === "danger" ? "bg-danger-bg text-danger" : "bg-mint text-green"
              }`}
            >
              {tone === "danger" ? (
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Info className="h-5 w-5" aria-hidden="true" />
              )}
            </span>
            <div>
              <h2 id="confirm-action-title" className="text-lg font-semibold text-ink">
                {title}
              </h2>
              <p
                id="confirm-action-description"
                className="mt-1 text-sm leading-relaxed text-ink-2"
              >
                {description}
              </p>
            </div>
          </div>
          {error ? (
            <p
              role="alert"
              className="mt-4 rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-sm font-medium text-danger"
            >
              {error}
            </p>
          ) : null}
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={requestClose} disabled={busy}>
              {cancelLabel}
            </Button>
            <Button
              variant={tone === "danger" ? "danger" : "primary"}
              onClick={onConfirm}
              isLoading={busy}
              loadingLabel="Memproses"
            >
              {confirmLabel}
            </Button>
          </div>
        </>
      )}
    </MotionSheet>
  );
}
