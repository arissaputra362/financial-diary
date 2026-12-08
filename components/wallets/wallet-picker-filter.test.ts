import { describe, expect, it } from "vitest";
import type { WalletDTO, WalletScope } from "@/types/api";
import {
  filterWalletPickerWallets,
  LAST_USED_WALLET_KEY,
  RECENT_WALLET_IDS_KEY,
  readRecentWalletIdsFromStorage,
} from "./wallet-picker-filter";

function makeWallet(
  index: number,
  overrides: Partial<WalletDTO> & { scope?: WalletScope } = {},
): WalletDTO {
  const scope: WalletScope = overrides.scope ?? (index % 3 === 0 ? "SHARING" : "PERSONAL");
  return {
    id: `w-${index}`,
    name: `Dompet Sintetis ${index}`,
    purpose: `Tujuan ${index}`,
    scope,
    openingBalanceMinor: 0,
    balanceMinor: index * 100_000,
    archivedAt: null,
    createdBy: scope === "SHARING" ? { id: "u-1", displayName: "Pengguna" } : null,
    canEdit: true,
    canArchive: true,
    canRestore: false,
    openingBalanceLocked: false,
    institution: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  };
}

const SYNTHETIC_24_WALLETS: WalletDTO[] = Array.from({ length: 24 }, (_, idx) => {
  const n = idx + 1;
  if (n === 1) {
    return makeWallet(n, {
      id: "w-bank-a",
      name: "Rekening Utama",
      purpose: "Operasional harian",
      scope: "PERSONAL",
      institution: { kind: "OFFICIAL", id: "inst-1", name: "Bank Sintetis Alpha" },
    });
  }
  if (n === 2) {
    return makeWallet(n, {
      id: "w-house",
      name: "Kas Rumah",
      purpose: "Listrik, air, dan internet",
      scope: "SHARING",
      institution: { kind: "OFFICIAL", id: "inst-2", name: "Bank Sintetis Beta" },
    });
  }
  if (n === 3) {
    return makeWallet(n, {
      id: "w-ewallet",
      name: "Dompet Digital Hijau",
      purpose: "Transportasi harian",
      scope: "PERSONAL",
    });
  }
  return makeWallet(n);
});

describe("filterWalletPickerWallets", () => {
  it("handles 24+ wallets with accurate scope counts and alphabetical/input grouping", () => {
    const result = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "",
      scopeFilter: "ALL",
    });

    expect(result.eligibleWallets).toHaveLength(24);
    expect(result.scopeCounts.ALL).toBe(24);
    expect(result.scopeCounts.SHARING + result.scopeCounts.PERSONAL).toBe(24);
    expect(result.sharedWallets).toHaveLength(result.scopeCounts.SHARING);
    expect(result.personalWallets).toHaveLength(result.scopeCounts.PERSONAL);
    expect(result.totalFilteredCount).toBe(24);
  });

  it("shows up to 3 eligible recent wallets only when query is empty and scope is ALL", () => {
    const base = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "",
      scopeFilter: "ALL",
      recentWalletIds: ["w-house", "w-bank-a", "w-house", "w-ewallet", "w-10", "w-missing"],
    });

    expect(base.showRecentSection).toBe(true);
    expect(base.recentWallets.map((w) => w.id)).toEqual(["w-house", "w-bank-a", "w-ewallet"]);

    const searching = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "Utama",
      scopeFilter: "ALL",
      recentWalletIds: ["w-house", "w-bank-a"],
    });
    expect(searching.showRecentSection).toBe(false);
    expect(searching.recentWallets).toEqual([]);

    const scoped = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "",
      scopeFilter: "PERSONAL",
      recentWalletIds: ["w-house", "w-bank-a"],
    });
    expect(scoped.showRecentSection).toBe(false);
    expect(scoped.recentWallets).toEqual([]);
  });

  it("filters by name, purpose, and institution name", () => {
    const byName = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "digital hijau",
      scopeFilter: "ALL",
    });
    expect(byName.totalFilteredCount).toBe(1);
    expect(byName.personalWallets[0]?.id).toBe("w-ewallet");

    const byPurpose = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "LISTRIK",
      scopeFilter: "ALL",
    });
    expect(byPurpose.totalFilteredCount).toBe(1);
    expect(byPurpose.sharedWallets[0]?.id).toBe("w-house");

    const byInstitution = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "sintetis alpha",
      scopeFilter: "ALL",
    });
    expect(byInstitution.totalFilteredCount).toBe(1);
    expect(byInstitution.personalWallets[0]?.id).toBe("w-bank-a");
  });

  it("excludes source wallet from eligible list, counts, and recent wallets", () => {
    const result = filterWalletPickerWallets({
      wallets: SYNTHETIC_24_WALLETS,
      query: "",
      scopeFilter: "ALL",
      excludeWalletId: "w-bank-a",
      recentWalletIds: ["w-bank-a", "w-house"],
    });

    expect(result.eligibleWallets.some((w) => w.id === "w-bank-a")).toBe(false);
    expect(result.scopeCounts.ALL).toBe(23);
    expect(result.recentWallets.map((w) => w.id)).toEqual(["w-house"]);
  });

  it("ignores archived wallets and returns empty filtered state for unmatched query", () => {
    const withArchived = [
      ...SYNTHETIC_24_WALLETS,
      makeWallet(99, { id: "w-archived", name: "Dompet Lama", archivedAt: "2026-10-01T00:00:00.000Z" }),
    ];

    const unmatched = filterWalletPickerWallets({
      wallets: withArchived,
      query: "Dompet Lama",
      scopeFilter: "ALL",
    });
    expect(unmatched.eligibleWallets).toHaveLength(24);
    expect(unmatched.totalFilteredCount).toBe(0);
    expect(unmatched.sharedWallets).toEqual([]);
    expect(unmatched.personalWallets).toEqual([]);
  });
});

describe("readRecentWalletIdsFromStorage", () => {
  it("reads LAST_USED_WALLET_KEY and merges RECENT_WALLET_IDS_KEY up to 3", () => {
    const map = new Map<string, string>([
      [LAST_USED_WALLET_KEY, "w-2"],
      [RECENT_WALLET_IDS_KEY, JSON.stringify(["w-1", "w-2", "w-3", "w-4"])],
    ]);
    const ids = readRecentWalletIdsFromStorage({ getItem: (key) => map.get(key) ?? null });
    expect(ids).toEqual(["w-2", "w-1", "w-3"]);
  });

  it("returns empty array safely on malformed JSON or throwing storage", () => {
    const badJson = readRecentWalletIdsFromStorage({
      getItem: (key) => (key === RECENT_WALLET_IDS_KEY ? "{bad" : null),
    });
    expect(badJson).toEqual([]);

    const throwing = readRecentWalletIdsFromStorage({
      getItem: () => {
        throw new Error("QuotaExceededError");
      },
    });
    expect(throwing).toEqual([]);
  });
});
