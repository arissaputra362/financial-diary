"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WalletDTO } from "@/types/api";
import { WalletMark } from "./scope";
import {
  filterWalletPickerWallets,
  readRecentWalletIdsFromStorage,
  type WalletScopeFilter,
} from "./wallet-picker-filter";

export interface MultiWalletPickerSheetProps {
  open: boolean;
  onClose: () => void;
  wallets: WalletDTO[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  selectedIds: string[];
  onApply: (ids: string[]) => void;
}

export function MultiWalletPickerSheet({
  open,
  onClose,
  wallets,
  loading,
  error,
  onReload,
  selectedIds,
  onApply,
}: MultiWalletPickerSheetProps) {
  const [draftIds, setDraftIds] = useState<Set<string>>(() => new Set(selectedIds));
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<WalletScopeFilter>("ALL");
  const [recentIds, setRecentIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      setRecentIds(readRecentWalletIdsFromStorage());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const {
    eligibleWallets,
    scopeCounts,
    showRecentSection,
    recentWallets,
    sharedWallets,
    personalWallets,
    totalFilteredCount,
  } = useMemo(
    () =>
      filterWalletPickerWallets({
        wallets,
        query,
        scopeFilter,
        recentWalletIds: recentIds,
      }),
    [wallets, query, scopeFilter, recentIds],
  );

  const recentIdSet = new Set(recentWallets.map((wallet) => wallet.id));
  const sharedList = sharedWallets.filter((wallet) => !recentIdSet.has(wallet.id));
  const personalList = personalWallets.filter((wallet) => !recentIdSet.has(wallet.id));
  const filteredWallets = showRecentSection
    ? [...recentWallets, ...sharedList, ...personalList]
    : [...sharedWallets, ...personalWallets];
  const allFilteredSelected =
    filteredWallets.length > 0 && filteredWallets.every((wallet) => draftIds.has(wallet.id));

  const toggleWallet = (walletId: string) => {
    setDraftIds((current) => {
      const next = new Set(current);
      if (next.has(walletId)) next.delete(walletId);
      else next.add(walletId);
      return next;
    });
  };

  const toggleAll = () => {
    setDraftIds((current) => {
      const next = new Set(current);
      if (allFilteredSelected) {
        filteredWallets.forEach((wallet) => next.delete(wallet.id));
      } else {
        filteredWallets.forEach((wallet) => next.add(wallet.id));
      }
      return next;
    });
  };

  const close = () => {
    setQuery("");
    setScopeFilter("ALL");
    onClose();
  };

  return (
    <MotionSheet
      open={open}
      onClose={close}
      ariaLabelledBy="multi-wallet-picker-title"
      zIndexClassName="z-[80]"
      panelClassName="flex max-h-[88dvh] max-w-lg flex-col overflow-hidden p-0 sm:max-h-[82dvh]"
      dragHandleClassName="mt-0 mb-0 pt-3 pb-1"
    >
      {({ requestClose }) => (
        <>
          <div className="shrink-0 border-b border-card-border px-5 pb-3.5 pt-3 sm:px-6 sm:pt-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h2 id="multi-wallet-picker-title" className="truncate text-lg font-semibold tracking-tight text-ink">
                  Pilih dompet
                </h2>
                {!loading && !error ? (
                  <span className="shrink-0 rounded-full bg-mint px-2.5 py-0.5 text-xs font-semibold text-green">
                    {draftIds.size} dipilih
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setScopeFilter("ALL");
                  requestClose();
                }}
                aria-label="Tutup"
                className="-mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {!loading && !error && eligibleWallets.length > 0 ? (
              <div className="mt-3 space-y-2.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" aria-hidden="true" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    aria-label="Cari dompet"
                    placeholder="Cari nama dompet, bank, atau tujuan..."
                    className="min-h-11 w-full rounded-xl border border-input-border bg-surface-subtle pl-9 pr-12 text-sm text-ink placeholder:text-placeholder"
                  />
                  {query ? (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Hapus pencarian"
                      className="absolute right-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-card hover:text-ink"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter kepemilikan dompet">
                    {(
                      [
                        ["ALL", `Semua (${scopeCounts.ALL})`],
                        ["SHARING", `Bersama (${scopeCounts.SHARING})`],
                        ["PERSONAL", `Pribadi (${scopeCounts.PERSONAL})`],
                      ] as const
                    ).map(([scopeId, label]) => {
                      const active = scopeFilter === scopeId;
                      return (
                        <button
                          key={scopeId}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setScopeFilter(scopeId)}
                          className={cn(
                            "min-h-11 shrink-0 rounded-full border px-3.5 text-xs font-semibold transition-colors",
                            active
                              ? "border-brand-green bg-brand-green text-white"
                              : "border-card-border bg-surface-subtle text-ink-2 hover:bg-card",
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  {filteredWallets.length > 0 ? (
                    <button
                      type="button"
                      onClick={toggleAll}
                      className="min-h-11 shrink-0 rounded-full px-2 text-xs font-semibold text-green hover:bg-mint"
                    >
                      {allFilteredSelected ? "Batal pilih semua" : "Pilih semua"}
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">
            {loading ? (
              <div className="space-y-3" aria-busy="true" aria-label="Memuat dompet">
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
                <Skeleton className="h-14 w-full" />
              </div>
            ) : error ? (
              <div className="rounded-2xl bg-danger-bg px-4 py-3 text-center">
                <p className="text-sm text-danger">{error}</p>
                <Button variant="primary" className="mt-3" onClick={onReload}>
                  Coba lagi
                </Button>
              </div>
            ) : eligibleWallets.length === 0 ? (
              <div className="rounded-2xl bg-surface-subtle px-4 py-5 text-center">
                <p className="text-sm text-ink-2">Belum ada dompet aktif untuk dipilih.</p>
              </div>
            ) : totalFilteredCount === 0 ? (
              <div className="space-y-3 rounded-2xl border border-card-border bg-surface-subtle px-4 py-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  {query.trim() ? `Tidak ada dompet cocok untuk "${query.trim()}"` : "Tidak ada dompet di kategori ini."}
                </p>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => (query.trim() ? setQuery("") : setScopeFilter("ALL"))}
                >
                  {query.trim() ? "Hapus pencarian" : "Tampilkan semua dompet"}
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {showRecentSection && recentWallets.length > 0 ? (
                  <PickerGroup
                    title="Terakhir dipakai"
                    wallets={recentWallets}
                    draftIds={draftIds}
                    showScopeLabel
                    onToggle={toggleWallet}
                  />
                ) : null}
                <PickerGroup
                  title={`Bersama (${sharedList.length})`}
                  wallets={sharedList}
                  draftIds={draftIds}
                  onToggle={toggleWallet}
                />
                <PickerGroup
                  title={`Pribadi (${personalList.length})`}
                  wallets={personalList}
                  draftIds={draftIds}
                  onToggle={toggleWallet}
                />
              </div>
            )}
          </div>

          {!loading && !error && eligibleWallets.length > 0 ? (
            <div className="shrink-0 border-t border-card-border bg-card px-5 py-3.5 sm:px-6">
              <Button
                className="w-full"
                size="lg"
                onClick={() => {
                  onApply([...draftIds]);
                  close();
                }}
              >
                Terapkan ({draftIds.size} dompet)
              </Button>
            </div>
          ) : null}
        </>
      )}
    </MotionSheet>
  );
}

function formatWalletSubtitle(wallet: WalletDTO): string | null {
  const institution = wallet.institution?.name?.trim() || "";
  const purpose = wallet.purpose?.trim() || "";
  if (institution && purpose) return `${institution} · ${purpose}`;
  return purpose || institution || null;
}

function PickerGroup({
  title,
  wallets,
  draftIds,
  showScopeLabel = false,
  onToggle,
}: {
  title: string;
  wallets: WalletDTO[];
  draftIds: Set<string>;
  showScopeLabel?: boolean;
  onToggle: (walletId: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  if (wallets.length === 0) return null;

  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-3">{title}</h3>
      <ul ref={listRef} className="mt-2 space-y-1">
        {wallets.map((wallet) => {
          const selected = draftIds.has(wallet.id);
          const subtitle = formatWalletSubtitle(wallet);
          return (
            <li key={wallet.id}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => onToggle(wallet.id)}
                className={cn(
                  "flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border px-3 py-2 text-left transition-colors hover:bg-surface-subtle",
                  selected ? "border-green bg-mint ring-1 ring-green" : "border-card-border bg-card",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <WalletMark />
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-ink">{wallet.name}</span>
                      {showScopeLabel ? (
                        <span className="shrink-0 text-[11px] font-medium text-ink-3">
                          · {wallet.scope === "SHARING" ? "Bersama" : "Pribadi"}
                        </span>
                      ) : null}
                    </span>
                    {subtitle ? <span className="block truncate text-xs text-ink-3">{subtitle}</span> : null}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {selected ? <Check className="h-4 w-4 text-green" aria-hidden="true" /> : null}
                  <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-ink">
                    {formatIDR(wallet.balanceMinor)}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
