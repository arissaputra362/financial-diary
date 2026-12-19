"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  FileDown,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { AnimatePresence, m } from "motion/react";
import { AnimatedAmount } from "@/components/ui/AnimatedAmount";
import { UndoToast } from "@/components/transactions/UndoToast";
import { PageHeader } from "@/components/layout/PageHeader";
import { formatGrams } from "@/lib/gold";
import { apiRequest } from "@/lib/api-client";
import { openPdfBlob } from "@/lib/pdf-download";
import { GoldAssetModal } from "@/components/gold/GoldAssetModal";
import { GoldAssetDetailModal } from "@/components/gold/GoldAssetDetailModal";
import { EmptyState } from "@/components/ui/EmptyState";
import { getGoldBrandLabel, getJewelryTypeLabel, GoldAssetArtwork } from "@/components/gold/GoldAssetArtwork";
import { ConfirmActionDialog } from "@/components/ui/ConfirmActionDialog";
import { GoldAssetType, JewelryType } from "@/lib/generated/prisma/enums";
import { GoldFilterSheet, type GoldFilter } from "@/components/gold/GoldFilterSheet";
import type { GoldPortfolioSummaryDTO } from "@/types/gold";

export interface GoldPageViewProps {
  embedded?: boolean;
  addOpen?: boolean;
  onAddOpenChange?: (open: boolean) => void;
}

export function GoldPageView({
  embedded = false,
  addOpen,
  onAddOpenChange,
}: GoldPageViewProps = {}) {
  const router = useRouter();
  const [data, setData] = useState<GoldPortfolioSummaryDTO | null>(null);
  const [amountsVisible, setAmountsVisible] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [internalOpen, setInternalOpen] = useState(false);
  const modalOpen = addOpen ?? internalOpen;
  const setModalOpen = onAddOpenChange ?? setInternalOpen;
  const [selectedAsset, setSelectedAsset] = useState<GoldPortfolioSummaryDTO["assets"][number] | null>(null);
  const [editingAsset, setEditingAsset] = useState<GoldPortfolioSummaryDTO["assets"][number] | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [assetToDelete, setAssetToDelete] = useState<{ id: string; name: string } | null>(null);
  const [undoItem, setUndoItem] = useState<{ id: string; name: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<GoldFilter>("ALL");
  const [filterOpen, setFilterOpen] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const res = await apiRequest<GoldPortfolioSummaryDTO>("/api/gold/assets");
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (res.status === 403) {
        router.replace("/waiting-for-approval");
        return;
      }
      if (res.ok && res.data) {
        setData(res.data);
        setError(null);
      } else {
        setError(
          res.data?.error?.message ??
            (res.status === 401
              ? "Sesi kamu berakhir. Silakan masuk kembali."
              : "Belum bisa memuat tabungan emas. Coba lagi sebentar.")
        );
      }
    } catch {
      setError("Gagal menghubungi server.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    /* Initial portfolio fetch; loadData owns its loading/error state. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleDelete() {
    const candidate = assetToDelete;
    if (!candidate) return;
    const { id, name } = candidate;
    setDeletingId(id);
    try {
      const res = await apiRequest(`/api/gold/assets/${id}`, { method: "DELETE" });
      if (res.ok) {
        setUndoItem({ id, name });
        setSelectedAsset(null);
        setAssetToDelete(null);
        await loadData();
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleRestore(id: string) {
    try {
      const res = await apiRequest(`/api/gold/assets/${id}/restore`, { method: "POST" });
      if (res.ok) {
        setUndoItem(null);
        await loadData();
      }
    } catch (e) {
      console.error("Gagal membatalkan penghapusan", e);
    }
  }

  async function handleDownloadReport() {
    if (!data || exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const { createGoldReportPdf } = await import("./gold-report-pdf");
      const { blob, filename } = createGoldReportPdf(data);
      await openPdfBlob(blob, filename);
    } catch {
      setExportError("Laporan emas belum bisa dibuat. Coba lagi.");
    } finally {
      setExporting(false);
    }
  }

  const antamPrice = data?.priceInfo?.prices?.find((p) => p.brand === "ANTAM");
  const ubsPrice = data?.priceInfo?.prices?.find((p) => p.brand === "UBS");
  const priceSourceDate = data?.priceInfo?.prices?.[0]?.sourceDate;
  const priceDateLabel = priceSourceDate
    ? new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "Asia/Jakarta",
      }).format(new Date(`${priceSourceDate}T12:00:00+07:00`))
    : null;

  const normalizedQuery = query.trim().toLowerCase();
  const visibleAssets = (data?.assets ?? []).filter((asset) => {
    if (typeFilter === GoldAssetType.BULLION && asset.type !== GoldAssetType.BULLION) return false;
    if (typeFilter === GoldAssetType.JEWELRY && asset.type !== GoldAssetType.JEWELRY) return false;
    if (
      Object.values(JewelryType).includes(typeFilter as JewelryType) &&
      (asset.type !== GoldAssetType.JEWELRY || asset.jewelryType !== typeFilter)
    ) {
      return false;
    }
    if (!normalizedQuery) return true;
    return [
      asset.name,
      getGoldBrandLabel(asset),
      getJewelryTypeLabel(asset.jewelryType),
      asset.type === "BULLION" ? "batangan logam mulia" : "perhiasan",
      asset.purityLabel,
    ]
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery);
  });

  return (
    <div className="space-y-6">
      {/* Page Header */}
      {!embedded ? (
        <PageHeader
          title="Tabungan Emas"
          description="Logam mulia batangan dan emas perhiasan keluarga"
          leading={
            <Link
              href="/home"
              aria-label="Kembali ke Beranda"
              className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-card-border bg-card text-green shadow-xs hover:bg-mint md:flex"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          }
          beforeTitle={
            <Link
              href="/home"
              className="mb-2 inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-green hover:bg-mint md:hidden"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Kembali ke Beranda
            </Link>
          }
          actions={
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-green px-4 text-sm font-semibold text-white shadow-xs hover:bg-brand-green-hover sm:w-auto"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Emas
            </button>
          }
        />
      ) : null}

      {/* Undo Toast */}
      {undoItem ? (
        <UndoToast
          message={`“${undoItem.name}” telah dihapus.`}
          onUndo={() => void handleRestore(undoItem.id)}
          onExpire={() => setUndoItem(null)}
          onDismiss={() => setUndoItem(null)}
        />
      ) : null}

      {/* Loading State */}
      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-green border-t-transparent" />
          <span className="sr-only" role="status">Memuat aset emas...</span>
        </div>
      ) : error ? (
        /* Error State */
        <div className="rounded-3xl border border-card-border bg-card p-8 text-center shadow-bento">
          <p className="text-sm font-semibold text-danger">{error}</p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={loadData}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-brand-green px-4 text-sm font-semibold text-white hover:bg-brand-green-hover"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Coba lagi
            </button>
          </div>
        </div>
      ) : data ? (
        <div className="space-y-5">
          {/* Portfolio Summary Card */}
          <div className="relative overflow-hidden rounded-feature surface-hero p-5 text-white shadow-bento sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/85">
                Total portofolio emas
              </p>
              <button
                type="button"
                onClick={() => setAmountsVisible((visible) => !visible)}
                aria-label={amountsVisible ? "Sembunyikan nominal" : "Tampilkan nominal"}
                aria-pressed={amountsVisible}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                {amountsVisible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>

            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="text-[clamp(1.6rem,7vw,2.5rem)] font-bold leading-none tracking-tight tabular-nums">
                  <AnimatedAmount amountMinor={data.totalEstimatedValueMinor} visible={amountsVisible} />
                </p>
                <p className="mt-2 text-xs text-white/85">
                  Taksiran nilai pasar · Modal beli:{" "}
                  <span className="font-semibold tabular-nums text-white">
                    <AnimatedAmount amountMinor={data.totalCostBasisMinor} visible={amountsVisible} maskedText="••••" />
                  </span>
                </p>
              </div>

              {data.totalCostBasisMinor > 0 ? (
                <div className="flex items-center gap-1.5 self-start rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold sm:self-auto">
                  {data.totalUnrealizedPnLMinor >= 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" />
                  )}
                  <span className="tabular-nums">
                    {amountsVisible ? (
                      <>
                        <AnimatedAmount amountMinor={data.totalUnrealizedPnLMinor} signed maskedText="••••" />
                        {` (${data.totalUnrealizedPnLMinor >= 0 ? "+" : ""}${data.totalUnrealizedPnLPercent}%)`}
                      </>
                    ) : (
                      "••••"
                    )}
                  </span>
                </div>
              ) : null}
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-xl bg-white/15 px-3 py-1 font-semibold text-white">
                Total: {formatGrams(data.totalWeightGrams)}
              </span>
              <span className="rounded-xl bg-white/10 px-3 py-1 text-white/85">
                Batangan: {formatGrams(data.bullionWeightGrams)}
              </span>
              <span className="rounded-xl bg-white/10 px-3 py-1 text-white/85">
                Perhiasan: {formatGrams(data.jewelryWeightGrams)}
              </span>
              <span className="rounded-xl bg-white/10 px-3 py-1 text-white/85">
                {data.itemCount} item
              </span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/15 pt-3 text-[11px] text-white/85">
              <span>
                Antam buyback{" "}
                <strong className="font-semibold tabular-nums text-white">
                  {antamPrice ? (
                    <AnimatedAmount amountMinor={antamPrice.buybackPriceMinor} visible={amountsVisible} maskedText="••••" />
                  ) : (
                    "belum tersedia"
                  )}
                </strong>
                {antamPrice ? "/gr" : ""}
              </span>
              <span>
                UBS buyback{" "}
                <strong className="font-semibold tabular-nums text-white">
                  {ubsPrice ? (
                    <AnimatedAmount amountMinor={ubsPrice.buybackPriceMinor} visible={amountsVisible} maskedText="••••" />
                  ) : (
                    "belum tersedia"
                  )}
                </strong>
                {ubsPrice ? "/gr" : ""}
              </span>
              {data.priceInfo.isStale ? (
                <span className="inline-flex items-center rounded-full bg-warning-bg px-2 py-0.5 text-[10px] font-semibold text-warning">
                  Data {priceDateLabel ?? "lama"}
                </span>
              ) : priceDateLabel ? (
                <span className="text-white/60">Diperbarui {priceDateLabel}</span>
              ) : null}
            </div>
            <p className="mt-1 text-[10px] text-white/60">
              Estimasi harga buyback, bukan harga jual final.
            </p>

            <button
              type="button"
              onClick={() => void handleDownloadReport()}
              disabled={exporting || data.assets.length === 0}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <FileDown className="h-4 w-4" aria-hidden="true" />
              {exporting ? "Menyiapkan laporan..." : "Unduh laporan"}
            </button>
          </div>
          {exportError ? (
            <p role="status" className="text-xs text-danger">{exportError}</p>
          ) : null}

          {/* Search and Filter Row (GLD-01, GLD-16) */}
          {data.assets.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-input-border bg-card px-3 focus-within:border-green focus-within:ring-4 focus-within:ring-green/15">
                  <Search className="h-4 w-4 shrink-0 text-ink-3" aria-hidden="true" />
                  <span className="sr-only">Cari aset emas</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Cari nama atau jenis perhiasan..."
                    className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-placeholder"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Hapus pencarian"
                      className="flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-ink-3 hover:bg-surface-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </label>

                <Button
                  variant="secondary"
                  onClick={() => setFilterOpen(true)}
                  aria-label={typeFilter !== "ALL" ? "Filter, 1 filter aktif" : "Filter"}
                  aria-expanded={filterOpen}
                  aria-controls="gold-filter-sheet"
                  className="shrink-0 rounded-xl min-h-11 px-4"
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0 text-green" aria-hidden="true" />
                  <span>Filter</span>
                  {typeFilter !== "ALL" ? (
                    <span className="h-2 w-2 rounded-full bg-green" aria-hidden="true" />
                  ) : null}
                </Button>
              </div>

              {/* Summary line with live announcement (GLD-06) */}
              <p
                role="status"
                aria-live="polite"
                className="text-xs text-ink-3"
              >
                Menampilkan {visibleAssets.length} dari {data.assets.length} aset
              </p>
            </div>
          ) : null}

          {/* Asset List */}
          {data.assets.length === 0 ? (
            <EmptyState
              illustration="finny"
              title="Belum ada catatan emas"
              description="Catat emas batangan Antam/UBS atau perhiasan keluargamu agar tercatat rapi."
              action={
                <button
                  type="button"
                  onClick={() => setModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-green px-5 py-2.5 text-sm font-semibold text-white shadow-xs hover:bg-brand-green-hover"
                >
                  <Plus className="h-4 w-4" />
                  Catat Emas Pertama
                </button>
              }
            />
          ) : visibleAssets.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-card-border bg-surface-subtle p-10 text-center">
              <p className="font-semibold text-ink">Tidak ada aset yang cocok</p>
              <p className="mt-1 text-xs text-ink-3">
                Coba kata kunci lain atau reset filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setTypeFilter("ALL");
                }}
                className="mt-4 inline-flex min-h-11 items-center rounded-xl bg-brand-green px-4 text-sm font-semibold text-white hover:bg-brand-green-hover"
              >
                Reset filter
              </button>
            </div>
          ) : (
            <section aria-labelledby="gold-asset-list-title">
              <h2
                id="gold-asset-list-title"
                className="mb-3 text-xs font-semibold uppercase tracking-wider text-ink-2"
              >
                Daftar Aset ({visibleAssets.length})
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <AnimatePresence initial={false}>
                {visibleAssets.map((item) => (
                  <m.button
                    type="button"
                    key={item.id}
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    onClick={() => setSelectedAsset(item)}
                    aria-label={`Lihat detail ${item.name}`}
                    className="group min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-card-border bg-card text-left text-sm shadow-xs transition-[translate,border-color,box-shadow] hover:-translate-y-0.5 hover:border-green hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
                  >
                    <GoldAssetArtwork asset={item} />
                    <div className="p-3 sm:p-4">
                      <p className="line-clamp-2 min-h-10 text-base font-bold leading-5 text-ink sm:text-lg">
                        {item.name}
                      </p>
                      <p className="mt-1 truncate text-xs font-medium text-ink-3 sm:text-sm">
                        {formatGrams(item.weightGrams)} · {item.purityLabel}
                      </p>
                      <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[11px] font-semibold sm:text-xs ${item.scope === "PERSONAL" ? "bg-surface-subtle text-ink-2" : "bg-mint text-green"}`}>
                        {item.scope === "PERSONAL" ? "Pribadi" : "Bersama"}
                      </span>
                      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-3 sm:text-xs">
                        Taksiran nilai
                      </p>
                      <p className="mt-0.5 break-words text-base font-extrabold leading-tight tabular-nums text-ink sm:text-lg">
                        <AnimatedAmount amountMinor={item.estimatedValuationMinor} visible={amountsVisible} maskedText="••••" />
                      </p>
                    </div>
                  </m.button>
                ))}
                </AnimatePresence>
              </div>

            </section>
          )}
        </div>
      ) : null}

      <GoldAssetModal
        open={modalOpen || editingAsset !== null}
        initialAsset={editingAsset}
        onClose={() => {
          setModalOpen(false);
          setEditingAsset(null);
        }}
        onSuccess={() => {
          setEditingAsset(null);
          void loadData();
        }}
      />
      <GoldAssetDetailModal
        asset={selectedAsset}
        amountsVisible={amountsVisible}
        deleting={selectedAsset ? deletingId === selectedAsset.id : false}
        onClose={() => setSelectedAsset(null)}
        onEdit={(asset) => {
          setSelectedAsset(null);
          setEditingAsset(asset);
        }}
        onDelete={(asset) => setAssetToDelete({ id: asset.id, name: asset.name })}
      />
      <ConfirmActionDialog
        open={assetToDelete !== null}
        title="Hapus catatan emas?"
        description={assetToDelete ? `Catatan “${assetToDelete.name}” akan dihapus dari daftar. Kamu bisa membatalkannya dalam 5 detik.` : ""}
        confirmLabel="Hapus catatan"
        busy={deletingId !== null}
        onCancel={() => setAssetToDelete(null)}
        onConfirm={() => void handleDelete()}
      />

      {/* Filter Bottom Sheet */}
      {data ? (
        <GoldFilterSheet key={`${filterOpen}-${typeFilter}`}
          open={filterOpen}
          onClose={() => setFilterOpen(false)}
          typeFilter={typeFilter}
          onApply={setTypeFilter}
          assets={data.assets}
        />
      ) : null}
    </div>
  );
}
