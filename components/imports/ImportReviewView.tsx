"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  Info,
  Search,
  X,
} from "lucide-react";
import { CATEGORY_LABELS, categoriesForType } from "@/components/transactions/categories";
import { Button } from "@/components/ui/Button";
import { scopeLabel } from "@/components/wallets/scope";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  ImportBatchDTO,
  ImportDraftRowDTO,
  ImportDraftRowStatus,
  ImportDraftRowType,
  WalletDTO,
} from "@/types/api";
import {
  IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE,
  IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE,
} from "@/types/api";
import {
  buildTypeChangePatch,
  collectConfirmableRowIds,
  computeImportFilterCounts,
  filterImportRows,
  groupImportRowsByDate,
  summarizeSelectedImportRows,
  type ImportReviewFilter,
} from "./import-review-helpers";

export interface ImportDraftRowPatch {
  included?: boolean;
  type?: ImportDraftRowType;
  category?: string | null;
  targetWalletId?: string | null;
  merchant?: string | null;
  reviewStatus?: "READY" | "NEEDS_REVIEW" | "DUPLICATE_CANDIDATE" | "INVALID" | "SKIPPED";
}

export interface ImportReviewViewProps {
  batch: ImportBatchDTO;
  rows: ImportDraftRowDTO[];
  nextCursor: string | null;
  wallets: WalletDTO[];
  undoBanner: boolean;
  reviewError: string | null;
  rowErrors: Record<string, string>;
  updatingRowIds: ReadonlySet<string>;
  loadingMore: boolean;
  loadingAll: boolean;
  bulkSelecting: boolean;
  confirming: boolean;
  onBackToUpload: () => void;
  onClose: () => void;
  onOpenBatchWalletPicker: () => void;
  onOpenTransferWalletPicker: (rowId: string) => void;
  onPatchRow: (rowId: string, patch: ImportDraftRowPatch) => Promise<ImportDraftRowDTO | null>;
  onBulkSelectReady: (rowIds: string[]) => Promise<void>;
  onLoadMore: () => Promise<void>;
  onLoadAllPages: () => Promise<void>;
  onConfirm: (rowIds: string[]) => Promise<void>;
}

const FILTER_TABS: ReadonlyArray<readonly [ImportReviewFilter, string]> = [
  ["ALL", "Semua"],
  ["NEEDS_REVIEW", "Perlu dicek"],
  ["DUPLICATE_CANDIDATE", "Duplikat"],
  ["READY", "Siap"],
  ["SKIPPED", "Dilewati"],
];

function statusBadgeMeta(status: ImportDraftRowStatus, included: boolean) {
  if (status === "INVALID") {
    return {
      toneClass: "border-danger-border bg-danger-bg text-danger",
      label: "Perlu diperbaiki",
    };
  }
  if (status === "SAVE_FAILED") {
    return {
      toneClass: "border-danger-border bg-danger-bg text-danger",
      label: "Gagal disimpan",
    };
  }
  if (status === "DUPLICATE_CANDIDATE") {
    return {
      toneClass: included
        ? "border-warning-border bg-warning-bg text-warning"
        : "border-danger-border bg-danger-bg text-danger",
      label: included ? "Duplikat (tetap ikutkan)" : "Kandidat duplikat",
    };
  }
  if (status === "NEEDS_REVIEW") {
    return {
      toneClass: "border-warning-border bg-warning-bg text-warning",
      label: "Perlu dicek",
    };
  }
  if (status === "SKIPPED" || !included) {
    return {
      toneClass: "border-card-border bg-surface-subtle text-ink-3",
      label: "Dilewati",
    };
  }
  return null;
}

function statusFilterForRow(row: ImportDraftRowDTO): ImportReviewFilter {
  if (row.reviewStatus === "NEEDS_REVIEW" || row.reviewStatus === "INVALID" || row.reviewStatus === "SAVE_FAILED") {
    return "NEEDS_REVIEW";
  }
  if (row.reviewStatus === "DUPLICATE_CANDIDATE") return "DUPLICATE_CANDIDATE";
  if (row.reviewStatus === "SKIPPED" || !row.included) return "SKIPPED";
  return "READY";
}

function filterLabel(filter: ImportReviewFilter): string {
  return FILTER_TABS.find(([id]) => id === filter)?.[1] ?? "Semua";
}

function sourceStatusLabel(sourceStatus: string | null): string {
  if (!sourceStatus) return "Tidak diketahui";
  if (sourceStatus === "SETTLED") return "SETTLED";
  if (sourceStatus === "PENDING") return "PENDING";
  if (sourceStatus === "FAILED") return "FAILED";
  if (sourceStatus === "CANCELLED") return "CANCELLED";
  if (sourceStatus === "REFUNDED") return "REFUNDED";
  return sourceStatus;
}

export function ImportReviewView({
  batch,
  rows,
  nextCursor,
  wallets,
  undoBanner,
  reviewError,
  rowErrors,
  updatingRowIds,
  loadingMore,
  loadingAll,
  bulkSelecting,
  confirming,
  onBackToUpload,
  onClose,
  onOpenBatchWalletPicker,
  onOpenTransferWalletPicker,
  onPatchRow,
  onBulkSelectReady,
  onLoadMore,
  onLoadAllPages,
  onConfirm,
}: ImportReviewViewProps) {
  const [filter, setFilter] = useState<ImportReviewFilter>("ALL");
  const [query, setQuery] = useState("");
  const [expandedRowId, setExpandedRowId] = useState<string | null>(() => {
    const firstActionable = rows.find(
      (r) => r.reviewStatus === "NEEDS_REVIEW" || r.reviewStatus === "INVALID",
    );
    return firstActionable?.id ?? null;
  });
  const [rawOpenMap, setRawOpenMap] = useState<Record<string, boolean>>({});
  const [merchantDrafts, setMerchantDrafts] = useState<Record<string, string>>({});
  const [movedRow, setMovedRow] = useState<{ id: string; status: ImportReviewFilter } | null>(null);
  const [recentlySavedRowId, setRecentlySavedRowId] = useState<string | null>(null);
  const activeFilterRef = useRef(filter);

  const changeFilter = (nextFilter: ImportReviewFilter) => {
    activeFilterRef.current = nextFilter;
    setFilter(nextFilter);
  };

  const walletsById = useMemo(
    () => new Map(wallets.map((wallet) => [wallet.id, wallet])),
    [wallets],
  );

  const counts = useMemo(
    () => computeImportFilterCounts(rows, batch.counts, nextCursor !== null),
    [rows, batch.counts, nextCursor],
  );

  const visibleRows = useMemo(
    () => filterImportRows(rows, filter, query, walletsById),
    [rows, filter, query, walletsById],
  );

  const groupedVisibleRows = useMemo(
    () => groupImportRowsByDate(visibleRows),
    [visibleRows],
  );

  const selectedSummary = useMemo(
    () => summarizeSelectedImportRows(rows, nextCursor ? batch.counts.total : rows.length),
    [rows, nextCursor, batch.counts.total],
  );

  const confirmableRowIds = useMemo(() => collectConfirmableRowIds(rows), [rows]);

  const bulkEligibleRowIds = useMemo(
    () =>
      rows
        .filter(
          (row) =>
            !row.included &&
            row.reviewStatus !== "SAVED" &&
            row.reviewStatus !== "DUPLICATE_CANDIDATE" &&
            row.reviewStatus !== "INVALID" &&
            row.sourceStatus === "SETTLED" &&
            row.occurredAt !== null &&
            row.amountMinor !== null &&
            row.amountMinor > 0 &&
            row.type !== null &&
            (row.type !== "TRANSFER" ||
              (row.targetWalletId !== null && row.targetWalletId !== batch.wallet.id)),
        )
        .map((row) => row.id),
    [rows, batch.wallet.id],
  );

  const reviewProgressPct = useMemo(() => {
    const total = nextCursor ? batch.counts.total : rows.length;
    if (total === 0) return 0;
    const needsCheck = nextCursor
      ? batch.counts.needsReview + batch.counts.invalid
      : counts.NEEDS_REVIEW;
    const resolved = Math.max(0, total - needsCheck);
    return Math.max(20, Math.round((resolved / total) * 100));
  }, [batch.counts.invalid, batch.counts.needsReview, batch.counts.total, counts.NEEDS_REVIEW, nextCursor, rows.length]);

  const checksum = batch.checksumSummary;
  const hasBalances = checksum.openingBalance !== null || checksum.closingBalance !== null;
  const isReadOnlyBatch = batch.status !== "REVIEW";

  const commitMerchantIfChanged = async (row: ImportDraftRowDTO) => {
    const draft = merchantDrafts[row.id];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    const current = row.merchant ?? "";
    if (trimmed === current) {
      setMerchantDrafts((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      return;
    }
    const ok = await patchRow(row.id, { merchant: trimmed || null });
    if (ok) {
      setMerchantDrafts((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
    }
  };

  const patchRow = async (rowId: string, patch: ImportDraftRowPatch): Promise<boolean> => {
    setRecentlySavedRowId(null);
    const updated = await onPatchRow(rowId, patch);
    if (!updated) return false;
    setRecentlySavedRowId(rowId);
    const nextFilter = statusFilterForRow(updated);
    const currentFilter = activeFilterRef.current;
    if (currentFilter !== "ALL" && nextFilter !== currentFilter) {
      setMovedRow({ id: rowId, status: nextFilter });
    } else {
      setMovedRow(null);
    }
    return true;
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-card-border">
        <div className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onBackToUpload}
              aria-label="Kembali ke unggah"
              className="-ml-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-base font-bold tracking-tight text-ink">
                Tinjau draft
              </h2>
              <p className="truncate text-xs text-ink-3">
                {batch.sourceFormat === "PDF_TEXT" ? "PDF teks" : batch.sourceFormat} ·{" "}
                {batch.counts.total} baris
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 sm:flex-1">
            <button
              type="button"
              disabled={isReadOnlyBatch}
              onClick={onOpenBatchWalletPicker}
              aria-haspopup="dialog"
              className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl border border-card-border bg-surface-subtle px-3 text-xs font-semibold text-ink transition-colors hover:bg-card disabled:cursor-not-allowed disabled:opacity-60 sm:ml-auto sm:flex-initial sm:max-w-[260px]"
            >
              <span className="truncate">
                {scopeLabel(batch.wallet.scope)} · {batch.wallet.name}
              </span>
              {!isReadOnlyBatch ? (
                <span className="shrink-0 text-green">Ganti</span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup impor mutasi"
              className="-mr-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div
          role="progressbar"
          aria-label="Progres peninjauan draft"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={reviewProgressPct}
          className="h-1 w-full bg-row-divider"
        >
          <div
            style={{ width: `${reviewProgressPct}%` }}
            className="h-full bg-brand-green transition-all motion-reduce:transition-none"
          />
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {undoBanner ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl border border-warning-border bg-warning-bg px-4 py-3 text-xs font-medium text-warning"
          >
            Impor dibatalkan. Draft dibuka kembali dan transaksi hasil impor sudah dihapus dari daftar aktif.
          </div>
        ) : null}

        {reviewError ? (
          <div
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-xs font-medium text-danger"
          >
            {reviewError}
          </div>
        ) : null}

        {movedRow ? (
          <div role="status" aria-live="polite" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-card-border bg-surface-subtle px-4 py-3 text-xs text-ink-2">
            <span>Baris ini berpindah dari “{filterLabel(filter)}” ke “{filterLabel(movedRow.status)}”.</span>
            <button
              type="button"
              className="min-h-11 rounded-xl px-2 font-semibold underline underline-offset-2"
              onClick={() => {
                changeFilter(movedRow.status);
                setExpandedRowId(movedRow.id);
                setMovedRow(null);
              }}
            >
              Tampilkan di {filterLabel(movedRow.status)}
            </button>
          </div>
        ) : null}

        <div className="space-y-2.5 rounded-2xl border border-card-border bg-surface-subtle p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {checksum.available && checksum.matched === true ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-green">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                Checksum cocok
              </span>
            ) : checksum.available && checksum.matched === false ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-warning">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Checksum tidak cocok, periksa ulang baris
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 font-medium text-ink-3">
                <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                Checksum tidak tersedia
              </span>
            )}
            {checksum.skippedOpeningBalanceRows > 0 ? (
              <span className="text-ink-3">
                {checksum.skippedOpeningBalanceRows} SALDO AWAL dilewati
              </span>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3 border-t border-card-border pt-2.5 sm:flex sm:flex-wrap sm:items-center sm:gap-5">
            {checksum.debitCount !== null || checksum.debitTotal !== null ? (
              <div>
                <div className="text-ink-2">
                  Debit{checksum.debitCount !== null ? ` (${checksum.debitCount})` : ""}
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-ink">
                  {checksum.debitTotal !== null ? formatIDR(checksum.debitTotal) : "-"}
                </div>
              </div>
            ) : null}
            {checksum.creditCount !== null || checksum.creditTotal !== null ? (
              <div>
                <div className="text-ink-2">
                  Kredit{checksum.creditCount !== null ? ` (${checksum.creditCount})` : ""}
                </div>
                <div className="mt-0.5 text-sm font-bold tabular-nums text-green">
                  {checksum.creditTotal !== null ? `+${formatIDR(checksum.creditTotal)}` : "-"}
                </div>
              </div>
            ) : null}
            {hasBalances ? (
              <div className="col-span-2 flex flex-wrap gap-4 sm:ml-auto">
                {checksum.openingBalance !== null ? (
                  <div>
                    <div className="text-ink-2">Saldo awal</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-ink">
                      {formatIDR(checksum.openingBalance)}
                    </div>
                  </div>
                ) : null}
                {checksum.closingBalance !== null ? (
                  <div>
                    <div className="text-ink-2">Saldo akhir</div>
                    <div className="mt-0.5 font-semibold tabular-nums text-ink">
                      {formatIDR(checksum.closingBalance)}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Cari baris mutasi"
                placeholder="Cari toko atau keterangan..."
                className="h-11 w-full rounded-xl border border-input-border bg-card pr-10 pl-9 text-xs text-ink placeholder:text-placeholder"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Hapus pencarian baris"
                  className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-surface-subtle hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <button
              type="button"
              disabled={isReadOnlyBatch || bulkSelecting || bulkEligibleRowIds.length === 0}
              onClick={() => void onBulkSelectReady(bulkEligibleRowIds)}
              className="h-11 shrink-0 whitespace-nowrap rounded-xl border border-card-border bg-surface-subtle px-3.5 text-xs font-semibold text-ink transition-colors hover:bg-card disabled:cursor-not-allowed disabled:opacity-50"
            >
              {bulkSelecting ? "Memilih..." : "Pilih semua siap"}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter status baris">
            {FILTER_TABS.map(([id, label]) => {
              const active = filter === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    changeFilter(id);
                    setMovedRow(null);
                  }}
                  className={cn(
                    "min-h-11 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors",
                    active
                      ? "border-brand-green bg-brand-green text-white"
                      : "border-card-border bg-surface-subtle text-ink-2 hover:bg-card",
                  )}
                >
                  {label} ({counts[id]})
                </button>
              );
            })}
          </div>
        </div>

        {groupedVisibleRows.length === 0 ? (
          <div className="rounded-2xl border border-card-border bg-surface-subtle p-8 text-center">
            <p className="text-sm font-semibold text-ink">Tidak ada baris yang cocok</p>
            <p className="mt-1 text-xs text-ink-2">
              Ubah kata kunci pencarian atau tampilkan semua baris draft.
            </p>
            <Button
              type="button"
              size="md"
              onClick={() => {
                changeFilter("ALL");
                setQuery("");
              }}
              className="mt-3"
            >
              Tampilkan semua baris
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {groupedVisibleRows.map((group) => (
              <section
                key={group.date}
                className="overflow-hidden rounded-2xl border border-card-border bg-card"
              >
                <h3 className="border-b border-row-divider px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                  {group.label}
                </h3>
                <ul className="divide-y divide-row-divider">
                  {group.rows.map((row) => {
                    const badge = statusBadgeMeta(row.reviewStatus, row.included);
                    const isExpanded = expandedRowId === row.id;
                    const showRaw = Boolean(rawOpenMap[row.id]);
                    const isUpdating = updatingRowIds.has(row.id);
                    const rowError = rowErrors[row.id];
                    const rowTitle = row.merchant?.trim() || "Tanpa nama toko";
                    const targetWalletName = row.targetWalletId
                      ? (walletsById.get(row.targetWalletId)?.name ?? "Dompet dipilih")
                      : null;

                    const isDangerAmount =
                      row.reviewStatus === "INVALID" ||
                      row.reviewStatus === "SAVE_FAILED" ||
                      (row.reviewStatus === "DUPLICATE_CANDIDATE" && !row.included);
                    const amountColorClass = isDangerAmount
                      ? "text-danger"
                      : row.type === "MONEY_IN"
                        ? "text-green"
                        : "text-ink";
                    const signedPrefix =
                      row.type === "MONEY_IN" ? "+" : row.type === "MONEY_OUT" ? "-" : "";

                    const subtitleText =
                      row.type === "TRANSFER"
                        ? row.issues.includes(IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE)
                          ? "Arah transfer belum jelas · perlu dicek"
                          : `Transfer keluar · ${targetWalletName ? `ke ${targetWalletName}` : "pilih dompet tujuan"}`
                        : row.issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE)
                          ? "Kemungkinan transfer masuk · perlu dicek"
                        : `${row.category ? (CATEGORY_LABELS[row.category] ?? row.category) : "Tanpa kategori"}${row.confidence !== null && row.confidence >= 0.7 ? " · Saran" : ""}`;

                    const merchantValue = merchantDrafts[row.id] ?? row.merchant ?? "";
                    const categoryOptions =
                      row.type === "MONEY_IN" || row.type === "MONEY_OUT"
                        ? categoriesForType(row.type)
                        : [];

                    return (
                      <li
                        key={row.id}
                        className={cn(row.included ? "bg-card" : "bg-surface-subtle")}
                      >
                        <div className="flex items-start gap-2 px-4 py-3">
                          <button
                            type="button"
                            disabled={isReadOnlyBatch || isUpdating || row.reviewStatus === "SAVED"}
                            aria-label={row.included ? `Lewati ${rowTitle}` : `Ikutkan ${rowTitle}`}
                            aria-pressed={row.included}
                            onClick={() => {
                              void patchRow(row.id, { included: !row.included }).then((ok) => {
                                if (!ok) setExpandedRowId(row.id);
                              });
                            }}
                            className="flex min-h-11 min-w-11 shrink-0 items-center justify-start disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <span
                              className={cn(
                                "flex h-5 w-5 items-center justify-center rounded-md border",
                                row.included
                                  ? "border-brand-green bg-brand-green text-white"
                                  : "border-input-border bg-card text-transparent",
                              )}
                            >
                              {row.included ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-expanded={isExpanded}
                            onClick={() => setExpandedRowId(isExpanded ? null : row.id)}
                            className="flex min-h-11 min-w-0 flex-1 items-start justify-between gap-2.5 py-1 text-left"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div
                                className={cn(
                                  "text-[15px] font-medium leading-snug text-ink",
                                  !row.included && "opacity-70",
                                )}
                              >
                                {rowTitle}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
                                <span className="inline-flex items-center gap-1">
                                  {row.type === "TRANSFER" ? (
                                    <ArrowLeftRight className="h-3 w-3" aria-hidden="true" />
                                  ) : row.type === "MONEY_IN" ? (
                                    <ArrowDownLeft className="h-3 w-3 text-green" aria-hidden="true" />
                                  ) : (
                                    <ArrowUpRight className="h-3 w-3 text-ink-3" aria-hidden="true" />
                                  )}
                                  {subtitleText}
                                </span>
                                {row.sourceLocation ? <span>· {row.sourceLocation}</span> : null}
                              </div>
                              {badge ? (
                                <div>
                                  <span
                                    className={cn(
                                      "inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                                      badge.toneClass,
                                    )}
                                  >
                                    {badge.label}
                                  </span>
                                </div>
                              ) : null}
                              {row.duplicateHint ? (
                                <p className="text-xs leading-relaxed text-danger">
                                  {row.duplicateHint}
                                </p>
                              ) : null}
                              {row.issues.length > 0 ? (
                                <p
                                  id={row.issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE) ? `import-issue-${row.id}` : undefined}
                                  className="text-xs leading-relaxed text-warning"
                                >
                                  {row.issues.join(" ")}
                                </p>
                              ) : null}
                              {rowError ? (
                                <p role="alert" className="text-xs font-medium text-danger">
                                  {rowError}
                                </p>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 items-center gap-1.5 pt-0.5">
                              <span
                                className={cn(
                                  "whitespace-nowrap text-[15px] font-bold tabular-nums",
                                  amountColorClass,
                                  !row.included && "opacity-70",
                                )}
                              >
                                {row.amountMinor !== null
                                  ? `${signedPrefix}${formatIDR(row.amountMinor)}`
                                  : "-"}
                              </span>
                              <span className="text-ink-3" aria-hidden="true">
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </span>
                            </div>
                          </button>
                        </div>

                        {isExpanded ? (
                          <div className="space-y-3.5 border-t border-row-divider bg-surface-subtle px-4 py-3.5">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                              <div>
                                <span className="block text-[11px] font-semibold uppercase text-ink-2">
                                  Jenis transaksi
                                </span>
                                <div className="mt-1.5 grid h-11 grid-cols-3 gap-1 rounded-full bg-card ring-1 ring-inset ring-card-border">
                                  {(
                                    [
                                      ["MONEY_OUT", "Keluar"],
                                      ["MONEY_IN", "Masuk"],
                                      ["TRANSFER", "Transfer"],
                                    ] as const
                                  ).map(([typeId, lbl]) => {
                                    const active = row.type === typeId;
                                    return (
                                      <button
                                        key={typeId}
                                        type="button"
                                        disabled={
                                          isReadOnlyBatch ||
                                          isUpdating ||
                                          row.reviewStatus === "SAVED" ||
                                          (typeId === "TRANSFER" && row.issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE))
                                        }
                                        aria-describedby={
                                          typeId === "TRANSFER" && row.issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE)
                                            ? `import-issue-${row.id}`
                                            : undefined
                                        }
                                        aria-pressed={active}
                                        onClick={() => {
                                          if (row.type === typeId) return;
                                          void patchRow(
                                            row.id,
                                            buildTypeChangePatch(typeId, row.category),
                                          );
                                        }}
                                        className={cn(
                                          "min-h-11 rounded-full px-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                                          active
                                            ? "bg-brand-green text-white"
                                            : "text-ink-2 hover:text-ink",
                                        )}
                                      >
                                        {lbl}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {row.type === "TRANSFER" ? (
                                <div>
                                  <span className="block text-[11px] font-semibold uppercase text-ink-2">
                                    Dompet pasangan (Transfer)
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isReadOnlyBatch || isUpdating || row.reviewStatus === "SAVED"}
                                    onClick={() => onOpenTransferWalletPicker(row.id)}
                                    aria-haspopup="dialog"
                                    className="mt-1.5 flex h-11 w-full items-center justify-between gap-2 rounded-xl border border-input-border bg-card px-3 text-left text-xs font-semibold text-ink hover:bg-surface-subtle disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <span className="truncate">
                                      {targetWalletName ?? "Pilih dompet pasangan"}
                                    </span>
                                    <span className="shrink-0 text-green">Ganti</span>
                                  </button>
                                </div>
                              ) : (
                                <div>
                                  <label
                                    htmlFor={`import-cat-${row.id}`}
                                    className="block text-[11px] font-semibold uppercase text-ink-2"
                                  >
                                    Kategori
                                  </label>
                                  <select
                                    id={`import-cat-${row.id}`}
                                    disabled={
                                      isReadOnlyBatch ||
                                      isUpdating ||
                                      row.reviewStatus === "SAVED" ||
                                      categoryOptions.length === 0
                                    }
                                    value={row.category ?? ""}
                                    onChange={(event) => {
                                      if (!event.target.value) return;
                                      void patchRow(row.id, { category: event.target.value });
                                    }}
                                    className="mt-1.5 h-11 w-full rounded-xl border border-input-border bg-card px-3 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {row.category === null ? (
                                      <option value="" disabled>
                                        Pilih kategori
                                      </option>
                                    ) : null}
                                    {categoryOptions.map((cat) => (
                                      <option key={cat} value={cat}>
                                        {CATEGORY_LABELS[cat] ?? cat}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              )}

                              <div>
                                <label
                                  htmlFor={`import-merchant-${row.id}`}
                                  className="block text-[11px] font-semibold uppercase text-ink-2"
                                >
                                  Nama toko
                                </label>
                                <input
                                  id={`import-merchant-${row.id}`}
                                  type="text"
                                  maxLength={120}
                                  disabled={isReadOnlyBatch || isUpdating || row.reviewStatus === "SAVED"}
                                  value={merchantValue}
                                  onChange={(event) =>
                                    setMerchantDrafts((prev) => ({
                                      ...prev,
                                      [row.id]: event.target.value,
                                    }))
                                  }
                                  onBlur={() => void commitMerchantIfChanged(row)}
                                  onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                      event.preventDefault();
                                      void commitMerchantIfChanged(row);
                                    }
                                  }}
                                  className="mt-1.5 h-11 w-full rounded-xl border border-input-border bg-card px-3 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
                                />
                              </div>
                            </div>

                            {isUpdating || recentlySavedRowId === row.id ? (
                              <p role="status" aria-live="polite" className="text-xs font-medium text-ink-2">
                                {isUpdating ? "Menyimpan perubahan…" : "Perubahan tersimpan."}
                              </p>
                            ) : null}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                              {row.rawSnippet ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRawOpenMap((prev) => ({
                                      ...prev,
                                      [row.id]: !prev[row.id],
                                    }))
                                  }
                                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-1 text-xs font-semibold text-green hover:underline"
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                  {showRaw ? "Sembunyikan teks asli mutasi" : "Lihat teks asli mutasi"}
                                </button>
                              ) : (
                                <span className="text-[11px] text-ink-3">
                                  Teks asli tidak tersedia
                                </span>
                              )}
                              <span className="text-[11px] text-ink-3">
                                Status sumber: {sourceStatusLabel(row.sourceStatus)}
                              </span>
                            </div>

                            {showRaw && row.rawSnippet ? (
                              <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-card-border bg-card p-2.5 text-[11px] leading-relaxed text-ink-2">
                                {row.rawSnippet}
                              </pre>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}

        {nextCursor ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-card-border bg-surface-subtle p-4 text-center sm:flex-row sm:justify-between sm:text-left">
            <p className="text-xs text-ink-2">
              Menampilkan {rows.length} dari {batch.counts.total} baris. Muat semua baris sebelum menyimpan.
            </p>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isLoading={loadingMore}
                loadingLabel="Memuat"
                onClick={() => void onLoadMore()}
                className="w-full sm:w-auto"
              >
                Muat lebih banyak
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                isLoading={loadingAll}
                loadingLabel="Memuat semua"
                onClick={() => void onLoadAllPages()}
                className="w-full sm:w-auto"
              >
                Muat semua baris
              </Button>
            </div>
          </div>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-card-border bg-card px-4 py-4 sm:flex sm:items-center sm:justify-between sm:gap-4 sm:px-6">
        <div className="text-xs">
          <div className="font-bold text-ink">
            {selectedSummary.total} dipilih · {selectedSummary.out} keluar, {selectedSummary.in} masuk,{" "}
            {selectedSummary.transfer} transfer
          </div>
          <div className="mt-0.5 text-ink-3">
            {selectedSummary.skipped} baris dilewati · Disimpan ke {batch.wallet.name}
          </div>
        </div>

        <Button
          type="button"
          size="md"
          disabled={
            isReadOnlyBatch ||
            nextCursor !== null ||
            confirmableRowIds.length === 0 ||
            confirming
          }
          isLoading={confirming}
          loadingLabel="Menyimpan..."
          onClick={() => void onConfirm(confirmableRowIds)}
          className="mt-3 w-full sm:mt-0 sm:w-auto sm:shrink-0"
        >
          {nextCursor !== null
            ? "Muat semua baris dulu"
            : `Simpan ${confirmableRowIds.length} transaksi`}
        </Button>
      </div>
    </div>
  );
}
