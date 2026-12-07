"use client";

import { useCallback, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { PenLine, Sparkles, X } from "lucide-react";
import { useAnimatedClose } from "@/hooks/useAnimatedClose";
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap";
import { cn } from "@/lib/utils";
import type { TransactionDTO, TransactionType } from "@/types/api";
import { ManualEntryForm } from "./ManualEntryForm";

const ReceiptScanner = dynamic(
  () => import("./ReceiptScanner").then((module) => module.ReceiptScanner),
  {
    ssr: false,
    loading: () => <p className="py-8 text-center text-sm text-ink-3">Menyiapkan pemindai struk...</p>,
  },
);

export interface AddTransactionSheetProps {
  open: boolean;
  initialMode?: "manual" | "scan";
  initialType?: TransactionType;
  onClose: () => void;
  onCreated: (rows: TransactionDTO[]) => void;
}

/**
 * Add flow (design 03 §1): centered modal on desktop, bottom sheet on mobile.
 * Manual entry and receipt scan live behind one segmented control. This is an
 * action from `/transactions`, not a navigation item (A-31).
 */
export function AddTransactionSheet({ open, initialMode = "manual", initialType = "MONEY_OUT", onClose, onCreated }: AddTransactionSheetProps) {
  const [tab, setTab] = useState<"manual" | "scan">(initialMode);
  const panelRef = useRef<HTMLDivElement>(null);

  /* Every close path resets the active tab (open state is owned by the parent). */
  const close = useCallback(() => {
    setTab("manual");
    onClose();
  }, [onClose]);

  /*
    Shared dialog mechanics (focus in on open, Escape/backdrop close, Tab stays
    inside, focus returns to the trigger). The stack inside the hook keeps this
    sheet closed while a nested wallet picker or create sheet is open, so Escape
    peels one layer at a time (BUG-3/BUG-4).
  */
  const { closing, requestClose } = useAnimatedClose(close);
  useDialogFocusTrap(open, panelRef, requestClose);

  if (!open) return null;

  const handleCreated = (rows: TransactionDTO[]) => {
    onCreated(rows);
    close();
  };

  return (
    <div
      className={cn(
        "modal-overlay fixed inset-0 z-[60] flex items-end justify-center bg-scrim/40 sm:items-center sm:p-4",
        closing && "modal-closing-overlay",
      )}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="add-transaction-title"
        className={cn(
          "max-h-[calc(100dvh-1rem)] w-full max-w-[40rem] overflow-y-auto rounded-t-3xl border border-card-border bg-card p-4 shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl sm:p-6",
          closing && "modal-closing-panel",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="add-transaction-title" className="text-lg font-semibold tracking-tight text-ink">
              Tambah transaksi
            </h2>
            <p className="mt-1 text-xs text-ink-3">Isi yang utama dulu. Detail lain bisa menyusul.</p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Tutup"
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-surface-subtle p-1" role="tablist" aria-label="Cara mengisi transaksi">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "manual"}
            onClick={() => setTab("manual")}
            className={cn(
              "flex min-h-11 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors",
              tab === "manual" ? "bg-card text-ink shadow-sm" : "text-ink-2 hover:text-ink",
            )}
          >
            <PenLine className="h-4 w-4" aria-hidden="true" />
            Isi manual
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "scan"}
            onClick={() => setTab("scan")}
            className={cn(
              "flex min-h-11 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors",
              tab === "scan" ? "bg-card text-ink shadow-sm" : "text-ink-2 hover:text-ink",
            )}
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Scan struk
          </button>
        </div>

        <div className="mt-5">
          {tab === "manual" ? (
            <ManualEntryForm
              onCreated={handleCreated}
              initialType={initialType}
              onCancel={close}
              onSwitchToScan={() => setTab("scan")}
            />
          ) : (
            <ReceiptScanner
              onCreated={handleCreated}
              onCancel={close}
              onSwitchToManual={() => setTab("manual")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
