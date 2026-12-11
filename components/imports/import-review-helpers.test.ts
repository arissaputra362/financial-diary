import { describe, expect, it } from "vitest";
import {
  MONEY_IN_CATEGORIES,
  MONEY_OUT_CATEGORIES,
} from "@/components/transactions/categories";
import type { ImportDraftRowDTO, WalletDTO } from "@/types/api";
import {
  adjustImportBatchCountsForRow,
  buildTypeChangePatch,
  collectConfirmableRowIds,
  computeImportFilterCounts,
  filterImportRows,
  formatImportBatchStatus,
  groupImportRowsByDate,
  mapImportErrorCopy,
  mergeImportRows,
  summarizeSelectedImportRows,
} from "./import-review-helpers";

function makeRow(overrides: Partial<ImportDraftRowDTO> = {}): ImportDraftRowDTO {
  return {
    id: "row-1",
    sourceOrdinal: 1,
    sourceLocation: "Hal 1 #1",
    occurredAt: "2026-11-01T05:00:00.000Z",
    amountMinor: 45000,
    currencyCode: "IDR",
    type: "MONEY_OUT",
    category: "food",
    merchant: "Kedai Kopi Contoh",
    sourceStatus: "SETTLED",
    confidence: 0.9,
    included: true,
    reviewStatus: "READY",
    targetWalletId: null,
    duplicateOfTransactionId: null,
    transactionId: null,
    rawSnippet: "QRIS Kedai Kopi Contoh",
    issues: [],
    duplicateHint: null,
    ...overrides,
  };
}

describe("groupImportRowsByDate", () => {
  it("groups rows by Asia/Jakarta calendar day and keeps order", () => {
    // 2026-11-01T18:00:00Z is 2026-11-02T01:00:00+07:00 in Jakarta.
    const rows = [
      makeRow({ id: "r1", occurredAt: "2026-11-01T05:00:00.000Z" }),
      makeRow({ id: "r2", occurredAt: "2026-11-01T18:00:00.000Z" }),
      makeRow({ id: "r3", occurredAt: "2026-11-02T04:00:00.000Z" }),
      makeRow({ id: "r4", occurredAt: null }),
    ];

    const groups = groupImportRowsByDate(rows);
    expect(groups.map((g) => g.date)).toEqual(["2026-11-01", "2026-11-02", "NO_DATE"]);
    expect(groups[0]?.rows.map((r) => r.id)).toEqual(["r1"]);
    expect(groups[1]?.rows.map((r) => r.id)).toEqual(["r2", "r3"]);
    expect(groups[2]?.label).toBe("Tanpa tanggal");
  });
});

describe("filterImportRows & computeImportFilterCounts", () => {
  const rows = [
    makeRow({ id: "r1", reviewStatus: "READY", included: true, merchant: "Toko A", sourceLocation: "Hal 1 #1" }),
    makeRow({
      id: "r2",
      reviewStatus: "NEEDS_REVIEW",
      included: false,
      type: "TRANSFER",
      category: null,
      targetWalletId: "w-2",
      merchant: "Transfer Tabungan",
      rawSnippet: "BI-FAST KE TABUNGAN",
      sourceLocation: "Hal 2 #2",
    }),
    makeRow({
      id: "r3",
      reviewStatus: "DUPLICATE_CANDIDATE",
      included: false,
      merchant: "PLN Prabayar",
      rawSnippet: "LISTRIK PRABAYAR",
      sourceLocation: "Hal 2 #3",
    }),
    makeRow({
      id: "r4",
      reviewStatus: "SKIPPED",
      included: false,
      merchant: "Topup Lain",
      sourceLocation: "Hal 3 #4",
    }),
    makeRow({
      id: "r5",
      reviewStatus: "INVALID",
      included: false,
      merchant: "Baris Cacat",
      sourceLocation: "Hal 3 #5",
    }),
  ];

  it("computes status filter counts accurately", () => {
    expect(computeImportFilterCounts(rows)).toEqual({
      ALL: 5,
      NEEDS_REVIEW: 2,
      DUPLICATE_CANDIDATE: 1,
      READY: 1,
      SKIPPED: 1,
    });
  });

  it("filters by status and searches across merchant, rawSnippet, sourceLocation, and target wallet", () => {
    const walletMap = new Map<string, WalletDTO>([
      [
        "w-2",
        {
          id: "w-2",
          name: "Tabungan Darurat",
          purpose: null,
          scope: "PERSONAL",
          openingBalanceMinor: 0,
          balanceMinor: 0,
          archivedAt: null,
          createdBy: null,
          canEdit: true,
          canArchive: true,
          canRestore: false,
          openingBalanceLocked: false,
          institution: null,
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    ]);

    expect(filterImportRows(rows, "DUPLICATE_CANDIDATE", "").map((r) => r.id)).toEqual(["r3"]);
    expect(filterImportRows(rows, "NEEDS_REVIEW", "darurat", walletMap).map((r) => r.id)).toEqual(["r2"]);
    expect(filterImportRows(rows, "ALL", "listrik").map((r) => r.id)).toEqual(["r3"]);
    expect(filterImportRows(rows, "ALL", "Hal 3 #4").map((r) => r.id)).toEqual(["r4"]);
  });
});

describe("buildTypeChangePatch", () => {
  it("clears category when switching to TRANSFER", () => {
    expect(buildTypeChangePatch("TRANSFER", "food")).toEqual({
      type: "TRANSFER",
      category: null,
    });
  });

  it("clears targetWalletId and selects valid canonical category when switching to MONEY_IN", () => {
    const fromExpense = buildTypeChangePatch("MONEY_IN", "food");
    expect(fromExpense).toEqual({
      type: "MONEY_IN",
      targetWalletId: null,
      category: MONEY_IN_CATEGORIES[0],
    });
    expect(MONEY_IN_CATEGORIES as readonly string[]).toContain(fromExpense.category);

    const keepValid = buildTypeChangePatch("MONEY_IN", "gift_donation");
    expect(keepValid).toEqual({
      type: "MONEY_IN",
      targetWalletId: null,
      category: "gift_donation",
    });
  });

  it("clears targetWalletId and selects valid canonical category when switching to MONEY_OUT", () => {
    const fromIncome = buildTypeChangePatch("MONEY_OUT", "income");
    expect(fromIncome).toEqual({
      type: "MONEY_OUT",
      targetWalletId: null,
      category: "other",
    });
    expect(MONEY_OUT_CATEGORIES as readonly string[]).toContain(fromIncome.category);

    const keepValid = buildTypeChangePatch("MONEY_OUT", "bills");
    expect(keepValid).toEqual({
      type: "MONEY_OUT",
      targetWalletId: null,
      category: "bills",
    });
  });
});

describe("adjustImportBatchCountsForRow", () => {
  it("updates status totals without changing total rows", () => {
    const counts = {
      total: 4,
      ready: 2,
      needsReview: 1,
      duplicates: 0,
      invalid: 1,
      skipped: 0,
      saved: 0,
    };

    expect(adjustImportBatchCountsForRow(counts, "READY", "NEEDS_REVIEW")).toEqual({
      ...counts,
      ready: 1,
      needsReview: 2,
    });
    expect(adjustImportBatchCountsForRow(counts, "READY", "READY")).toBe(counts);
  });
});

describe("confirm helpers & row merging", () => {
  it("collects only included unsaved row IDs and summarizes types", () => {
    const rows = [
      makeRow({ id: "r1", type: "MONEY_OUT", included: true, reviewStatus: "READY" }),
      makeRow({ id: "r2", type: "MONEY_IN", included: true, reviewStatus: "READY" }),
      makeRow({ id: "r3", type: "TRANSFER", included: true, reviewStatus: "NEEDS_REVIEW" }),
      makeRow({ id: "r4", type: "MONEY_OUT", included: false, reviewStatus: "SKIPPED" }),
      makeRow({ id: "r5", type: "MONEY_OUT", included: true, reviewStatus: "SAVED" }),
    ];

    expect(collectConfirmableRowIds(rows)).toEqual(["r1", "r2", "r3"]);
    expect(summarizeSelectedImportRows(rows, 5)).toEqual({
      total: 3,
      out: 1,
      in: 1,
      transfer: 1,
      skipped: 2,
    });
  });

  it("merges paginated rows without duplicates", () => {
    const page1 = [makeRow({ id: "r1" }), makeRow({ id: "r2" })];
    const page2 = [makeRow({ id: "r2" }), makeRow({ id: "r3" })];
    expect(mergeImportRows(page1, page2).map((r) => r.id)).toEqual(["r1", "r2", "r3"]);
  });
});

describe("mapImportErrorCopy", () => {
  it("maps all key import error codes to Indonesian recovery copy without em dashes", () => {
    const codes = [
      "PASSWORD_REQUIRED",
      "INVALID_PASSWORD",
      "DUPLICATE_IMPORT",
      "NEEDS_OCR",
      "MACRO_REJECTED",
      "FILE_TOO_LARGE",
      "UNSUPPORTED_FORMAT",
      "ROW_LIMIT_EXCEEDED",
      "PAGE_LIMIT_EXCEEDED",
      "CORRUPT_FILE",
      "EMPTY_FILE",
      "EMPTY_OR_INVALID_FILE",
      "UNSUPPORTED_CURRENCY",
      "IMPORT_EXPIRED",
      "DUPLICATE_REQUIRES_DECISION",
      "TRANSFER_WALLET_INVALID",
    ];

    for (const code of codes) {
      const mapped = mapImportErrorCopy(code);
      expect(mapped.title.length).toBeGreaterThan(0);
      expect(mapped.message.length).toBeGreaterThan(0);
      expect(mapped.title).not.toContain("\u2014");
      expect(mapped.message).not.toContain("\u2014");
    }

    expect(mapImportErrorCopy("PASSWORD_REQUIRED").kind).toBe("password");
    expect(mapImportErrorCopy("INVALID_PASSWORD").kind).toBe("password");
    expect(mapImportErrorCopy("DUPLICATE_IMPORT").kind).toBe("duplicate");
    expect(mapImportErrorCopy("NEEDS_OCR").kind).toBe("needs_ocr");
    expect(mapImportErrorCopy("IMPORT_EXPIRED").kind).toBe("expired");
  });
});

describe("formatImportBatchStatus", () => {
  it("formats known batch statuses in friendly Indonesian and preserves unknown values", () => {
    expect(formatImportBatchStatus("REVIEW")).toBe("Draft tinjau");
    expect(formatImportBatchStatus("CONFIRMED")).toBe("Tersimpan");
    expect(formatImportBatchStatus("PARTIAL")).toBe("Tersimpan sebagian");
    expect(formatImportBatchStatus("EXPIRED")).toBe("Kedaluwarsa");
    expect(formatImportBatchStatus("PARSING")).toBe("Diproses");
    expect(formatImportBatchStatus("FAILED")).toBe("Gagal");
    expect(formatImportBatchStatus("CUSTOM_STATUS")).toBe("CUSTOM_STATUS");
  });
});
