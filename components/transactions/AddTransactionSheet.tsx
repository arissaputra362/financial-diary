"use client";

import { useCallback, useState } from "react";
import dynamic from "next/dynamic";
import { PenLine, Sparkles, X } from "lucide-react";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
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

const MODE_OPTIONS = [
  { value: "manual" as const, label: "Isi manual", icon: PenLine },
  { value: "scan" as const, label: "Scan struk", icon: Sparkles },
];

/**
 * Add flow (design 03 §1): centered modal on desktop, bottom sheet on mobile.
 * Manual entry and receipt scan live behind one segmented control. This is an
 * action from `/transactions`, not a navigation item (A-31).
 */
export function AddTransactionSheet({ open, initialMode = "manual", initialType = "MONEY_OUT", onClose, onCreated }: AddTransactionSheetProps) {
  const [tab, setTab] = useState<"manual" | "scan">(initialMode);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);

  /* Every close path resets the active tab (open state is owned by the parent). */
  const close = useCallback(() => {
    setTab("manual");
    setDirty(false);
    setBusy(false);
    onClose();
  }, [onClose]);

  const handleCreated = (rows: TransactionDTO[]) => {
    onCreated(rows);
    close();
  };

  return (
    <MotionSheet
      open={open}
      onClose={close}
      dirty={dirty}
      busy={busy}
      ariaLabelledBy="add-transaction-title"
      zIndexClassName="z-[60]"
      panelClassName="max-w-[40rem] p-4 sm:p-6"
    >
      {({ requestClose }) => (
        <>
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

          <SegmentedControl
            label="Cara mengisi transaksi"
            value={tab}
            options={MODE_OPTIONS}
            onChange={(next) => {
              setTab(next);
              setDirty(false);
            }}
            className="mt-4 w-full"
          />

          <div className="mt-5">
            {tab === "manual" ? (
              <ManualEntryForm
                onCreated={handleCreated}
                initialType={initialType}
                onCancel={close}
                onSwitchToScan={() => setTab("scan")}
                onDirtyChange={setDirty}
                onBusyChange={setBusy}
              />
            ) : (
              <ReceiptScanner
                onCreated={handleCreated}
                onCancel={close}
                onSwitchToManual={() => setTab("manual")}
              />
            )}
          </div>
        </>
      )}
    </MotionSheet>
  );
}
