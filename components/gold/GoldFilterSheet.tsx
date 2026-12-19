"use client";

import { useId, useState } from "react";
import { Check, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { GoldAssetIcon } from "@/components/gold/GoldAssetIcon";
import { JEWELRY_TYPE_OPTIONS } from "@/components/gold/goldAssetIcons";
import { GoldAssetType, JewelryType } from "@/lib/generated/prisma/enums";
import { cn } from "@/lib/utils";
import type { GoldPortfolioSummaryDTO } from "@/types/gold";

export type GoldFilter = "ALL" | GoldAssetType | JewelryType;

export interface GoldFilterSheetProps {
  open: boolean;
  onClose: () => void;
  typeFilter: GoldFilter;
  onApply: (nextType: GoldFilter) => void;
  assets: GoldPortfolioSummaryDTO["assets"];
}

export function GoldFilterSheet({
  open,
  onClose,
  typeFilter,
  onApply,
  assets,
}: GoldFilterSheetProps) {
  const titleId = useId();
  const descriptionId = useId();

  // Draft state: only changes actual filter when Terapkan is pressed
  const [draftType, setDraftType] = useState<GoldFilter>(typeFilter);

  // Asset counts calculated from all assets (GLD-07)
  const totalCount = assets.length;
  const bullionCount = assets.filter((a) => a.type === GoldAssetType.BULLION).length;
  const jewelryCount = assets.filter((a) => a.type === GoldAssetType.JEWELRY).length;

  const jewelrySubCounts: Record<JewelryType, number> = {
    [JewelryType.RING]: assets.filter((a) => a.type === GoldAssetType.JEWELRY && a.jewelryType === JewelryType.RING).length,
    [JewelryType.NECKLACE]: assets.filter((a) => a.type === GoldAssetType.JEWELRY && a.jewelryType === JewelryType.NECKLACE).length,
    [JewelryType.BRACELET]: assets.filter((a) => a.type === GoldAssetType.JEWELRY && a.jewelryType === JewelryType.BRACELET).length,
    [JewelryType.EARRINGS]: assets.filter((a) => a.type === GoldAssetType.JEWELRY && a.jewelryType === JewelryType.EARRINGS).length,
    [JewelryType.OTHER]: assets.filter((a) => a.type === GoldAssetType.JEWELRY && a.jewelryType === JewelryType.OTHER).length,
  };

  const handleReset = () => {
    setDraftType("ALL");
  };

  const handleApply = () => {
    onApply(draftType);
    onClose();
  };

  return (
    <MotionSheet
      open={open}
      onClose={onClose}
      dirty={draftType !== typeFilter}
      ariaLabelledBy={titleId}
      ariaDescribedBy={descriptionId}
      zIndexClassName="z-[90]"
      panelId="gold-filter-sheet"
      panelClassName="max-h-[90vh] max-w-lg p-5 sm:p-6"
    >
      {({ requestClose }) => (
        <>
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id={titleId} className="flex items-center gap-2 text-lg font-bold text-ink">
              <SlidersHorizontal className="h-5 w-5 text-green" aria-hidden="true" />
              Filter emas
            </h2>
            <p id={descriptionId} className="mt-1 text-sm text-ink-3">
              Pilih kategori aset emas yang ingin ditampilkan.
            </p>
          </div>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Tutup filter emas"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="mt-6 space-y-6">
          {/* Group 1: Jenis */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold uppercase tracking-wider text-ink-2">
              Jenis
            </legend>
            <div role="group" aria-label="Jenis" className="space-y-1.5">
              {/* Semua aset */}
              <button
                type="button"
                aria-pressed={draftType === "ALL"}
                onClick={() => setDraftType("ALL")}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  draftType === "ALL"
                    ? "border-green bg-mint text-green"
                    : "border-card-border bg-card text-ink hover:bg-surface-subtle",
                )}
              >
                <div className="flex items-center gap-2.5">
                  <span>Semua aset</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("text-xs tabular-nums font-normal", draftType === "ALL" ? "text-green font-semibold" : "text-ink-3")}>
                    {totalCount}
                  </span>
                  {draftType === "ALL" ? <Check className="h-4 w-4 text-green shrink-0" aria-hidden="true" /> : null}
                </div>
              </button>

              {/* Batangan */}
              <button
                type="button"
                aria-pressed={draftType === GoldAssetType.BULLION}
                onClick={() => setDraftType(GoldAssetType.BULLION)}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  draftType === GoldAssetType.BULLION
                    ? "border-green bg-mint text-green"
                    : "border-card-border bg-card text-ink hover:bg-surface-subtle",
                )}
              >
                <div className="flex items-center gap-2.5">
                  <GoldAssetIcon type={GoldAssetType.BULLION} size="sm" className="h-6 w-6 rounded-md bg-transparent shadow-none" />
                  <span>Batangan</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("text-xs tabular-nums font-normal", draftType === GoldAssetType.BULLION ? "text-green font-semibold" : "text-ink-3")}>
                    {bullionCount}
                  </span>
                  {draftType === GoldAssetType.BULLION ? <Check className="h-4 w-4 text-green shrink-0" aria-hidden="true" /> : null}
                </div>
              </button>

              {/* Perhiasan */}
              <button
                type="button"
                aria-pressed={draftType === GoldAssetType.JEWELRY}
                onClick={() => setDraftType(GoldAssetType.JEWELRY)}
                className={cn(
                  "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                  draftType === GoldAssetType.JEWELRY
                    ? "border-green bg-mint text-green"
                    : "border-card-border bg-card text-ink hover:bg-surface-subtle",
                )}
              >
                <div className="flex items-center gap-2.5">
                  <GoldAssetIcon type={GoldAssetType.JEWELRY} size="sm" className="h-6 w-6 rounded-md bg-transparent shadow-none" />
                  <span>Perhiasan</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn("text-xs tabular-nums font-normal", draftType === GoldAssetType.JEWELRY ? "text-green font-semibold" : "text-ink-3")}>
                    {jewelryCount}
                  </span>
                  {draftType === GoldAssetType.JEWELRY ? <Check className="h-4 w-4 text-green shrink-0" aria-hidden="true" /> : null}
                </div>
              </button>
            </div>
          </fieldset>

          {/* Group 2: Jenis perhiasan */}
          <fieldset className="space-y-2">
            <legend className="text-xs font-bold uppercase tracking-wider text-ink-2">
              Jenis perhiasan
            </legend>
            <div role="group" aria-label="Jenis perhiasan" className="space-y-1.5">
              {JEWELRY_TYPE_OPTIONS.map((option) => {
                const isSelected = draftType === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setDraftType(option.value)}
                    className={cn(
                      "flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring",
                      isSelected
                        ? "border-green bg-mint text-green"
                        : "border-card-border bg-card text-ink hover:bg-surface-subtle",
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <GoldAssetIcon
                        type={GoldAssetType.JEWELRY}
                        jewelryType={option.value}
                        size="sm"
                        className="h-6 w-6 rounded-md bg-transparent shadow-none"
                      />
                      <span>{option.label}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={cn("text-xs tabular-nums font-normal", isSelected ? "text-green font-semibold" : "text-ink-3")}>
                        {jewelrySubCounts[option.value] ?? 0}
                      </span>
                      {isSelected ? <Check className="h-4 w-4 text-green shrink-0" aria-hidden="true" /> : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        {/* Footer */}
        <div className="mt-8 flex items-center justify-end gap-3 border-t border-card-border pt-4">
          <Button
            type="button"
            variant="secondary"
            onClick={handleReset}
            className="min-h-11 flex-1 rounded-xl sm:flex-none"
          >
            Reset
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleApply}
            className="min-h-11 flex-1 rounded-xl sm:flex-none"
          >
            Terapkan
          </Button>
        </div>
        </>
      )}
    </MotionSheet>
  );
}
