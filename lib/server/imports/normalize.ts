import { toJakartaDateOnly } from "@/lib/dates";
import {
  IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE,
  IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE,
} from "@/types/api";
import type { TransactionType } from "@/types/api";
import { suggestCategory } from "./fingerprint";
import {
  ImportParseError,
  type ParsedDraftRow,
  type SourceTxStatus,
} from "./types";
import { MAX_SPREADSHEET_ROWS } from "./validation";

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  january: 1,
  feb: 2,
  februari: 2,
  february: 2,
  mar: 3,
  maret: 3,
  march: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  june: 6,
  jul: 7,
  juli: 7,
  july: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
  december: 12,
};

export function resolveMonthNumber(token: string): number | null {
  return MONTH_NAME_MAP[token.trim().toLowerCase()] ?? null;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

function formatYmd(year: number, month: number, day: number): string | null {
  if (!isValidCalendarDate(year, month, day)) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Normalizes common Indonesian/ISO date strings to YYYY-MM-DD in Asia/Jakarta. */
export function normalizeJakartaDate(raw: string, defaultYear?: number): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const isoPrefix = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoPrefix) {
    return formatYmd(Number(isoPrefix[1]), Number(isoPrefix[2]), Number(isoPrefix[3]));
  }

  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
    const normalized = trimmed.includes("T") ? trimmed : trimmed.replace(" ", "T");
    const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
      ? normalized
      : `${normalized}+07:00`;
    const parsed = new Date(withZone);
    if (!Number.isNaN(parsed.getTime())) {
      return toJakartaDateOnly(parsed);
    }
  }

  const dmyMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(
    trimmed,
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const rawYear = Number(dmyMatch[3]);
    const year = dmyMatch[3]!.length === 2 ? 2000 + rawYear : rawYear;
    return formatYmd(year, month, day);
  }

  const namedMonthMatch =
    /^(\d{1,2})[-\s]([A-Za-z]+)[-\s](\d{2,4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(trimmed);
  if (namedMonthMatch) {
    const day = Number(namedMonthMatch[1]);
    const month = resolveMonthNumber(namedMonthMatch[2]!);
    if (!month) return null;
    const rawYear = Number(namedMonthMatch[3]);
    const year = namedMonthMatch[3]!.length === 2 ? 2000 + rawYear : rawYear;
    return formatYmd(year, month, day);
  }

  if (defaultYear !== undefined) {
    const dmMatch = /^(\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
    if (dmMatch) {
      return formatYmd(defaultYear, Number(dmMatch[2]), Number(dmMatch[1]));
    }
  }

  return null;
}

/** Converts an Excel 1900-system serial number into YYYY-MM-DD. */
export function excelSerialToJakartaDate(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const wholeDays = Math.floor(serial);
  // Excel treats 1900 as a leap year (serial 60 = 1900-02-29); adjust past day 59.
  const adjusted = wholeDays > 59 ? wholeDays - 1 : wholeDays;
  const epochMs = Date.UTC(1899, 11, 31) + adjusted * 86_400_000;
  const dt = new Date(epochMs);
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export interface ParsedMoneyResult {
  amountMinor: number;
  cents: number;
  isNegative: boolean;
  explicitDirection: "DB" | "CR" | null;
}

const FOREIGN_CURRENCY_REGEX = /\b(USD|SGD|EUR|MYR|JPY|AUD|GBP|CNY|RMB|HKD|THB|KRW)\b/i;
const FOREIGN_SYMBOL_REGEX = /[$€£¥₩฿]/;

export function assertSupportedCurrency(raw: string): void {
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned === "IDR" || cleaned === "RP" || cleaned === "RUPIAH") return;
  throw new ImportParseError(
    "UNSUPPORTED_CURRENCY",
    `Mata uang "${cleaned}" belum didukung. Saat ini hanya IDR yang diterima.`,
    { currency: cleaned },
  );
}

/** Parses Indonesian or international IDR amounts via integer cents to avoid float drift. */
export function parseExactIdrMoney(raw: string): ParsedMoneyResult | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const foreignCode = FOREIGN_CURRENCY_REGEX.exec(trimmed);
  if (foreignCode) {
    throw new ImportParseError(
      "UNSUPPORTED_CURRENCY",
      `Mata uang "${foreignCode[1]!.toUpperCase()}" belum didukung. Saat ini hanya IDR yang diterima.`,
      { currency: foreignCode[1]!.toUpperCase() },
    );
  }
  if (FOREIGN_SYMBOL_REGEX.test(trimmed)) {
    throw new ImportParseError(
      "UNSUPPORTED_CURRENCY",
      "Mata uang asing belum didukung. Saat ini hanya IDR yang diterima.",
    );
  }

  let explicitDirection: "DB" | "CR" | null = null;
  let working = trimmed;

  const dirMatch = /\b(DB|CR)\b$/i.exec(working);
  if (dirMatch) {
    explicitDirection = dirMatch[1]!.toUpperCase() as "DB" | "CR";
    working = working.slice(0, dirMatch.index).trim();
  }

  let isNegative = false;
  if (working.startsWith("(") && working.endsWith(")")) {
    isNegative = true;
    working = working.slice(1, -1).trim();
  }

  working = working.replace(/^(?:IDR|RP\.?)\s*/i, "").trim();

  if (working.startsWith("-")) {
    isNegative = true;
    working = working.slice(1).trim();
  } else if (working.startsWith("+")) {
    working = working.slice(1).trim();
  } else if (working.endsWith("-")) {
    isNegative = true;
    working = working.slice(0, -1).trim();
  }

  working = working.replace(/^(?:IDR|RP\.?)\s*/i, "").replace(/\s+/g, "");
  if (!working || !/^\d[\d.,]*$/.test(working)) return null;

  const lastDot = working.lastIndexOf(".");
  const lastComma = working.lastIndexOf(",");
  let integerDigits = "";
  let fractionDigits = "";

  if (lastDot >= 0 && lastComma >= 0) {
    const decimalPos = Math.max(lastDot, lastComma);
    const thousandChar = lastDot > lastComma ? "," : ".";
    const rawInt = working.slice(0, decimalPos);
    const rawFrac = working.slice(decimalPos + 1);
    if (rawInt.includes(working[decimalPos]!)) return null;
    integerDigits = rawInt.split(thousandChar).join("");
    fractionDigits = rawFrac;
  } else if (lastDot >= 0 || lastComma >= 0) {
    const sep = lastDot >= 0 ? "." : ",";
    const parts = working.split(sep);
    if (parts.length > 2) {
      // Multiple identical separators always denote thousands grouping.
      if (parts.slice(1).some((p) => p.length !== 3)) return null;
      integerDigits = parts.join("");
    } else {
      const [left = "", right = ""] = parts;
      if (right.length === 3 && left.length >= 1) {
        integerDigits = `${left}${right}`;
      } else if (right.length === 1 || right.length === 2) {
        integerDigits = left;
        fractionDigits = right;
      } else {
        return null;
      }
    }
  } else {
    integerDigits = working;
  }

  if (!/^\d+$/.test(integerDigits)) return null;
  if (fractionDigits && (!/^\d{1,2}$/.test(fractionDigits))) return null;

  const intVal = Number(integerDigits);
  const fracVal = Number(fractionDigits.padEnd(2, "0"));
  if (!Number.isSafeInteger(intVal) || intVal > 1_000_000_000_000) return null;

  const cents = intVal * 100 + fracVal;
  return {
    amountMinor: cents / 100,
    cents,
    isNegative,
    explicitDirection,
  };
}

export function normalizeSourceStatus(raw: string, hasStatusColumn: boolean): SourceTxStatus {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "_");
  if (!cleaned) {
    return hasStatusColumn ? "UNKNOWN" : "SETTLED";
  }
  if (
    cleaned === "SETTLED" ||
    cleaned === "SUCCESS" ||
    cleaned === "SUCCEEDED" ||
    cleaned === "COMPLETED" ||
    cleaned === "BERHASIL" ||
    cleaned === "SUKSES" ||
    cleaned === "POSTED"
  ) {
    return "SETTLED";
  }
  if (cleaned === "PENDING" || cleaned === "MENUNGGU" || cleaned === "PROSES" || cleaned === "IN_PROGRESS") {
    return "PENDING";
  }
  if (cleaned === "FAILED" || cleaned === "GAGAL" || cleaned === "REJECTED" || cleaned === "DITOLAK") {
    return "FAILED";
  }
  if (cleaned === "CANCELLED" || cleaned === "CANCELED" || cleaned === "BATAL" || cleaned === "DIBATALKAN") {
    return "CANCELLED";
  }
  if (cleaned === "REFUNDED" || cleaned === "REFUND" || cleaned === "DIKEMBALIKAN") {
    return "REFUNDED";
  }
  return "UNKNOWN";
}

type CanonicalColumnKey =
  | "date"
  | "description"
  | "amount"
  | "debit"
  | "credit"
  | "status"
  | "currency"
  | "type";

const HEADER_ALIAS_MAP: Record<string, CanonicalColumnKey> = {
  tanggal: "date",
  tgl: "date",
  date: "date",
  "transaction date": "date",
  "tanggal transaksi": "date",
  "posting date": "date",
  waktu: "date",
  keterangan: "description",
  deskripsi: "description",
  description: "description",
  merchant: "description",
  toko: "description",
  uraian: "description",
  berita: "description",
  memo: "description",
  detail: "description",
  "nama merchant": "description",
  nominal: "amount",
  amount: "amount",
  jumlah: "amount",
  nilai: "amount",
  total: "amount",
  mutasi: "amount",
  debit: "debit",
  debet: "debit",
  keluar: "debit",
  db: "debit",
  "uang keluar": "debit",
  pengeluaran: "debit",
  kredit: "credit",
  masuk: "credit",
  cr: "credit",
  "uang masuk": "credit",
  pemasukan: "credit",
  status: "status",
  state: "status",
  "status transaksi": "status",
  "mata uang": "currency",
  currency: "currency",
  curr: "currency",
  ccy: "currency",
  jenis: "type",
  type: "type",
  arah: "type",
  direction: "type",
  dk: "type",
  "d/k": "type",
  tipe: "type",
};

function normalizeHeaderCell(cell: string): string {
  return cell
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

interface ColumnMapping {
  headerRowIndex: number;
  headers: string[];
  indices: Partial<Record<CanonicalColumnKey, number>>;
}

function detectHeaderRow(rows: readonly string[][]): ColumnMapping | null {
  const scanLimit = Math.min(rows.length, 25);
  for (let rowIdx = 0; rowIdx < scanLimit; rowIdx += 1) {
    const row = rows[rowIdx] ?? [];
    const indices: Partial<Record<CanonicalColumnKey, number>> = {};
    let recognized = 0;
    for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
      const normalized = normalizeHeaderCell(row[colIdx] ?? "");
      const key = HEADER_ALIAS_MAP[normalized];
      if (key && indices[key] === undefined) {
        indices[key] = colIdx;
        recognized += 1;
      }
    }
    const hasAmountSignal =
      indices.amount !== undefined || indices.debit !== undefined || indices.credit !== undefined;
    if (recognized >= 2 && (indices.date !== undefined || hasAmountSignal)) {
      return {
        headerRowIndex: rowIdx,
        headers: row.map((cell, i) => cell.trim() || `Kolom ${i + 1}`),
        indices,
      };
    }
  }
  return null;
}

function parseDirectionToken(raw: string): TransactionType | null {
  const upper = raw.trim().toUpperCase();
  if (!upper) return null;
  if (
    upper === "CR" ||
    upper === "KREDIT" ||
    upper === "CREDIT" ||
    upper === "IN" ||
    upper === "MASUK" ||
    upper === "UANG MASUK" ||
    upper === "PEMASUKAN" ||
    upper === "MONEY_IN"
  ) {
    return "MONEY_IN";
  }
  if (
    upper === "DB" ||
    upper === "DEBIT" ||
    upper === "DEBET" ||
    upper === "OUT" ||
    upper === "KELUAR" ||
    upper === "UANG KELUAR" ||
    upper === "PENGELUARAN" ||
    upper === "MONEY_OUT"
  ) {
    return "MONEY_OUT";
  }
  if (upper === "TRANSFER" || upper === "TRF") {
    return "TRANSFER";
  }
  return null;
}

export function mapTabularRowsToDrafts(rawRows: readonly string[][]): {
  rows: ParsedDraftRow[];
  warnings: string[];
} {
  const nonEmptyExists = rawRows.some((row) => row.some((cell) => cell.trim() !== ""));
  if (!nonEmptyExists) {
    throw new ImportParseError("EMPTY_FILE", "Berkas kosong dan tidak memiliki baris data.");
  }

  const mapping = detectHeaderRow(rawRows);
  if (!mapping) {
    throw new ImportParseError(
      "CORRUPT_FILE",
      "Header kolom transaksi (tanggal, nominal/debit/kredit, keterangan) tidak dikenali.",
    );
  }

  const dataRows = rawRows
    .slice(mapping.headerRowIndex + 1)
    .filter((row) => row.some((cell) => cell.trim() !== ""));

  if (dataRows.length === 0) {
    return {
      rows: [],
      warnings: ["Berkas hanya berisi header tanpa baris transaksi."],
    };
  }

  if (dataRows.length > MAX_SPREADSHEET_ROWS) {
    throw new ImportParseError(
      "ROW_LIMIT_EXCEEDED",
      `Jumlah baris melebihi batas maksimum ${MAX_SPREADSHEET_ROWS.toLocaleString("id-ID")} baris.`,
      { maxRows: MAX_SPREADSHEET_ROWS, actualRows: dataRows.length },
    );
  }

  const { indices, headers } = mapping;
  const hasStatusColumn = indices.status !== undefined;
  const drafts: ParsedDraftRow[] = [];

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i]!;
    const rawData: Record<string, string> = {};
    for (let c = 0; c < headers.length; c += 1) {
      rawData[headers[c]!] = row[c] ?? "";
    }

    if (indices.currency !== undefined) {
      assertSupportedCurrency(row[indices.currency] ?? "");
    }

    const rawDate = indices.date !== undefined ? (row[indices.date] ?? "") : "";
    const occurredAt = normalizeJakartaDate(rawDate);
    const description =
      (indices.description !== undefined ? (row[indices.description] ?? "") : "")
        .replace(/\s+/g, " ")
        .trim() || "Transaksi impor";

    const rawStatus = indices.status !== undefined ? (row[indices.status] ?? "") : "";
    const sourceStatus = normalizeSourceStatus(rawStatus, hasStatusColumn);

    const issues: string[] = [];
    const mentionsTransfer =
      /\b(?:TRSF|TRANSFER|PEMINDAHAN\s+DANA|BI-FAST|RTGS|SKN)\b/i.test(description) &&
      !/\bBIAYA\s+(?:TXN|TRANSAKSI|ADM|ADMIN|TRANSFER)\b/i.test(description);
    if (!occurredAt) {
      issues.push("Tanggal transaksi tidak valid atau kosong.");
    }

    let amountMinor: number | null = null;
    let txType: TransactionType | null =
      indices.type !== undefined ? parseDirectionToken(row[indices.type] ?? "") : null;
    let transferDirectionKnown = txType === "MONEY_IN" || txType === "MONEY_OUT";

    if (indices.debit !== undefined || indices.credit !== undefined) {
      const debitRaw = indices.debit !== undefined ? (row[indices.debit] ?? "") : "";
      const creditRaw = indices.credit !== undefined ? (row[indices.credit] ?? "") : "";
      const debitParsed = parseExactIdrMoney(debitRaw);
      const creditParsed = parseExactIdrMoney(creditRaw);
      const hasDebit = debitParsed !== null && debitParsed.amountMinor > 0;
      const hasCredit = creditParsed !== null && creditParsed.amountMinor > 0;

      if (hasDebit && hasCredit) {
        issues.push("Kolom debit dan kredit terisi bersamaan.");
      } else if (hasDebit && debitParsed) {
        amountMinor = debitParsed.amountMinor;
        transferDirectionKnown = true;
        txType = txType === "TRANSFER" || mentionsTransfer ? "TRANSFER" : "MONEY_OUT";
      } else if (hasCredit && creditParsed) {
        amountMinor = creditParsed.amountMinor;
        transferDirectionKnown = true;
        const rowTypeSuggestsTransfer = txType === "TRANSFER";
        txType = "MONEY_IN";
        if (rowTypeSuggestsTransfer || mentionsTransfer) {
          issues.push(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE);
        }
      } else {
        issues.push("Nominal debit/kredit tidak valid atau bernilai nol.");
      }
    } else if (indices.amount !== undefined) {
      const amountRaw = row[indices.amount] ?? "";
      const parsed = parseExactIdrMoney(amountRaw);
      if (!parsed || parsed.amountMinor <= 0) {
        issues.push("Nominal transaksi tidak valid atau bernilai nol.");
      } else {
        amountMinor = parsed.amountMinor;
        const amountIndicatesInflow =
          parsed.explicitDirection === "CR" || amountRaw.trim().startsWith("+");
        const amountIndicatesOutflow =
          parsed.explicitDirection === "DB" || parsed.isNegative || amountRaw.trim().startsWith("-");

        if (amountIndicatesInflow) {
          transferDirectionKnown = true;
          const isTransferCandidate = txType === "TRANSFER" || mentionsTransfer;
          txType = "MONEY_IN";
          if (isTransferCandidate) issues.push(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE);
        } else if (amountIndicatesOutflow) {
          transferDirectionKnown = true;
          txType = txType === "TRANSFER" || mentionsTransfer ? "TRANSFER" : "MONEY_OUT";
        } else if (txType === "TRANSFER" || mentionsTransfer) {
          txType = "TRANSFER";
        }

        if (!txType) {
          if (parsed.explicitDirection === "CR") txType = "MONEY_IN";
          else if (parsed.explicitDirection === "DB" || parsed.isNegative) txType = "MONEY_OUT";
          else if (amountRaw.trim().startsWith("+")) txType = "MONEY_IN";
          else txType = "MONEY_OUT";
        }
      }
    } else {
      issues.push("Kolom nominal tidak ditemukan.");
    }

    if (!txType) {
      issues.push("Arah transaksi (masuk/keluar) tidak dapat ditentukan.");
    } else if (txType === "TRANSFER" && !transferDirectionKnown) {
      issues.push(IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE);
    }

    let reviewStatus: ParsedDraftRow["reviewStatus"];
    let included: boolean;

    if (
      !occurredAt ||
      amountMinor === null ||
      amountMinor <= 0 ||
      !txType ||
      issues.some(
        (issue) =>
          issue !== IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE &&
          issue !== IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE,
      )
    ) {
      reviewStatus = "INVALID";
      included = false;
    } else if (
      sourceStatus !== "SETTLED" ||
      txType === "TRANSFER" ||
      issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE)
    ) {
      reviewStatus = "NEEDS_REVIEW";
      included = false;
      if (sourceStatus !== "SETTLED") {
        issues.push(`Status mutasi ${sourceStatus} belum settled dan perlu ditinjau.`);
      }
    } else {
      reviewStatus = "READY";
      included = true;
    }

    const suggestion = suggestCategory(description, txType);
    const sourceLineNumber = mapping.headerRowIndex + i + 2;

    drafts.push({
      sourceOrdinal: i + 1,
      sourceLocation: `Baris ${sourceLineNumber}`,
      rawData,
      rawSnippet: row.filter((cell) => cell.trim() !== "").join(" | "),
      occurredAt,
      amountMinor,
      currencyCode: "IDR",
      type: txType,
      description,
      sourceStatus,
      reviewStatus,
      included,
      issues,
      suggestedCategory: suggestion.category,
      categoryConfidence: suggestion.category ? suggestion.confidence : null,
      suggestedTransferHint:
        txType === "TRANSFER"
          ? "Kemungkinan transfer keluar"
          : issues.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE)
            ? "Kemungkinan transfer masuk"
            : issues.includes(IMPORT_UNKNOWN_TRANSFER_DIRECTION_REVIEW_ISSUE)
              ? "Arah transfer belum jelas"
              : null,
    });
  }

  return { rows: drafts, warnings: [] };
}
