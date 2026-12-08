import { jsPDF } from "jspdf";
import { describe, expect, it } from "vitest";
import {
  ImportParseError,
  parsePdfBuffer,
  parseStatementFile,
} from "./index";

// 1x1 transparent PNG bytes as data URI for synthetic scan PDF fixture.
const TINY_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

function buildSyntheticEStatementPdf(options: {
  mismatchChecksum?: boolean;
  encryption?: { userPassword?: string; ownerPassword?: string };
} = {}): Uint8Array {
  const doc = new jsPDF({
    unit: "pt",
    format: "a4",
    ...(options.encryption
      ? {
          encryption: {
            userPassword: options.encryption.userPassword,
            ownerPassword: options.encryption.ownerPassword,
            userPermissions: ["print"],
          },
        }
      : {}),
  });

  doc.setFontSize(10);
  // Page 1
  doc.text("REKENING SINTETIS BANK CONTOH", 40, 40);
  doc.text("PERIODE : NOVEMBER 2026", 40, 56);
  doc.text("TANGGAL KETERANGAN CBG MUTASI SALDO", 40, 80);
  doc.text("01/11 SALDO AWAL 18,000,000.00", 40, 100);

  doc.text("01/11 TRANSAKSI DEBIT QR 001 45,000.00 DB", 40, 120);
  doc.text("Kedai Kopi Nusantara", 90, 134);

  doc.text("02/11 TRSF E-BANKING DB 0211/FTFVA/WS00001 185,000.00 DB", 40, 156);
  doc.text("12608/TOKO ONLINE", 90, 170);

  doc.text("02/11 BIAYA ADM CBG 0998 10,000.00 DB 17,760,000.00", 40, 192);

  // Page 2
  doc.addPage();
  doc.text("HALAMAN 2", 40, 40);
  doc.text("TANGGAL KETERANGAN CBG MUTASI SALDO", 40, 60);

  doc.text("05/11 BI-FAST DB TRANSFER KE 008 500,000.00 DB", 40, 84);
  doc.text("Pemilik Rekening Mobile Banking", 90, 98);

  doc.text("05/11 BI-FAST DB BIAYA TXN KE 008 2,500.00 DB 17,257,500.00", 40, 120);

  doc.text("08/11 TARIKAN ATM ATM-9000123456 300,000.00 DB 16,957,500.00", 40, 142);

  doc.text("12/11 TRSF E-BANKING CR WS00031 2,500,000.00 19,457,500.00", 40, 164);
  doc.text("Klien Proyek Sintetis", 90, 178);

  const debitTotal = options.mismatchChecksum ? "999,999.00" : "1,042,500.00";
  doc.text("SALDO AWAL : 18,000,000.00", 40, 220);
  doc.text("MUTASI CR : 2,500,000.00 1", 40, 236);
  doc.text(`MUTASI DB : ${debitTotal} 6`, 40, 252);
  doc.text("SALDO AKHIR : 19,457,500.00", 40, 268);

  return new Uint8Array(doc.output("arraybuffer"));
}

function buildScanOnlyPdf(): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  doc.addImage(TINY_PNG_DATA_URI, "PNG", 20, 20, 550, 780);
  return new Uint8Array(doc.output("arraybuffer"));
}

function buildManyPagesPdf(pageCount: number): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  for (let i = 0; i < pageCount; i += 1) {
    if (i > 0) doc.addPage();
    doc.text(`Halaman sintetis ke-${i + 1} dengan teks yang cukup panjang untuk validasi.`, 40, 40);
  }
  return new Uint8Array(doc.output("arraybuffer"));
}

describe("pdf-parser", () => {
  it("parses multi-page Indonesian e-Statement, skips SALDO AWAL, joins multi-line descriptions, flags transfers, and matches checksum", async () => {
    const buffer = buildSyntheticEStatementPdf();
    const result = await parseStatementFile({
      buffer,
      fileName: "estatement-nov-2026.pdf",
      mimeType: "application/pdf",
    });

    expect(result.sourceFormat).toBe("PDF");
    expect(result.periodLabel).toBe("NOVEMBER 2026");
    expect(result.pageCount).toBe(2);
    expect(result.rows).toHaveLength(7);

    // SALDO AWAL must be skipped as a transaction row.
    expect(result.rows.some((r) => r.description.includes("SALDO AWAL"))).toBe(false);

    // Row 1: multi-line QRIS debit
    const r1 = result.rows[0]!;
    expect(r1.occurredAt).toBe("2026-11-01");
    expect(r1.amountMinor).toBe(45_000);
    expect(r1.type).toBe("MONEY_OUT");
    expect(r1.description).toContain("Kedai Kopi Nusantara");
    expect(r1.sourceStatus).toBe("SETTLED");
    expect(r1.reviewStatus).toBe("READY");
    expect(r1.suggestedCategory).toBe("food");

    // Row 4: BI-FAST self-transfer -> TRANSFER + NEEDS_REVIEW
    const r4 = result.rows[3]!;
    expect(r4.occurredAt).toBe("2026-11-05");
    expect(r4.amountMinor).toBe(500_000);
    expect(r4.type).toBe("TRANSFER");
    expect(r4.reviewStatus).toBe("NEEDS_REVIEW");
    expect(r4.suggestedTransferHint).toBeTruthy();

    // Row 5: BI-FAST Rp2.500 fee stays MONEY_OUT + READY
    const r5 = result.rows[4]!;
    expect(r5.amountMinor).toBe(2_500);
    expect(r5.type).toBe("MONEY_OUT");
    expect(r5.reviewStatus).toBe("READY");

    // Row 6: TARIKAN ATM -> TRANSFER + NEEDS_REVIEW
    const r6 = result.rows[5]!;
    expect(r6.amountMinor).toBe(300_000);
    expect(r6.type).toBe("TRANSFER");
    expect(r6.reviewStatus).toBe("NEEDS_REVIEW");

    // Row 7: Credit mutasi
    const r7 = result.rows[6]!;
    expect(r7.occurredAt).toBe("2026-11-12");
    expect(r7.amountMinor).toBe(2_500_000);
    expect(r7.type).toBe("MONEY_IN");
    expect(r7.suggestedCategory).toBe("income");

    expect(result.checksum).toEqual({
      matched: true,
      expectedCreditCount: 1,
      parsedCreditCount: 1,
      expectedCreditTotal: 2_500_000,
      parsedCreditTotal: 2_500_000,
      expectedDebitCount: 6,
      parsedDebitCount: 6,
      expectedDebitTotal: 1_042_500,
      parsedDebitTotal: 1_042_500,
      openingBalanceMinor: 18_000_000,
      closingBalanceMinor: 19_457_500,
    });
    expect(result.skippedOpeningBalanceRows).toBe(1);
    expect(result.warnings).toEqual([]);
  });

  it("detects checksum mismatch and emits warning", async () => {
    const buffer = buildSyntheticEStatementPdf({ mismatchChecksum: true });
    const parsed = await parsePdfBuffer(buffer);
    expect(parsed.checksum?.matched).toBe(false);
    expect(parsed.warnings).toHaveLength(1);
  });

  it("reads owner-permission encrypted PDFs normally without a user password", async () => {
    const ownerEncrypted = buildSyntheticEStatementPdf({
      encryption: { ownerPassword: "bank-owner-only-secret" },
    });
    const parsed = await parsePdfBuffer(ownerEncrypted);
    expect(parsed.rows).toHaveLength(7);
    expect(parsed.checksum?.matched).toBe(true);
  });

  it("requires password for user-locked PDF, rejects wrong password, and unlocks with valid password", async () => {
    const locked = buildSyntheticEStatementPdf({
      encryption: { userPassword: "202611", ownerPassword: "bank-owner-secret" },
    });

    try {
      await parsePdfBuffer(locked);
      expect.unreachable("Should throw PASSWORD_REQUIRED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("PASSWORD_REQUIRED");
    }

    try {
      await parsePdfBuffer(locked, "salah");
      expect.unreachable("Should throw INVALID_PASSWORD");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("INVALID_PASSWORD");
    }

    const unlocked = await parsePdfBuffer(locked, "202611");
    expect(unlocked.rows).toHaveLength(7);
    expect(unlocked.checksum?.matched).toBe(true);
  });

  it("rejects image-only / scanned PDFs with NEEDS_OCR", async () => {
    const scanPdf = buildScanOnlyPdf();
    try {
      await parsePdfBuffer(scanPdf);
      expect.unreachable("Should throw NEEDS_OCR");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("NEEDS_OCR");
    }
  });

  it("rejects PDFs exceeding 25 pages with PAGE_LIMIT_EXCEEDED", async () => {
    const bigPdf = buildManyPagesPdf(26);
    try {
      await parsePdfBuffer(bigPdf);
      expect.unreachable("Should throw PAGE_LIMIT_EXCEEDED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("PAGE_LIMIT_EXCEEDED");
    }
  });
});
