"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { WalletDTO, WalletScope } from "@/types/api";
import { scopeLabel, WalletMark } from "./scope";
import { useWallets } from "./useWallets";
import {
  filterWalletPickerWallets,
  readRecentWalletIdsFromStorage,
  type WalletScopeFilter,
} from "./wallet-picker-filter";

export interface WalletPickerSheetProps {
  open: boolean;
  onClose: () => void;
  onSelect: (wallet: WalletDTO) => void;
  onCreate: () => void;
  selectedWalletId?: string | null;
  title?: string;
  excludeWalletId?: string | null;
  recentWalletIds?: string[];
  /** Restrict the list to one ownership scope (e.g. recurring bill scope). */
  allowedScope?: WalletScope;
  /** Raise above a parent sheet when nested. */
  zIndexClassName?: string;
}

export function WalletPickerSheet({
  open,
  onClose,
  onSelect,
  onCreate,
  selectedWalletId = null,
  title = "Pilih dompet",
  excludeWalletId = null,
  recentWalletIds,
  allowedScope,
  zIndexClassName = "z-[80]",
}: WalletPickerSheetProps) {
  const { wallets, loading, error, reload } = useWallets("active", open);
  const [query, setQuery] = useState("");
  const [scopeFilter, setScopeFilter] = useState<WalletScopeFilter>("ALL");
  const [storedRecentIds, setStoredRecentIds] = useState<string[]>([]);
  const [session, setSession] = useState<{
    open: boolean;
    selection: string | null;
    focusedId: string | null;
  } | null>(null);

  const handleClose = () => {
    setQuery("");
    setScopeFilter("ALL");
    setSession(null);
    onClose();
  };

  // Hydrate recent ids on mount/open only when the caller did not supply them.
  useEffect(() => {
    if (!open || recentWalletIds !== undefined) return;
    const frame = window.requestAnimationFrame(() => {
      setStoredRecentIds(readRecentWalletIdsFromStorage());
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, recentWalletIds]);

  const effectiveRecentIds = recentWalletIds ?? storedRecentIds;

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
        wallets: allowedScope ? wallets.filter((wallet) => wallet.scope === allowedScope) : wallets,
        query,
        scopeFilter,
        excludeWalletId,
        recentWalletIds: effectiveRecentIds,
      }),
    [wallets, query, scopeFilter, excludeWalletId, effectiveRecentIds, allowedScope],
  );

  const visibleOrder = [
    ...(showRecentSection ? recentWallets : []),
    ...sharedWallets,
    ...personalWallets,
  ];
  const selectedVisible =
    selectedWalletId !== null && visibleOrder.some((wallet) => wallet.id === selectedWalletId);
  const entryId = (selectedVisible ? selectedWalletId : null) ?? visibleOrder[0]?.id ?? null;
  const focusedId =
    session && session.open === open && session.selection === selectedWalletId ? session.focusedId : null;
  const tabbableId =
    focusedId && visibleOrder.some((wallet) => wallet.id === focusedId) ? focusedId : entryId;

  const handleSelectWallet = (wallet: WalletDTO) => {
    onSelect(wallet);
    handleClose();
  };

  const handleCreateWallet = () => {
    setQuery("");
    setScopeFilter("ALL");
    onCreate();
  };

  return (
    <MotionSheet
      open={open}
      onClose={handleClose}
      ariaLabelledBy="wallet-picker-title"
      zIndexClassName={zIndexClassName}
      panelClassName="flex max-h-[88dvh] max-w-lg flex-col overflow-hidden p-0 sm:max-h-[82dvh]"
      dragHandleClassName="mt-0 mb-0 pt-3 pb-1"
    >
      {({ requestClose }) => {
        const closeFromButton = () => {
          setQuery("");
          setScopeFilter("ALL");
          setSession(null);
          requestClose();
        };
        return (
        <>
        <div className="shrink-0 border-b border-card-border px-5 pt-3 pb-3.5 sm:px-6 sm:pt-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h2 id="wallet-picker-title" className="truncate text-lg font-semibold tracking-tight text-ink">
                {title}
              </h2>
              {!loading && !error ? (
                <span className="shrink-0 rounded-full bg-surface-subtle px-2.5 py-0.5 text-xs font-semibold text-ink-2">
                  {eligibleWallets.length} dompet
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={closeFromButton}
              aria-label="Tutup"
              className="-mr-2 flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {!loading && !error && eligibleWallets.length > 0 ? (
            <div className="mt-3 space-y-2.5">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  aria-label="Cari dompet"
                  placeholder="Cari nama dompet, bank, atau tujuan..."
                  className="min-h-11 w-full rounded-xl border border-input-border bg-surface-subtle pr-12 pl-9 text-sm text-ink placeholder:text-placeholder"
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

              {!allowedScope ? (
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
              ) : null}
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
              <button
                type="button"
                onClick={() => void reload()}
                className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-green px-5 text-sm font-semibold text-white"
              >
                Coba lagi
              </button>
            </div>
          ) : eligibleWallets.length === 0 ? (
            <div className="rounded-2xl bg-surface-subtle px-4 py-5 text-center">
              <p className="text-sm text-ink-2">
                {excludeWalletId
                  ? "Belum ada dompet lain yang bisa dipilih sebagai pasangan."
                  : "Kamu belum punya dompet. Buat dompet agar uang tersimpan ke tempat yang tepat."}
              </p>
              <button
                type="button"
                onClick={handleCreateWallet}
                className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-brand-green px-5 text-sm font-semibold text-white"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Buat dompet baru
              </button>
            </div>
          ) : totalFilteredCount === 0 ? (
            <div className="space-y-3 rounded-2xl border border-card-border bg-surface-subtle px-4 py-6 text-center">
              <p className="text-sm font-semibold text-ink">
                {query.trim()
                  ? `Tidak ada dompet cocok untuk "${query.trim()}"`
                  : "Tidak ada dompet di kategori ini."}
              </p>
              <div className="flex flex-col gap-2">
                {query.trim() ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-card-border bg-card px-5 text-sm font-semibold text-ink hover:bg-surface-subtle"
                  >
                    Hapus pencarian
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setScopeFilter("ALL")}
                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-card-border bg-card px-5 text-sm font-semibold text-ink hover:bg-surface-subtle"
                  >
                    Tampilkan semua dompet
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCreateWallet}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-brand-green px-5 text-sm font-semibold text-white"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Buat dompet baru
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {showRecentSection && recentWallets.length > 0 ? (
                <WalletGroup
                  title="Terakhir dipakai"
                  wallets={recentWallets}
                  selectedWalletId={selectedWalletId}
                  tabbableId={tabbableId}
                  showScopeLabel
                  onFocusOption={(walletId) =>
                    setSession({ open, selection: selectedWalletId, focusedId: walletId })
                  }
                  onSelect={handleSelectWallet}
                />
              ) : null}
              <WalletGroup
                title={`Bersama (${sharedWallets.length})`}
                wallets={sharedWallets}
                selectedWalletId={selectedWalletId}
                tabbableId={tabbableId}
                onFocusOption={(walletId) =>
                  setSession({ open, selection: selectedWalletId, focusedId: walletId })
                }
                onSelect={handleSelectWallet}
              />
              <WalletGroup
                title={`Pribadi (${personalWallets.length})`}
                wallets={personalWallets}
                selectedWalletId={selectedWalletId}
                tabbableId={tabbableId}
                onFocusOption={(walletId) =>
                  setSession({ open, selection: selectedWalletId, focusedId: walletId })
                }
                onSelect={handleSelectWallet}
              />
            </div>
          )}
        </div>

        {!loading && !error && eligibleWallets.length > 0 ? (
          <div className="shrink-0 border-t border-card-border bg-card px-5 py-3.5 sm:px-6">
            <button
              type="button"
              onClick={handleCreateWallet}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full border border-success-border bg-card px-5 text-sm font-semibold text-green hover:bg-surface-subtle"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Buat dompet baru
            </button>
          </div>
        ) : null}
        </>
        );
      }}
    </MotionSheet>
  );
}

function formatWalletSubtitle(wallet: WalletDTO): string | null {
  const institution = wallet.institution?.name?.trim() || "";
  const purpose = wallet.purpose?.trim() || "";
  if (institution && purpose) return `${institution} · ${purpose}`;
  return purpose || institution || null;
}

function WalletGroup({
  title,
  wallets,
  selectedWalletId,
  tabbableId,
  showScopeLabel = false,
  onFocusOption,
  onSelect,
}: {
  title: string;
  wallets: WalletDTO[];
  selectedWalletId: string | null;
  tabbableId: string | null;
  showScopeLabel?: boolean;
  onFocusOption: (walletId: string) => void;
  onSelect: (wallet: WalletDTO) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);

  if (wallets.length === 0) return null;

  const moveFocus = (walletId: string) => {
    onFocusOption(walletId);
    const node = listRef.current?.querySelector<HTMLElement>(`[data-wallet-option="${walletId}"]`);
    node?.focus();
  };

  return (
    <div>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-3">{title}</h3>
      <ul
        ref={listRef}
        role="listbox"
        aria-label={title}
        className="mt-2 space-y-1"
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const index = wallets.findIndex((wallet) => wallet.id === tabbableId);
          const next =
            event.key === "ArrowDown"
              ? (index + 1 + wallets.length) % wallets.length
              : (index - 1 + wallets.length) % wallets.length;
          const target = wallets[index < 0 ? 0 : next];
          if (target) moveFocus(target.id);
        }}
      >
        {wallets.map((wallet) => {
          const selected = wallet.id === selectedWalletId;
          const focusable = wallet.id === tabbableId;
          const subtitle = formatWalletSubtitle(wallet);
          return (
            /* `role="none"` keeps the option a direct child of the listbox. */
            <li key={wallet.id} role="none">
              <button
                type="button"
                role="option"
                data-wallet-option={wallet.id}
                aria-selected={selected}
                tabIndex={focusable ? 0 : -1}
                onFocus={() => onFocusOption(wallet.id)}
                onClick={() => onSelect(wallet)}
                className={cn(
                  "flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border px-3 py-2 text-left hover:bg-surface-subtle",
                  selected ? "border-green bg-mint ring-1 ring-green" : "border-card-border",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <WalletMark />
                  <span className="min-w-0">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-ink">
                        {wallet.name}
                        {selected ? <span className="sr-only"> (dompet terpilih)</span> : null}
                      </span>
                      {showScopeLabel ? (
                        <span className="shrink-0 text-[11px] font-medium text-ink-3">
                          · {scopeLabel(wallet.scope)}
                        </span>
                      ) : null}
                    </span>
                    {subtitle ? (
                      <span className="block truncate text-xs text-ink-3">{subtitle}</span>
                    ) : null}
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
