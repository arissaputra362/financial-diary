"use client";

import { useState } from "react";
import { Archive, Plus, RotateCcw, X } from "lucide-react";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { formatIDR } from "@/lib/format";
import type { WalletDTO } from "@/types/api";
import { ScopePill, WalletMark } from "./scope";
import { useWallets } from "./useWallets";

export interface WalletManageSheetProps {
  open: boolean;
  /** Land directly on the Arsip tab when opened from the summary helper (C-27). */
  initialTab?: "active" | "archived";
  onClose: () => void;
  onEdit: (wallet: WalletDTO) => void;
  onArchive: (wallet: WalletDTO) => void;
  onRestore: (wallet: WalletDTO) => void;
  onCreate: () => void;
}

/*
  `Kelola dompet` sheet (design 06 §6.3): Aktif / Arsip tabs. Archive/restore
  options render only for wallets the actor may manage (C-4/C-22); the server
  still validates.
*/
export function WalletManageSheet({
  open,
  initialTab = "active",
  onClose,
  onEdit,
  onArchive,
  onRestore,
  onCreate,
}: WalletManageSheetProps) {
  const [tab, setTab] = useState<"active" | "archived">(initialTab);
  const { wallets, loading, error, reload } = useWallets(tab, open);

  return (
    <MotionSheet
      open={open}
      onClose={onClose}
      ariaLabelledBy="wallet-manage-title"
      zIndexClassName="z-[75]"
      panelClassName="max-w-lg p-5 sm:p-6"
    >
      {({ requestClose }) => (
        <>
        <div className="flex items-center justify-between">
          <h2 id="wallet-manage-title" className="text-lg font-semibold tracking-tight text-ink">
            Kelola dompet
          </h2>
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
          label="Daftar dompet"
          value={tab}
          options={[
            { value: "active", label: "Aktif" },
            { value: "archived", label: "Arsip" },
          ]}
          onChange={setTab}
          className="mt-4 w-full"
        />

        <div className="mt-4 space-y-2">
          {loading ? (
            <p className="py-6 text-center text-sm text-ink-3">Memuat dompet...</p>
          ) : error ? (
            <div className="rounded-2xl bg-danger-bg px-4 py-3 text-center">
              <p className="text-sm text-danger">{error}</p>
              <button
                type="button"
                onClick={() => void reload()}
                className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-green px-5 text-sm font-semibold text-white"
              >
                Coba lagi
              </button>
            </div>
          ) : wallets.length === 0 ? (
            <p className="py-6 text-center text-sm text-ink-2">
              {tab === "archived" ? "Belum ada dompet di Arsip." : "Belum ada dompet aktif."}
            </p>
          ) : (
            wallets.map((wallet) => (
              <div
                key={wallet.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-card-border px-3 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <WalletMark />
                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-ink">{wallet.name}</span>
                      <ScopePill scope={wallet.scope} className="shrink-0" />
                    </div>
                    <p className="whitespace-nowrap text-xs tabular-nums text-ink-3">{formatIDR(wallet.balanceMinor)}</p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  {wallet.canEdit ? (
                    <button
                      type="button"
                      onClick={() => onEdit(wallet)}
                      className="inline-flex min-h-11 items-center rounded-full px-3 text-xs font-semibold text-ink-2 hover:bg-surface-subtle"
                    >
                      Ubah
                    </button>
                  ) : null}
                  {tab === "active" && wallet.canArchive ? (
                    <button
                      type="button"
                      onClick={() => onArchive(wallet)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold text-danger hover:bg-danger-bg"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      Arsipkan
                    </button>
                  ) : null}
                  {tab === "archived" && wallet.canRestore ? (
                    <button
                      type="button"
                      onClick={() => onRestore(wallet)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-xs font-semibold text-green hover:bg-mint"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Pulihkan
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        <button
          type="button"
          onClick={onCreate}
          className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-success-border bg-card px-5 text-sm font-semibold text-green hover:bg-surface-subtle"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Buat dompet baru
        </button>
        </>
      )}
    </MotionSheet>
  );
}
