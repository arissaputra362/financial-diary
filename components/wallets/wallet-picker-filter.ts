import type { WalletDTO, WalletScope } from "@/types/api";

export const LAST_USED_WALLET_KEY = "financial-diary:last-used-wallet-id";
export const RECENT_WALLET_IDS_KEY = "financial-diary:recent-wallet-ids";
export const MAX_RECENT_WALLETS = 3;

export type WalletScopeFilter = "ALL" | WalletScope;

export interface WalletPickerFilterInput {
  wallets: readonly WalletDTO[];
  query: string;
  scopeFilter: WalletScopeFilter;
  excludeWalletId?: string | null;
  recentWalletIds?: readonly string[];
}

export interface WalletScopeCounts {
  ALL: number;
  SHARING: number;
  PERSONAL: number;
}

export interface WalletPickerSections {
  eligibleWallets: WalletDTO[];
  scopeCounts: WalletScopeCounts;
  showRecentSection: boolean;
  recentWallets: WalletDTO[];
  sharedWallets: WalletDTO[];
  personalWallets: WalletDTO[];
  totalFilteredCount: number;
}

function matchesWalletQuery(wallet: WalletDTO, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (wallet.name.toLowerCase().includes(normalizedQuery)) return true;
  if (wallet.purpose?.toLowerCase().includes(normalizedQuery)) return true;
  if (wallet.institution?.name.toLowerCase().includes(normalizedQuery)) return true;
  return false;
}

export function filterWalletPickerWallets({
  wallets,
  query,
  scopeFilter,
  excludeWalletId = null,
  recentWalletIds = [],
}: WalletPickerFilterInput): WalletPickerSections {
  const eligibleWallets = wallets.filter(
    (wallet) => wallet.archivedAt === null && wallet.id !== excludeWalletId,
  );

  const scopeCounts: WalletScopeCounts = {
    ALL: eligibleWallets.length,
    SHARING: eligibleWallets.filter((wallet) => wallet.scope === "SHARING").length,
    PERSONAL: eligibleWallets.filter((wallet) => wallet.scope === "PERSONAL").length,
  };

  const normalizedQuery = query.trim().toLowerCase();
  const showRecentSection = normalizedQuery === "" && scopeFilter === "ALL";

  const filtered = eligibleWallets.filter((wallet) => {
    if (scopeFilter !== "ALL" && wallet.scope !== scopeFilter) return false;
    return matchesWalletQuery(wallet, normalizedQuery);
  });

  const byId = new Map(eligibleWallets.map((wallet) => [wallet.id, wallet]));
  const recentWallets: WalletDTO[] = [];
  if (showRecentSection && recentWalletIds.length > 0) {
    const seen = new Set<string>();
    for (const id of recentWalletIds) {
      if (seen.has(id)) continue;
      const match = byId.get(id);
      if (!match) continue;
      seen.add(id);
      recentWallets.push(match);
      if (recentWallets.length >= MAX_RECENT_WALLETS) break;
    }
  }

  const sharedWallets = filtered.filter((wallet) => wallet.scope === "SHARING");
  const personalWallets = filtered.filter((wallet) => wallet.scope === "PERSONAL");

  return {
    eligibleWallets,
    scopeCounts,
    showRecentSection,
    recentWallets,
    sharedWallets,
    personalWallets,
    totalFilteredCount: filtered.length,
  };
}

/** Reads recent wallet ids safely after mount to avoid hydration mismatches. */
export function readRecentWalletIdsFromStorage(storage?: Pick<Storage, "getItem"> | null): string[] {
  try {
    const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    if (!store) return [];

    const ids: string[] = [];
    const lastUsed = store.getItem(LAST_USED_WALLET_KEY);
    if (typeof lastUsed === "string" && lastUsed.trim()) {
      ids.push(lastUsed.trim());
    }

    const rawList = store.getItem(RECENT_WALLET_IDS_KEY);
    if (rawList) {
      const parsed: unknown = JSON.parse(rawList);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item.trim() && !ids.includes(item.trim())) {
            ids.push(item.trim());
          }
        }
      }
    }

    return ids.slice(0, MAX_RECENT_WALLETS);
  } catch {
    return [];
  }
}
