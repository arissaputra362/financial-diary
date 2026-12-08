import { describe, expect, it } from "vitest";
import { CATEGORIES } from "@/lib/server/contracts/transactions";
import {
  computeRowFingerprint,
  matchDuplicateCandidates,
  suggestCategory,
  type ExistingWalletTransaction,
  type ParsedDraftRow,
} from "./index";

function makeDraftRow(overrides: Partial<ParsedDraftRow> = {}): ParsedDraftRow {
  return {
    sourceOrdinal: 1,
    sourceLocation: "Baris 2",
    rawData: {},
    rawSnippet: "04/11 PLN PRABAYAR 212500",
    occurredAt: "2026-11-04",
    amountMinor: 212_500,
    currencyCode: "IDR",
    type: "MONEY_OUT",
    description: "PLN Prabayar Rumah",
    sourceStatus: "SETTLED",
    reviewStatus: "READY",
    included: true,
    issues: [],
    suggestedCategory: "bills",
    categoryConfidence: 0.88,
    ...overrides,
  };
}

describe("computeRowFingerprint", () => {
  it("produces deterministic sha-256 fingerprint across whitespace/casing differences", () => {
    const a = computeRowFingerprint({
      walletId: "w-1",
      date: "2026-11-04",
      amountMinor: 212_500,
      type: "MONEY_OUT",
      description: "  Kedai   Kopi  Nusantara ",
      sourceOrdinal: 1,
    });
    const b = computeRowFingerprint({
      walletId: "w-1",
      date: "2026-11-04",
      amountMinor: 212_500,
      type: "MONEY_OUT",
      description: "kedai kopi   nusantara",
      sourceOrdinal: 1,
    });
    const c = computeRowFingerprint({
      walletId: "w-1",
      date: "2026-11-04",
      amountMinor: 212_500,
      type: "MONEY_OUT",
      description: "kedai kopi nusantara",
      sourceOrdinal: 2,
    });

    expect(a).toHaveLength(64);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe("matchDuplicateCandidates", () => {
  const existing: ExistingWalletTransaction[] = [
    {
      id: "tx-exact",
      occurredAt: "2026-11-04T05:00:00.000Z",
      amountMinor: 212_500,
      type: "MONEY_OUT",
      merchant: "PLN Prabayar",
      category: "bills",
      walletName: "Rekening Utama",
    },
    {
      id: "tx-plus-one",
      occurredAt: "2026-11-11T05:00:00.000Z",
      amountMinor: 45_000,
      type: "MONEY_OUT",
      merchant: "Kedai Kopi",
      category: "food",
    },
    {
      id: "tx-income",
      occurredAt: "2026-11-15",
      amountMinor: 500_000,
      type: "MONEY_IN",
      merchant: "Gaji Tambahan",
    },
  ];

  it("flags same-day and +/-1 day exact amount + direction matches as DUPLICATE_CANDIDATE", () => {
    const drafts = [
      makeDraftRow({ sourceOrdinal: 1, occurredAt: "2026-11-04", amountMinor: 212_500 }),
      makeDraftRow({
        sourceOrdinal: 2,
        occurredAt: "2026-11-10",
        amountMinor: 45_000,
        description: "Kedai Kopi Pagi",
      }),
      makeDraftRow({
        sourceOrdinal: 3,
        occurredAt: "2026-11-15",
        amountMinor: 500_000,
        type: "MONEY_OUT",
        description: "Bukan duplikat beda arah",
      }),
      makeDraftRow({
        sourceOrdinal: 4,
        occurredAt: "2026-11-13",
        amountMinor: 45_000,
        description: "Selisih 2 hari tidak cocok",
      }),
    ];

    const matched = matchDuplicateCandidates(drafts, existing);

    expect(matched[0]!.reviewStatus).toBe("DUPLICATE_CANDIDATE");
    expect(matched[0]!.included).toBe(false);
    expect(matched[0]!.duplicateOfTransactionId).toBe("tx-exact");
    expect(matched[0]!.duplicateHint).toContain("Rp212.500");
    expect(matched[0]!.duplicateHint).toContain("Rekening Utama");

    expect(matched[1]!.reviewStatus).toBe("DUPLICATE_CANDIDATE");
    expect(matched[1]!.included).toBe(false);
    expect(matched[1]!.duplicateOfTransactionId).toBe("tx-plus-one");

    expect(matched[2]!.reviewStatus).toBe("READY");
    expect(matched[2]!.included).toBe(true);
    expect(matched[2]!.duplicateOfTransactionId).toBeUndefined();

    expect(matched[3]!.reviewStatus).toBe("READY");
    expect(matched[3]!.included).toBe(true);
  });
});

describe("suggestCategory", () => {
  const validCategories = new Set<string>(CATEGORIES);

  it("maps Indonesian merchants and keywords to official CATEGORIES", () => {
    const cases: Array<[string, "MONEY_OUT" | "MONEY_IN" | "TRANSFER", string | null]> = [
      ["QR Kedai Kopi Kenangan", "MONEY_OUT", "food"],
      ["GoRide Stasiun Kota", "MONEY_OUT", "transport"],
      ["PLN Prabayar & Internet IndiHome", "MONEY_OUT", "bills"],
      ["Alfamart Belanja Harian", "MONEY_OUT", "shopping"],
      ["Apotek Kimia Farma", "MONEY_OUT", "health"],
      ["Pembayaran SPP Sekolah", "MONEY_OUT", "education"],
      ["Tiket Bioskop XXI", "MONEY_OUT", "entertainment"],
      ["Donasi KitaBisa", "MONEY_OUT", "gift_donation"],
      ["Transfer Gaji Bulanan", "MONEY_IN", "income"],
      ["Hadiah Ulang Tahun", "MONEY_IN", "gift_donation"],
      ["BI-FAST Rekening Sendiri", "TRANSFER", null],
    ];

    for (const [desc, type, expected] of cases) {
      const result = suggestCategory(desc, type);
      expect(result.category).toBe(expected);
      if (result.category !== null) {
        expect(validCategories.has(result.category)).toBe(true);
        expect(result.confidence).toBeGreaterThan(0);
      }
    }
  });
});
