"use client";

import { RefreshCw } from "lucide-react";

export interface ImportLoadingViewProps {
  fileName: string;
  onCancel: () => void;
}

export function ImportLoadingView({ fileName, onCancel }: ImportLoadingViewProps) {
  return (
    <div role="status" aria-live="polite" className="space-y-5 p-4 sm:p-6">
      <div className="rounded-2xl border border-success-border bg-mint p-5 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-card text-green">
          <RefreshCw className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        </div>
        <p className="mt-3 truncate text-[15px] font-semibold text-ink">
          Membaca {fileName}...
        </p>
        <p className="mt-1 text-xs text-ink-2">
          Mengekstrak baris transaksi dan mencocokkan ringkasan saldo.
        </p>
        <div className="mx-auto mt-4 h-1 w-40 overflow-hidden rounded-full bg-success-border">
          <div className="h-full w-2/3 animate-pulse rounded-full bg-brand-green motion-reduce:animate-none" />
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-card-border p-4" aria-hidden="true">
        <div className="h-3.5 w-24 rounded-full bg-surface-subtle" />
        <div className="h-11 w-full rounded-xl bg-surface-subtle" />
        <div className="h-11 w-full rounded-xl bg-surface-subtle" />
        <div className="h-11 w-full rounded-xl bg-surface-subtle" />
      </div>

      <div className="text-center">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-xs font-semibold text-ink-2 underline hover:bg-surface-subtle hover:text-ink"
        >
          Batalkan
        </button>
      </div>
    </div>
  );
}
