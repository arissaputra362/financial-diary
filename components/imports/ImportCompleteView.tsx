"use client";

import { AlertTriangle, CheckCircle2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { ImportBatchDTO, ImportConfirmResultDTO } from "@/types/api";

export interface ImportCompleteViewProps {
  batch: ImportBatchDTO;
  confirmResult: ImportConfirmResultDTO | null;
  undoing: boolean;
  undoError: string | null;
  onUndo: () => Promise<void>;
  onImportAnother: () => void;
  onViewTransactions: () => void;
}

export function ImportCompleteView({
  batch,
  confirmResult,
  undoing,
  undoError,
  onUndo,
  onImportAnother,
  onViewTransactions,
}: ImportCompleteViewProps) {
  const savedRowCount = confirmResult ? confirmResult.savedRowIds.length : batch.counts.saved;
  const skippedRowCount = confirmResult
    ? confirmResult.skippedRowIds.length
    : Math.max(0, batch.counts.total - batch.counts.saved);
  const ledgerTxCount = confirmResult ? confirmResult.transactions.length : savedRowCount;
  const isPartial = batch.status === "PARTIAL";
  const canUndo = batch.status === "CONFIRMED" || batch.status === "PARTIAL";

  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div
        className={
          isPartial
            ? "rounded-2xl border border-warning-border bg-warning-bg p-5"
            : "rounded-2xl border border-success-border bg-mint p-5"
        }
      >
        <div className="flex items-start gap-3">
          {isPartial ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-green" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-ink">
              {isPartial
                ? `Impor tersimpan sebagian ke ${batch.wallet.name}`
                : `Impor selesai disimpan ke ${batch.wallet.name}`}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
              <strong className="text-ink">{savedRowCount} baris disimpan</strong> ({ledgerTxCount}{" "}
              entri transaksi tercatat), <strong className="text-ink">{skippedRowCount} baris dilewati</strong>.
              {isPartial
                ? " Sebagian baris belum tersimpan. Batalkan impor untuk meninjau ulang atau lihat transaksi yang sudah masuk."
                : " Kunci idempoten mencegah penggandaan jika permintaan terulang."}
            </p>
          </div>
        </div>
      </div>

      {undoError ? (
        <p role="alert" className="rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-xs font-medium text-danger">
          {undoError}
        </p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {canUndo ? (
          <Button
            type="button"
            variant="secondary"
            size="md"
            isLoading={undoing}
            loadingLabel="Membatalkan..."
            onClick={() => void onUndo()}
            className="w-full sm:w-auto"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Batalkan impor (Undo)
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          size="md"
          disabled={undoing}
          onClick={onImportAnother}
          className="w-full sm:w-auto"
        >
          Impor berkas lain
        </Button>
        <Button
          type="button"
          size="md"
          disabled={undoing}
          onClick={onViewTransactions}
          className="w-full sm:ml-auto sm:w-auto"
        >
          Lihat transaksi
        </Button>
      </div>
    </div>
  );
}
