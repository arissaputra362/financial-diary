"use client";

import { useEffect, useState } from "react";
import { ImageIcon, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { formatGrams } from "@/lib/gold";
import { formatIDR } from "@/lib/format";
import { getGoldBrandLabel, getJewelryTypeLabel, GoldAssetArtwork } from "@/components/gold/GoldAssetArtwork";
import type { GoldAssetDTO } from "@/types/gold";

interface GoldAssetDetailModalProps {
  asset: GoldAssetDTO | null;
  amountsVisible: boolean;
  deleting: boolean;
  onClose: () => void;
  onEdit: (asset: GoldAssetDTO) => void;
  onDelete: (asset: GoldAssetDTO) => void;
}

export function GoldAssetDetailModal({ asset, amountsVisible, deleting, onClose, onEdit, onDelete }: GoldAssetDetailModalProps) {
  const [scanOpen, setScanOpen] = useState(false);

  useEffect(() => {
    if (!scanOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setScanOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [scanOpen]);

  return (
    <MotionSheet
      open={asset !== null}
      onClose={() => {
        setScanOpen(false);
        onClose();
      }}
      busy={scanOpen}
      ariaLabelledBy="gold-detail-title"
      zIndexClassName="z-[80]"
      panelClassName="max-w-lg overflow-hidden p-0 pt-2"
    >
      {({ requestClose }) => {
        if (!asset) return null;
        const rows: Array<[string, string]> = [
          ["Jenis", asset.type === "BULLION" ? "Logam mulia batangan" : "Perhiasan"],
          ...(asset.type === "JEWELRY"
            ? ([["Tipe perhiasan", getJewelryTypeLabel(asset.jewelryType)]] as Array<[string, string]>)
            : []),
          ["Berat", formatGrams(asset.weightGrams)],
          ["Kadar", asset.purityLabel],
          ["Kepemilikan", asset.scope === "PERSONAL" ? "Pribadi" : "Bersama"],
          ["Tanggal beli", asset.purchaseDate],
          ...(asset.serialNumber ? ([["Nomor seri", asset.serialNumber]] as Array<[string, string]>) : []),
        ];

        return (
          <>
            <div className="relative">
              <GoldAssetArtwork asset={asset} size="detail" />
              <button type="button" onClick={requestClose} aria-label="Tutup detail" className="absolute right-4 top-4 flex h-10 w-10 items-center justify-center rounded-full bg-card/90 text-ink-2 shadow-sm hover:bg-card">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 id="gold-detail-title" className="text-xl font-extrabold text-ink">{asset.name}</h2>
                  <p className="mt-1 text-sm text-ink-3">{getGoldBrandLabel(asset)}</p>
                </div>
                <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${asset.scope === "PERSONAL" ? "bg-surface-subtle text-ink-2" : "bg-mint text-green"}`}>
                  {asset.scope === "PERSONAL" ? "Pribadi" : "Bersama"}
                </span>
              </div>

              <div className="mt-5 rounded-2xl bg-surface-subtle p-4">
                <p className="text-xs font-medium text-ink-3">Taksiran nilai saat ini</p>
                <p className="mt-1 text-2xl font-extrabold tabular-nums text-ink">{amountsVisible ? formatIDR(asset.estimatedValuationMinor) : "••••"}</p>
                <p className={`mt-1 text-sm font-semibold tabular-nums ${asset.unrealizedPnLMinor >= 0 ? "text-green" : "text-danger"}`}>
                  {amountsVisible
                    ? <>{asset.unrealizedPnLMinor >= 0 ? "+" : ""}{formatIDR(asset.unrealizedPnLMinor)} ({asset.unrealizedPnLPercent}%) dari modal beli</>
                    : "•••• dari modal beli"}
                </p>
              </div>
              {asset.type === "JEWELRY" ? (
                <p className="mt-2 px-1 text-xs leading-relaxed text-ink-3">
                  Estimasi berdasarkan kadar emas dan harga buyback acuan. Harga aktual dapat berbeda di setiap toko.
                </p>
              ) : null}

              <dl className="mt-4 divide-y divide-row-divider rounded-2xl border border-row-divider px-4">
                {rows.map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-3 text-sm">
                    <dt className="text-ink-3">{label}</dt>
                    <dd className="text-right font-semibold text-ink">{value}</dd>
                  </div>
                ))}
                <div className="flex justify-between gap-4 py-3 text-sm">
                  <dt className="text-ink-3">Modal beli</dt>
                  <dd className="text-right font-semibold tabular-nums text-ink">{amountsVisible ? formatIDR(asset.buyPriceMinor) : "••••"}</dd>
                </div>
              </dl>

              {asset.receiptId ? (
                <div className="mt-4">
                  <button
                    type="button"
                    aria-expanded={scanOpen}
                    onClick={() => setScanOpen((open) => !open)}
                    className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-success-border text-sm font-semibold text-green hover:bg-mint"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    {scanOpen ? "Tutup hasil scan" : "Lihat hasil scan"}
                  </button>
                  {scanOpen ? (
                    <div className="mt-3 overflow-hidden rounded-2xl border border-card-border bg-surface-subtle p-2">
                      {/* Authenticated receipt image; next/image cannot optimize this route. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={`/api/gold/assets/${asset.id}/image`}
                        alt={`Foto hasil pindai untuk ${asset.name}`}
                        className="mx-auto max-h-[55dvh] w-full rounded-xl object-contain"
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {asset.notes ? <p className="mt-4 whitespace-pre-wrap text-sm leading-relaxed text-ink-3">{asset.notes}</p> : null}

              <div className="mt-5 grid grid-cols-2 gap-2">
                <Button
                  variant="secondary"
                  className="w-full"
                  disabled={deleting}
                  onClick={() => onEdit(asset)}
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  Edit
                </Button>
                <Button
                  variant="danger"
                  className="w-full"
                  disabled={deleting}
                  isLoading={deleting}
                  loadingLabel="Menghapus"
                  onClick={() => onDelete(asset)}
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Hapus
                </Button>
              </div>
            </div>
          </>
        );
      }}
    </MotionSheet>
  );
}
