import { describe, expect, it } from "vitest";
import {
  detectAndValidateFormat,
  ImportParseError,
  MAX_IMPORT_BYTES,
  neutralizeCsvCell,
  parseCsvBuffer,
  parseStatementFile,
  sha256Hex,
} from "./index";

describe("validation helpers", () => {
  it("computes deterministic sha256 hex digest", () => {
    const a = sha256Hex(Buffer.from("sintetis-123", "utf8"));
    const b = sha256Hex(new Uint8Array(Buffer.from("sintetis-123", "utf8")));
    expect(a).toHaveLength(64);
    expect(a).toBe(b);
  });

  it("rejects empty files and files exceeding 10 MiB", () => {
    expect(() =>
      detectAndValidateFormat({ buffer: Buffer.alloc(0), fileName: "mutasi.csv" }),
    ).toThrowError(ImportParseError);

    try {
      detectAndValidateFormat({ buffer: Buffer.alloc(0), fileName: "mutasi.csv" });
    } catch (err) {
      expect((err as ImportParseError).code).toBe("EMPTY_FILE");
    }

    const oversized = Buffer.alloc(MAX_IMPORT_BYTES + 1, 0x61);
    try {
      detectAndValidateFormat({ buffer: oversized, fileName: "besar.csv" });
      expect.unreachable("Should throw FILE_TOO_LARGE");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("FILE_TOO_LARGE");
    }
  });

  it("detects OLE VBA markers beyond the first 256 KiB", () => {
    const marker = Buffer.from("_VBA_PROJECT", "latin1");
    const bytes = Buffer.alloc(256 * 1024 + marker.length + 8, 0x41);
    bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
    bytes.set(marker, 256 * 1024 + 8);

    try {
      detectAndValidateFormat({ buffer: bytes, fileName: "macro.csv" });
      expect.unreachable("Should throw MACRO_REJECTED");
    } catch (error) {
      expect((error as ImportParseError).code).toBe("MACRO_REJECTED");
    }
  });

  it("validates magic bytes and rejects mismatched MIME or unsupported extensions", () => {
    const pdfBytes = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n", "utf8");
    expect(() =>
      detectAndValidateFormat({
        buffer: pdfBytes,
        fileName: "mutasi.csv",
        mimeType: "text/csv",
      }),
    ).toThrowError(ImportParseError);

    try {
      detectAndValidateFormat({
        buffer: Buffer.from("bukan pdf", "utf8"),
        fileName: "mutasi.pdf",
        mimeType: "application/pdf",
      });
      expect.unreachable("Should throw UNSUPPORTED_FORMAT");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("UNSUPPORTED_FORMAT");
    }

    try {
      detectAndValidateFormat({
        buffer: Buffer.from("plain text", "utf8"),
        fileName: "mutasi.txt",
      });
      expect.unreachable("Should throw UNSUPPORTED_FORMAT");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("UNSUPPORTED_FORMAT");
    }
  });

  it("neutralizes CSV formula injection while preserving pure negative numbers", () => {
    expect(neutralizeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutralizeCsvCell("  +cmd|' /C calc'!A0")).toBe("'  +cmd|' /C calc'!A0");
    expect(neutralizeCsvCell("@SUM(1,2)")).toBe("'@SUM(1,2)");
    expect(neutralizeCsvCell("-cmd")).toBe("'-cmd");
    expect(neutralizeCsvCell("-15000")).toBe("-15000");
    expect(neutralizeCsvCell("-15.000,50")).toBe("-15.000,50");
    expect(neutralizeCsvCell("Kedai Kopi Sintetis")).toBe("Kedai Kopi Sintetis");
  });
});

describe("csv-parser", () => {
  it("parses UTF-8 BOM, semicolon delimiter, multi-line quoted cells, and Indonesian money", async () => {
    const csv =
      "\uFEFFTanggal;Keterangan;Debit;Kredit;Status\r\n" +
      '01/11/2026;"Kedai Kopi\nCabang Timur";Rp 45.000,00;;SETTLED\r\n' +
      '02-Nov-2026;"Transfer Proyek ""Alpha""";;"2,500,000.00";\r\n';

    const result = await parseStatementFile({
      buffer: Buffer.from(csv, "utf8"),
      fileName: "mutasi-semicolon.csv",
      mimeType: "text/csv",
    });

    expect(result.sourceFormat).toBe("CSV");
    expect(result.rows).toHaveLength(2);

    const first = result.rows[0]!;
    expect(first.occurredAt).toBe("2026-11-01");
    expect(first.description).toBe("Kedai Kopi Cabang Timur");
    expect(first.amountMinor).toBe(45_000);
    expect(first.type).toBe("MONEY_OUT");
    expect(first.sourceStatus).toBe("SETTLED");
    expect(first.reviewStatus).toBe("READY");
    expect(first.included).toBe(true);
    expect(first.suggestedCategory).toBe("food");

    const second = result.rows[1]!;
    expect(second.occurredAt).toBe("2026-11-02");
    expect(second.description).toBe('Transfer Proyek "Alpha"');
    expect(second.amountMinor).toBe(2_500_000);
    expect(second.type).toBe("MONEY_IN");
    // Explicit status column with empty cell must require review (AC-2).
    expect(second.sourceStatus).toBe("UNKNOWN");
    expect(second.reviewStatus).toBe("NEEDS_REVIEW");
    expect(second.included).toBe(false);
  });

  it("handles comma delimiter without status column and flags non-settled statuses", () => {
    const csv = [
      "date,description,amount,type,status",
      "2026-11-05,Warung Sintetis,35000.50,keluar,SETTLED",
      "2026-11-06,Tagihan Pending,120000,keluar,PENDING",
      "2026-11-07,Pesanan Gagal,75000,keluar,FAILED",
      "2026-11-08,Pesanan Batal,60000,keluar,CANCELLED",
      "2026-11-09,Dana Kembali,50000,masuk,REFUNDED",
    ].join("\n");

    const parsed = parseCsvBuffer(Buffer.from(csv, "utf8"));
    expect(parsed.rows).toHaveLength(5);
    expect(parsed.rows[0]!.amountMinor).toBe(35_000.5);
    expect(parsed.rows[0]!.reviewStatus).toBe("READY");
    expect(parsed.rows[0]!.included).toBe(true);

    for (const row of parsed.rows.slice(1)) {
      expect(row.reviewStatus).toBe("NEEDS_REVIEW");
      expect(row.included).toBe(false);
    }
    expect(parsed.rows.map((r) => r.sourceStatus)).toEqual([
      "SETTLED",
      "PENDING",
      "FAILED",
      "CANCELLED",
      "REFUNDED",
    ]);
  });

  it("defaults omitted status column rows to SETTLED and marks invalid dates/amounts", () => {
    const csv = [
      "tanggal,keterangan,nominal",
      "2026-11-10,Belanja Minimarket,42500",
      "2026-02-30,Tanggal Tidak Valid,15000",
    ].join("\n");

    const parsed = parseCsvBuffer(Buffer.from(csv, "utf8"));
    expect(parsed.rows[0]!.sourceStatus).toBe("SETTLED");
    expect(parsed.rows[0]!.reviewStatus).toBe("READY");
    expect(parsed.rows[0]!.included).toBe(true);

    expect(parsed.rows[1]!.occurredAt).toBeNull();
    expect(parsed.rows[1]!.reviewStatus).toBe("INVALID");
    expect(parsed.rows[1]!.included).toBe(false);
  });

  it("rejects foreign currencies", () => {
    const csv = "tanggal,keterangan,nominal,mata uang\n2026-11-01,Langganan Cloud,15.00,USD\n";
    try {
      parseCsvBuffer(Buffer.from(csv, "utf8"));
      expect.unreachable("Should throw UNSUPPORTED_CURRENCY");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("UNSUPPORTED_CURRENCY");
    }
  });

  it("rejects spreadsheets exceeding 5,000 data rows", () => {
    const header = "tanggal,keterangan,nominal";
    const lines = [header];
    for (let i = 0; i < 5_001; i += 1) {
      lines.push(`2026-11-01,Transaksi ${i + 1},10000`);
    }
    try {
      parseCsvBuffer(Buffer.from(lines.join("\n"), "utf8"));
      expect.unreachable("Should throw ROW_LIMIT_EXCEEDED");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("ROW_LIMIT_EXCEEDED");
    }
  });

  it("rejects malformed CSV with unclosed quotes", () => {
    const badCsv = 'tanggal,keterangan,nominal\n2026-11-01,"Kutipan tidak tutup,10000';
    try {
      parseCsvBuffer(Buffer.from(badCsv, "utf8"));
      expect.unreachable("Should throw CORRUPT_FILE");
    } catch (err) {
      expect((err as ImportParseError).code).toBe("CORRUPT_FILE");
    }
  });
});
