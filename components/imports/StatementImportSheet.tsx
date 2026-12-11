"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { WalletFormSheet } from "@/components/wallets/WalletFormSheet";
import { WalletPickerSheet } from "@/components/wallets/WalletPickerSheet";
import {
  LAST_USED_WALLET_KEY,
  MAX_RECENT_WALLETS,
  RECENT_WALLET_IDS_KEY,
  readRecentWalletIdsFromStorage,
} from "@/components/wallets/wallet-picker-filter";
import { useAnimatedClose } from "@/hooks/useAnimatedClose";
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  ImportBatchDTO,
  ImportBatchPageDTO,
  ImportConfirmResultDTO,
  ImportDraftRowDTO,
  ImportUndoResultDTO,
  WalletDTO,
} from "@/types/api";
import {
  adjustImportBatchCountsForRow,
  mapImportErrorCopy,
  mergeImportRows,
} from "./import-review-helpers";
import { ImportCompleteView } from "./ImportCompleteView";
import { ImportLoadingView } from "./ImportLoadingView";
import { ImportReviewView, type ImportDraftRowPatch } from "./ImportReviewView";
import {
  ImportUploadView,
  type DuplicateImportBatchMeta,
  type UploadRecoveryState,
} from "./ImportUploadView";

type ImportStep = "upload" | "loading" | "review" | "complete";

type PickerTarget =
  | { kind: "upload" }
  | { kind: "batch" }
  | { kind: "transfer"; rowId: string }
  | null;

export interface StatementImportSheetProps {
  open: boolean;
  wallets: WalletDTO[];
  onClose: () => void;
  onWalletCreated: (wallet: WalletDTO) => void;
  onTransactionsMutated: (notice: string) => void;
}

function recordRecentWalletId(walletId: string): string[] {
  try {
    const existing = readRecentWalletIdsFromStorage();
    const updated = [walletId, ...existing.filter((id) => id !== walletId)].slice(
      0,
      MAX_RECENT_WALLETS,
    );
    window.localStorage.setItem(LAST_USED_WALLET_KEY, walletId);
    window.localStorage.setItem(RECENT_WALLET_IDS_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [walletId];
  }
}

export function StatementImportSheet({
  open,
  wallets,
  onClose,
  onWalletCreated,
  onTransactionsMutated,
}: StatementImportSheetProps) {
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const [step, setStep] = useState<ImportStep>("upload");
  const [recentWalletIds, setRecentWalletIds] = useState<string[]>([]);
  const [chosenWalletId, setChosenWalletId] = useState<string | null>(null);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [loadingFileName, setLoadingFileName] = useState("");
  const [uploadRecovery, setUploadRecovery] = useState<UploadRecoveryState | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [openingDuplicate, setOpeningDuplicate] = useState(false);

  const [batch, setBatch] = useState<ImportBatchDTO | null>(null);
  const [rows, setRows] = useState<ImportDraftRowDTO[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [undoBanner, setUndoBanner] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [updatingRowIds, setUpdatingRowIds] = useState<Set<string>>(() => new Set());
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const [bulkSelecting, setBulkSelecting] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const [confirmResult, setConfirmResult] = useState<ImportConfirmResultDTO | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoError, setUndoError] = useState<string | null>(null);

  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [pickerKey, setPickerKey] = useState(0);
  const [createTarget, setCreateTarget] = useState<PickerTarget>(null);
  const [walletFormOpen, setWalletFormOpen] = useState(false);

  const activeWallets = useMemo(
    () => wallets.filter((wallet) => wallet.archivedAt === null),
    [wallets],
  );

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      setRecentWalletIds(readRecentWalletIdsFromStorage());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const selectedUploadWallet = useMemo(() => {
    if (chosenWalletId) {
      const explicit = activeWallets.find((wallet) => wallet.id === chosenWalletId);
      if (explicit) return explicit;
    }
    for (const recentId of recentWalletIds) {
      const recentMatch = activeWallets.find((wallet) => wallet.id === recentId);
      if (recentMatch) return recentMatch;
    }
    return activeWallets[0] ?? null;
  }, [activeWallets, chosenWalletId, recentWalletIds]);

  const resetSheetState = useCallback(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setStep("upload");
    setPendingFile(null);
    setLoadingFileName("");
    setUploadRecovery(null);
    setWalletError(null);
    setOpeningDuplicate(false);
    setBatch(null);
    setRows([]);
    setNextCursor(null);
    setUndoBanner(false);
    setReviewError(null);
    setRowErrors({});
    setUpdatingRowIds(new Set());
    setLoadingMore(false);
    setLoadingAll(false);
    setBulkSelecting(false);
    setConfirming(false);
    setConfirmResult(null);
    setUndoing(false);
    setUndoError(null);
    setPickerTarget(null);
    setCreateTarget(null);
    setWalletFormOpen(false);
  }, []);

  const handleClose = useCallback(() => {
    resetSheetState();
    onClose();
  }, [onClose, resetSheetState]);

  const { closing, requestClose } = useAnimatedClose(handleClose);
  useDialogFocusTrap(open, panelRef, requestClose);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  const handleAuthRedirect = useCallback(
    (status: number): boolean => {
      if (status === 401) {
        router.push("/login");
        return true;
      }
      if (status === 403) {
        router.push("/waiting-for-approval");
        return true;
      }
      return false;
    },
    [router],
  );

  const loadBatchPage = useCallback(
    async (batchId: string, cursor?: string | null, limit = 50) => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (cursor) params.set("cursor", cursor);
      return apiRequest<ImportBatchPageDTO>(`/api/imports/${batchId}?${params.toString()}`);
    },
    [],
  );

  const submitFile = async (file: File, pdfPassword?: string) => {
    if (!selectedUploadWallet) {
      setWalletError("Pilih dompet tujuan terlebih dahulu.");
      return;
    }

    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    // Hold file in memory only while uploading or retrying PDF password unlock.
    setPendingFile(file);
    setLoadingFileName(file.name || "mutasi");
    setWalletError(null);
    setUploadRecovery(null);
    setStep("loading");

    const formData = new FormData();
    formData.append("file", file);
    formData.append("walletId", selectedUploadWallet.id);
    if (pdfPassword !== undefined && pdfPassword !== "") {
      formData.append("pdfPassword", pdfPassword);
    }

    try {
      const response = await apiRequest<ImportBatchPageDTO>("/api/imports", {
        method: "POST",
        headers: idempotencyHeaders(),
        body: formData,
        signal: controller.signal,
        timeoutMs: 30_000,
      });

      if (controller.signal.aborted) return;
      if (handleAuthRedirect(response.status)) return;

      if (response.ok && response.data) {
        setPendingFile(null);
        setRecentWalletIds(recordRecentWalletId(selectedUploadWallet.id));
        setBatch(response.data.batch);
        setRows(response.data.rows);
        setNextCursor(response.data.nextCursor);
        setUndoBanner(false);
        setReviewError(null);
        setRowErrors({});
        setConfirmResult(null);
        setUndoError(null);
        setStep("review");
        return;
      }

      const err = response.data?.error;
      const copy = mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors);
      if (copy.kind !== "password") {
        setPendingFile(null);
      }
      setUploadRecovery({
        code: err?.code,
        copy,
        existingBatch: (err?.existingBatch as DuplicateImportBatchMeta | undefined) ?? null,
      });
      setStep("upload");
    } catch (error) {
      const isAbort =
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === "AbortError");
      if (isAbort) {
        setStep("upload");
        return;
      }
      setPendingFile(null);
      setUploadRecovery({
        copy: {
          kind: "error",
          title: "Koneksi terputus saat mengunggah",
          message: "Periksa koneksi internetmu lalu coba unggah berkas lagi.",
        },
      });
      setStep("upload");
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
    }
  };

  const handleCancelLoading = () => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setPendingFile(null);
    setStep("upload");
  };

  const handleResetUploadFile = () => {
    setPendingFile(null);
    setUploadRecovery(null);
    setWalletError(null);
  };

  const handleOpenExistingBatch = async (batchId: string) => {
    setOpeningDuplicate(true);
    try {
      const response = await loadBatchPage(batchId);
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setPendingFile(null);
        setUploadRecovery({
          code: err?.code,
          copy: mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors),
        });
        return;
      }

      setPendingFile(null);
      setUploadRecovery(null);
      setBatch(response.data.batch);
      setRows(response.data.rows);
      setNextCursor(response.data.nextCursor);
      setUndoBanner(false);
      setReviewError(null);
      setRowErrors({});
      setConfirmResult(null);
      setUndoError(null);
      setStep(
        response.data.batch.status === "CONFIRMED" ||
          response.data.batch.status === "PARTIAL"
          ? "complete"
          : "review",
      );
    } catch {
      setUploadRecovery({
        copy: {
          kind: "error",
          title: "Batch belum dapat dibuka",
          message: "Periksa koneksimu lalu coba lagi.",
        },
      });
    } finally {
      setOpeningDuplicate(false);
    }
  };

  const refreshBatchFromStart = async (batchId: string, minCount = 50) => {
    let collected: ImportDraftRowDTO[] = [];
    let cursor: string | null = null;
    let latestBatch: ImportBatchDTO | null = null;

    for (let pageIndex = 0; pageIndex < 60; pageIndex += 1) {
      const response = await loadBatchPage(batchId, cursor, 50);
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setReviewError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
        return;
      }
      latestBatch = response.data.batch;
      collected = mergeImportRows(collected, response.data.rows);
      cursor = response.data.nextCursor;
      if (!cursor || collected.length >= minCount) break;
    }

    if (latestBatch) {
      setBatch(latestBatch);
      setRows(collected);
      setNextCursor(cursor);
    }
  };

  const handleChangeBatchWallet = async (wallet: WalletDTO) => {
    if (!batch || wallet.id === batch.wallet.id) return;
    setReviewError(null);
    try {
      const response = await apiRequest<{ batch: ImportBatchDTO }>(
        `/api/imports/${batch.id}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json", ...idempotencyHeaders() },
          body: JSON.stringify({ walletId: wallet.id }),
        },
      );
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setReviewError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
        return;
      }

      setRecentWalletIds(recordRecentWalletId(wallet.id));
      await refreshBatchFromStart(batch.id, Math.max(50, rows.length));
    } catch {
      setReviewError("Dompet batch belum dapat diperbarui. Periksa koneksimu lalu coba lagi.");
    }
  };

  const handlePatchRow = async (
    rowId: string,
    patch: ImportDraftRowPatch,
  ): Promise<ImportDraftRowDTO | null> => {
    if (!batch) return null;
    setReviewError(null);
    setRowErrors((prev) => {
      if (!(rowId in prev)) return prev;
      const next = { ...prev };
      delete next[rowId];
      return next;
    });
    setUpdatingRowIds((prev) => {
      const next = new Set(prev);
      next.add(rowId);
      return next;
    });

    try {
      const response = await apiRequest<{ row: ImportDraftRowDTO }>(
        `/api/imports/${batch.id}/rows/${rowId}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json", ...idempotencyHeaders() },
          body: JSON.stringify(patch),
        },
      );
      if (handleAuthRedirect(response.status)) return null;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        const message = mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message;
        if (err?.code === "IMPORT_EXPIRED" || err?.code === "IMPORT_NOT_REVIEWABLE") {
          setReviewError(message);
        } else {
          setRowErrors((prev) => ({ ...prev, [rowId]: message }));
        }
        return null;
      }

      const updatedRow = response.data.row;
      const previousRow = rows.find((row) => row.id === rowId);
      if (previousRow) {
        setBatch((currentBatch) =>
          currentBatch
            ? {
                ...currentBatch,
                counts: adjustImportBatchCountsForRow(
                  currentBatch.counts,
                  previousRow.reviewStatus,
                  updatedRow.reviewStatus,
                ),
              }
            : currentBatch,
        );
      }
      setRows((prev) => prev.map((row) => (row.id === rowId ? updatedRow : row)));
      return updatedRow;
    } catch {
      setRowErrors((prev) => ({
        ...prev,
        [rowId]: "Perubahan baris belum tersimpan. Periksa koneksimu lalu coba lagi.",
      }));
      return null;
    } finally {
      setUpdatingRowIds((prev) => {
        const next = new Set(prev);
        next.delete(rowId);
        return next;
      });
    }
  };

  const handleBulkSelectReady = async (rowIds: string[]) => {
    if (!batch || rowIds.length === 0) return;
    setBulkSelecting(true);
    setReviewError(null);
    try {
      const CHUNK_SIZE = 4;
      for (let i = 0; i < rowIds.length; i += CHUNK_SIZE) {
        const chunk = rowIds.slice(i, i + CHUNK_SIZE);
        await Promise.all(chunk.map((id) => handlePatchRow(id, { included: true })));
      }
    } finally {
      setBulkSelecting(false);
    }
  };

  const handleLoadMore = async () => {
    if (!batch || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    setReviewError(null);
    try {
      const response = await loadBatchPage(batch.id, nextCursor, 50);
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setReviewError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
        return;
      }
      setBatch(response.data.batch);
      setRows((prev) => mergeImportRows(prev, response.data!.rows));
      setNextCursor(response.data.nextCursor);
    } catch {
      setReviewError("Baris tambahan belum dapat dimuat. Coba lagi.");
    } finally {
      setLoadingMore(false);
    }
  };

  const handleLoadAllPages = async () => {
    if (!batch || !nextCursor || loadingAll) return;
    setLoadingAll(true);
    setReviewError(null);
    try {
      let cursor: string | null = nextCursor;
      let latestBatch = batch;
      let accumulated = rows;
      for (let i = 0; i < 60 && cursor; i += 1) {
        const response = await loadBatchPage(batch.id, cursor, 100);
        if (handleAuthRedirect(response.status)) return;
        if (!response.ok || !response.data) {
          const err = response.data?.error;
          setReviewError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
          break;
        }
        latestBatch = response.data.batch;
        accumulated = mergeImportRows(accumulated, response.data.rows);
        cursor = response.data.nextCursor;
      }
      setBatch(latestBatch);
      setRows(accumulated);
      setNextCursor(cursor);
    } catch {
      setReviewError("Sebagian baris belum dapat dimuat. Coba lagi.");
    } finally {
      setLoadingAll(false);
    }
  };

  const handleConfirm = async (rowIds: string[]) => {
    if (!batch || confirming) return;
    setConfirming(true);
    setReviewError(null);
    try {
      const response = await apiRequest<ImportConfirmResultDTO>(
        `/api/imports/${batch.id}/confirm`,
        {
          method: "POST",
          headers: { "content-type": "application/json", ...idempotencyHeaders() },
          body: JSON.stringify({ rowIds }),
          timeoutMs: 30_000,
        },
      );
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setReviewError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
        return;
      }

      setBatch(response.data.batch);
      setConfirmResult(response.data);
      setUndoError(null);
      setStep("complete");
      onTransactionsMutated("Impor mutasi berhasil disimpan ke daftar transaksi.");
    } catch {
      setReviewError("Konfirmasi impor gagal karena koneksi terputus. Coba lagi.");
    } finally {
      setConfirming(false);
    }
  };

  const handleUndo = async () => {
    if (!batch || undoing) return;
    setUndoing(true);
    setUndoError(null);
    try {
      const response = await apiRequest<ImportUndoResultDTO>(
        `/api/imports/${batch.id}/undo`,
        {
          method: "POST",
          headers: idempotencyHeaders(),
          timeoutMs: 30_000,
        },
      );
      if (handleAuthRedirect(response.status)) return;
      if (!response.ok || !response.data) {
        const err = response.data?.error;
        setUndoError(mapImportErrorCopy(err?.code, err?.message, err?.fieldErrors).message);
        return;
      }

      setConfirmResult(null);
      setUndoBanner(true);
      await refreshBatchFromStart(batch.id, Math.max(50, rows.length));
      setStep("review");
      onTransactionsMutated("Impor dibatalkan. Transaksi hasil impor dihapus dari daftar.");
    } catch {
      setUndoError("Pembatalan impor gagal. Periksa koneksimu lalu coba lagi.");
    } finally {
      setUndoing(false);
    }
  };

  const applySelectedWallet = (target: PickerTarget, wallet: WalletDTO) => {
    if (!target) return;
    if (target.kind === "upload") {
      setChosenWalletId(wallet.id);
      setRecentWalletIds(recordRecentWalletId(wallet.id));
      setWalletError(null);
      return;
    }
    if (target.kind === "batch") {
      void handleChangeBatchWallet(wallet);
      return;
    }
    if (target.kind === "transfer") {
      void handlePatchRow(target.rowId, { targetWalletId: wallet.id });
    }
  };

  const pickerSelectedWalletId = useMemo(() => {
    if (!pickerTarget) return null;
    if (pickerTarget.kind === "upload") return selectedUploadWallet?.id ?? null;
    if (pickerTarget.kind === "batch") return batch?.wallet.id ?? null;
    const row = rows.find((item) => item.id === pickerTarget.rowId);
    return row?.targetWalletId ?? null;
  }, [batch?.wallet.id, pickerTarget, rows, selectedUploadWallet?.id]);

  const pickerExcludeWalletId =
    pickerTarget?.kind === "transfer" ? (batch?.wallet.id ?? null) : null;

  const pickerTitle =
    pickerTarget?.kind === "transfer" ? "Pilih dompet pasangan" : "Pilih dompet";

  if (!open) return null;

  const isReviewStep = step === "review" && batch !== null;

  return (
    <>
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
          aria-labelledby="statement-import-title"
          className={cn(
            "flex max-h-[calc(100dvh-1rem)] w-full flex-col overflow-hidden rounded-t-3xl border border-card-border bg-card shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:max-w-3xl sm:rounded-3xl",
            closing && "modal-closing-panel",
          )}
        >
          {!isReviewStep ? (
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-card-border px-4 py-3.5 sm:px-6">
              <h2 id="statement-import-title" className="text-lg font-bold tracking-tight text-ink">
                {step === "complete" ? "Ringkasan impor" : "Impor mutasi"}
              </h2>
              <button
                type="button"
                onClick={requestClose}
                aria-label="Tutup impor mutasi"
                className="-mr-2 flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle hover:text-ink"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <h2 id="statement-import-title" className="sr-only">
              Tinjau draft impor mutasi
            </h2>
          )}

          {step === "upload" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ImportUploadView
                selectedWallet={selectedUploadWallet}
                activeWalletCount={activeWallets.length}
                isRecentWallet={Boolean(
                  selectedUploadWallet && recentWalletIds[0] === selectedUploadWallet.id,
                )}
                pendingFile={pendingFile}
                recovery={uploadRecovery}
                walletError={walletError}
                openingDuplicate={openingDuplicate}
                onOpenWalletPicker={() => setPickerTarget({ kind: "upload" })}
                onSubmitFile={(file, secret) => void submitFile(file, secret)}
                onResetFile={handleResetUploadFile}
                onOpenExistingBatch={(batchId) => void handleOpenExistingBatch(batchId)}
              />
            </div>
          ) : null}

          {step === "loading" ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ImportLoadingView
                fileName={loadingFileName}
                onCancel={handleCancelLoading}
              />
            </div>
          ) : null}

          {step === "review" && batch !== null ? (
            <ImportReviewView
              batch={batch}
              rows={rows}
              nextCursor={nextCursor}
              wallets={wallets}
              undoBanner={undoBanner}
              reviewError={reviewError}
              rowErrors={rowErrors}
              updatingRowIds={updatingRowIds}
              loadingMore={loadingMore}
              loadingAll={loadingAll}
              bulkSelecting={bulkSelecting}
              confirming={confirming}
              onBackToUpload={() => {
                setStep("upload");
                setReviewError(null);
              }}
              onClose={requestClose}
              onOpenBatchWalletPicker={() => setPickerTarget({ kind: "batch" })}
              onOpenTransferWalletPicker={(rowId) =>
                setPickerTarget({ kind: "transfer", rowId })
              }
              onPatchRow={handlePatchRow}
              onBulkSelectReady={handleBulkSelectReady}
              onLoadMore={handleLoadMore}
              onLoadAllPages={handleLoadAllPages}
              onConfirm={handleConfirm}
            />
          ) : null}

          {step === "complete" && batch !== null ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ImportCompleteView
                batch={batch}
                confirmResult={confirmResult}
                undoing={undoing}
                undoError={undoError}
                onUndo={handleUndo}
                onImportAnother={() => {
                  resetSheetState();
                  setStep("upload");
                }}
                onViewTransactions={requestClose}
              />
            </div>
          ) : null}
        </div>
      </div>

      <WalletPickerSheet
        key={pickerKey}
        open={pickerTarget !== null}
        title={pickerTitle}
        selectedWalletId={pickerSelectedWalletId}
        excludeWalletId={pickerExcludeWalletId}
        recentWalletIds={recentWalletIds}
        onClose={() => setPickerTarget(null)}
        onSelect={(wallet) => applySelectedWallet(pickerTarget, wallet)}
        onCreate={() => {
          setCreateTarget(pickerTarget);
          setPickerTarget(null);
          setPickerKey((key) => key + 1);
          setWalletFormOpen(true);
        }}
      />

      <WalletFormSheet
        key={walletFormOpen ? "import-wallet-create-open" : "import-wallet-create-closed"}
        open={walletFormOpen}
        mode="create"
        onClose={() => {
          setWalletFormOpen(false);
          setCreateTarget(null);
        }}
        onSaved={(created) => {
          onWalletCreated(created);
          applySelectedWallet(createTarget, created);
          setWalletFormOpen(false);
          setCreateTarget(null);
        }}
      />
    </>
  );
}
