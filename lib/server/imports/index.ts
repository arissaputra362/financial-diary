import { parseCsvBuffer } from "./csv-parser";
import { parsePdfBuffer } from "./pdf-parser";
import type { ParsedImportResult, ParseStatementInput } from "./types";
import { detectAndValidateFormat, sha256Hex } from "./validation";
import { parseXlsxBuffer } from "./xlsx-parser";

export * from "./types";
export {
  MAX_IMPORT_BYTES,
  MAX_PDF_PAGES,
  MAX_SPREADSHEET_ROWS,
  detectAndValidateFormat,
  neutralizeCsvCell,
  sha256Hex,
} from "./validation";
export {
  assertSupportedCurrency,
  excelSerialToJakartaDate,
  normalizeJakartaDate,
  normalizeSourceStatus,
  parseExactIdrMoney,
} from "./normalize";
export { parseCsvBuffer, parseCsvRecords } from "./csv-parser";
export { parseXlsxBuffer } from "./xlsx-parser";
export { parsePdfBuffer } from "./pdf-parser";
export {
  computeRowFingerprint,
  matchDuplicateCandidates,
  suggestCategory,
  type CategorySuggestion,
  type ExistingWalletTransaction,
  type RowFingerprintInput,
} from "./fingerprint";

/** Validates, hashes, and parses a CSV, XLSX, or text PDF bank statement into draft rows. */
export async function parseStatementFile(
  input: ParseStatementInput,
): Promise<ParsedImportResult> {
  const sourceFormat = detectAndValidateFormat({
    buffer: input.buffer,
    fileName: input.fileName,
    mimeType: input.mimeType,
  });
  const fileSha256 = sha256Hex(input.buffer);
  const fileSizeBytes = input.buffer.byteLength;

  if (sourceFormat === "CSV") {
    const parsed = parseCsvBuffer(input.buffer);
    return {
      sourceFormat,
      fileSha256,
      fileSizeBytes,
      skippedOpeningBalanceRows: 0,
      rows: parsed.rows,
      warnings: parsed.warnings,
    };
  }

  if (sourceFormat === "XLSX") {
    const parsed = parseXlsxBuffer(input.buffer);
    return {
      sourceFormat,
      fileSha256,
      fileSizeBytes,
      skippedOpeningBalanceRows: 0,
      rows: parsed.rows,
      warnings: parsed.warnings,
    };
  }

  const parsed = await parsePdfBuffer(input.buffer, input.password);
  return {
    sourceFormat,
    fileSha256,
    fileSizeBytes,
    skippedOpeningBalanceRows: parsed.skippedOpeningBalanceRows,
    periodLabel: parsed.periodLabel,
    pageCount: parsed.pageCount,
    rows: parsed.rows,
    checksum: parsed.checksum,
    warnings: parsed.warnings,
  };
}
