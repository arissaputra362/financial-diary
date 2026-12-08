import type { TransactionType } from "@/types/api";

export type ImportSourceFormat = "CSV" | "XLSX" | "PDF";

export type SourceTxStatus =
  | "SETTLED"
  | "PENDING"
  | "FAILED"
  | "CANCELLED"
  | "REFUNDED"
  | "UNKNOWN";

export type DraftReviewStatus =
  | "READY"
  | "NEEDS_REVIEW"
  | "DUPLICATE_CANDIDATE"
  | "INVALID"
  | "SKIPPED";

export type ImportErrorCode =
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "MACRO_REJECTED"
  | "PASSWORD_REQUIRED"
  | "INVALID_PASSWORD"
  | "NEEDS_OCR"
  | "ROW_LIMIT_EXCEEDED"
  | "PAGE_LIMIT_EXCEEDED"
  | "CORRUPT_FILE"
  | "EMPTY_FILE"
  | "UNSUPPORTED_CURRENCY";

export class ImportParseError extends Error {
  readonly code: ImportErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: ImportErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "ImportParseError";
    this.code = code;
    this.details = details;
  }
}

export interface ParsedDraftRow {
  sourceOrdinal: number;
  sourceLocation: string;
  rawData: Record<string, string>;
  rawSnippet: string;
  occurredAt: string | null;
  amountMinor: number | null;
  currencyCode: string;
  type: TransactionType | null;
  description: string;
  sourceStatus: SourceTxStatus;
  reviewStatus: DraftReviewStatus;
  included: boolean;
  issues: string[];
  suggestedCategory: string | null;
  categoryConfidence: number | null;
  suggestedTransferHint?: string | null;
  duplicateOfTransactionId?: string | null;
  duplicateHint?: string | null;
  sourceFingerprint?: string;
}

export interface ChecksumSummary {
  matched: boolean;
  expectedCreditCount: number | null;
  parsedCreditCount: number;
  expectedCreditTotal: number | null;
  parsedCreditTotal: number;
  expectedDebitCount: number | null;
  parsedDebitCount: number;
  expectedDebitTotal: number | null;
  parsedDebitTotal: number;
  openingBalanceMinor: number | null;
  closingBalanceMinor: number | null;
}

export interface ParsedImportResult {
  sourceFormat: ImportSourceFormat;
  fileSha256: string;
  fileSizeBytes: number;
  skippedOpeningBalanceRows: number;
  periodLabel?: string | null;
  pageCount?: number;
  rows: ParsedDraftRow[];
  checksum?: ChecksumSummary | null;
  warnings: string[];
}

export interface ParseStatementInput {
  buffer: Uint8Array | Buffer;
  fileName: string;
  mimeType?: string | null;
  password?: string;
}
