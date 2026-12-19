import { randomUUID } from "node:crypto";
import { hasAtMostTwoDecimals } from "@/lib/money-input";
import { IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE } from "@/types/api";
import type {
  ImportBatchChecksumDTO,
  ImportBatchCountsDTO,
  ImportBatchDTO,
  ImportBatchFormat,
  ImportConfirmResultDTO,
  ImportConfirmTransactionDTO,
  ImportDraftRowDTO,
  ImportDraftRowStatus,
  ImportDraftRowType,
  ImportUndoResultDTO,
  WalletRefDTO,
} from "@/types/api";
import {
  DEFAULT_IMPORT_PAGE_LIMIT,
  importBatchIdSchema,
  importBatchPath,
  importConfirmPath,
  importRowIdSchema,
  importRowPath,
  importUndoPath,
  type ConfirmImportBatchInput,
  type GetImportBatchQuery,
  type UpdateImportBatchWalletInput,
  type UpdateImportDraftRowInput,
} from "../contracts/imports";
import {
  CATEGORIES,
  MONEY_IN_CATEGORIES,
  MONEY_OUT_CATEGORIES,
} from "../contracts/transactions";
import {
  AppError,
  badRequest,
  duplicateRequiresDecision,
  emptySelection,
  importExpired,
  importNotReviewable,
  importNotUndoable,
  importUnprocessable,
  notFound,
  transferWalletInvalid,
  unprocessable,
  walletUnavailable,
} from "../errors";
import {
  computeRowFingerprint,
  detectAndValidateFormat,
  matchDuplicateCandidates,
  neutralizeCsvCell,
  parseStatementFile,
  sha256Hex,
  type ImportErrorCode,
  type ImportSourceFormat,
  type ParsedDraftRow,
  type ParsedImportResult,
} from "../imports";
import { dateOnlyToNoonJakarta, isFutureDateOnly, jakartaDateOnly } from "../jakarta";
import type { ImportTempStorage } from "../providers/blob";
import type {
  CreateImportDraftRowData,
  ImportBatchRecord,
  ImportDraftRowMeta,
  ImportDraftRowRecord,
} from "../repositories/imports";
import type { LedgerRepositories, WalletActor, WalletRecord } from "../repositories/ledger";
import { computeRequestHash, IdempotencyService } from "./idempotency";
import type { LedgerTransaction, ServiceResult } from "./types";

const INT32_MAX = 2_147_483_647;
const RETENTION_DAYS = 30;
const IMPORTS_PATH = "/api/imports";

const VALID_CATEGORY_SET = new Set<string>(CATEGORIES);
const MONEY_IN_CATEGORY_SET = new Set<string>(MONEY_IN_CATEGORIES);
const MONEY_OUT_CATEGORY_SET = new Set<string>(MONEY_OUT_CATEGORIES);

export type UploadAndParseInput = {
  file: {
    bytes: Uint8Array;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
  };
  walletId: string;
  pdfPassword?: string;
};

function toDbFormat(format: ImportSourceFormat): ImportBatchFormat {
  return format === "PDF" ? "PDF_TEXT" : format;
}

function resolvedMimeType(format: ImportBatchFormat, rawMime: string): string {
  const clean = rawMime.split(";")[0]?.trim();
  if (clean) return clean.slice(0, 100);
  if (format === "PDF_TEXT") return "application/pdf";
  if (format === "XLSX") return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return "text/csv";
}

function mapImportErrorCode(code: ImportErrorCode): string {
  if (code === "UNSUPPORTED_FORMAT" || code === "CORRUPT_FILE" || code === "EMPTY_FILE") {
    return "EMPTY_OR_INVALID_FILE";
  }
  return code;
}

function mapParseErrorToAppError(error: unknown): never {
  if (error instanceof AppError) throw error;
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    const parseErr = error as { code: ImportErrorCode; message: string };
    const mappedCode = mapImportErrorCode(parseErr.code);
    const field = parseErr.code === "PASSWORD_REQUIRED" || parseErr.code === "INVALID_PASSWORD"
      ? "pdfPassword"
      : "file";
    throw importUnprocessable(mappedCode, { [field]: [parseErr.message] }, parseErr.message);
  }
  throw error;
}

function isValidCategoryForType(type: ImportDraftRowType | null, category: string | null): boolean {
  if (!type || type === "TRANSFER") return category === null;
  if (!category || !VALID_CATEGORY_SET.has(category)) return false;
  return type === "MONEY_IN"
    ? MONEY_IN_CATEGORY_SET.has(category)
    : MONEY_OUT_CATEGORY_SET.has(category);
}

function defaultCategoryForType(type: ImportDraftRowType | null): string | null {
  if (!type || type === "TRANSFER") return null;
  return type === "MONEY_IN" ? "income" : "other";
}

function readRowMeta(rawData: unknown): ImportDraftRowMeta {
  if (typeof rawData === "object" && rawData !== null) {
    return rawData as ImportDraftRowMeta;
  }
  return {};
}

function readSourceLocation(location: unknown): string | null {
  if (typeof location === "string") return location;
  if (typeof location === "object" && location !== null && "label" in location) {
    const label = (location as { label?: unknown }).label;
    return typeof label === "string" ? label : null;
  }
  return null;
}

function computeRowCounts(rows: ReadonlyArray<{ reviewStatus: ImportDraftRowStatus }>): ImportBatchCountsDTO {
  const counts: ImportBatchCountsDTO = {
    total: rows.length,
    ready: 0,
    needsReview: 0,
    duplicates: 0,
    invalid: 0,
    skipped: 0,
    saved: 0,
  };
  for (const row of rows) {
    if (row.reviewStatus === "READY") counts.ready += 1;
    else if (row.reviewStatus === "NEEDS_REVIEW") counts.needsReview += 1;
    else if (row.reviewStatus === "DUPLICATE_CANDIDATE") counts.duplicates += 1;
    else if (row.reviewStatus === "INVALID") counts.invalid += 1;
    else if (row.reviewStatus === "SKIPPED") counts.skipped += 1;
    else if (row.reviewStatus === "SAVED") counts.saved += 1;
  }
  return counts;
}

function buildChecksumSummary(parsed: ParsedImportResult): ImportBatchChecksumDTO {
  const cs = parsed.checksum;
  if (!cs) {
    return {
      available: false,
      matched: null,
      debitCount: null,
      debitTotal: null,
      creditCount: null,
      creditTotal: null,
      openingBalance: null,
      closingBalance: null,
      skippedOpeningBalanceRows: parsed.skippedOpeningBalanceRows,
    };
  }
  return {
    available: true,
    matched: cs.matched,
    debitCount: cs.parsedDebitCount,
    debitTotal: cs.parsedDebitTotal,
    creditCount: cs.parsedCreditCount,
    creditTotal: cs.parsedCreditTotal,
    openingBalance: cs.openingBalanceMinor,
    closingBalance: cs.closingBalanceMinor,
    skippedOpeningBalanceRows: parsed.skippedOpeningBalanceRows,
  };
}

function toWalletRef(wallet: WalletRecord): WalletRefDTO {
  return { id: wallet.id, name: wallet.name, scope: wallet.scope };
}

export function toImportBatchDTO(batch: ImportBatchRecord, wallet: WalletRecord): ImportBatchDTO {
  return {
    id: batch.id,
    status: batch.status,
    wallet: toWalletRef(wallet),
    sourceFormat: batch.sourceFormat,
    fileSizeBytes: batch.fileSizeBytes,
    counts: batch.rowCounts,
    checksumSummary: batch.checksumSummary ?? {
      available: false,
      matched: null,
      debitCount: null,
      debitTotal: null,
      creditCount: null,
      creditTotal: null,
      openingBalance: null,
      closingBalance: null,
      skippedOpeningBalanceRows: 0,
    },
    createdAt: batch.createdAt.toISOString(),
    expiresAt: batch.expiresAt.toISOString(),
    confirmedAt: batch.confirmedAt ? batch.confirmedAt.toISOString() : null,
    undoneAt: batch.undoneAt ? batch.undoneAt.toISOString() : null,
  };
}

export function toImportDraftRowDTO(
  row: ImportDraftRowRecord,
  visibleTargetWalletIds?: Set<string>,
): ImportDraftRowDTO {
  const meta = readRowMeta(row.rawData);
  const rawSnippet = typeof meta.rawSnippet === "string" ? neutralizeCsvCell(meta.rawSnippet) : null;
  const merchant = row.merchant !== null ? neutralizeCsvCell(row.merchant) : null;
  const targetWalletId =
    row.targetWalletId && (!visibleTargetWalletIds || visibleTargetWalletIds.has(row.targetWalletId))
      ? row.targetWalletId
      : null;

  return {
    id: row.id,
    sourceOrdinal: row.sourceOrdinal,
    sourceLocation: readSourceLocation(row.sourceLocation),
    occurredAt: row.occurredAt ? row.occurredAt.toISOString() : null,
    amountMinor: row.amountMinor,
    currencyCode: row.currencyCode,
    type: row.type,
    category: row.category,
    merchant,
    sourceStatus: row.sourceStatus,
    confidence: row.confidence,
    included: row.included,
    reviewStatus: row.reviewStatus,
    targetWalletId,
    duplicateOfTransactionId: row.duplicateOfTransactionId,
    transactionId: row.transactionId,
    rawSnippet,
    issues: Array.isArray(meta.issues) ? meta.issues : [],
    duplicateHint: typeof meta.duplicateHint === "string" ? meta.duplicateHint : null,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: unknown }).code === "P2002"
  );
}

function assertValidUuid(value: string, message: string): void {
  if (!importBatchIdSchema.safeParse(value).success) {
    throw notFound(message);
  }
}

export class ImportService {
  constructor(
    private readonly repos: LedgerRepositories,
    private readonly transaction: LedgerTransaction,
    private readonly idempotency: IdempotencyService,
    private readonly storage?: ImportTempStorage,
  ) {}

  async uploadAndParse(
    actor: WalletActor,
    input: UploadAndParseInput,
    idempotencyKey?: string,
  ): Promise<ServiceResult> {
    let sourceFormat: ImportSourceFormat;
    try {
      sourceFormat = detectAndValidateFormat({
        buffer: input.file.bytes,
        fileName: input.file.fileName,
        mimeType: input.file.mimeType,
      });
    } catch (error) {
      mapParseErrorToAppError(error);
    }

    const fileSha256 = sha256Hex(input.file.bytes);
    const dbFormat = toDbFormat(sourceFormat);

    const run = (repos: LedgerRepositories) =>
      this.persistUpload(repos, actor, input, fileSha256, dbFormat);

    if (idempotencyKey) {
      /* Password and raw file bytes are intentionally excluded from the request hash. */
      const requestHash = computeRequestHash("POST", IMPORTS_PATH, {
        householdId: actor.householdId,
        walletId: input.walletId,
        fileSha256,
        sourceFormat: dbFormat,
      });
      return this.idempotency.run(actor.userId, idempotencyKey, requestHash, run);
    }
    return this.transaction(run);
  }

  private async persistUpload(
    repos: LedgerRepositories,
    actor: WalletActor,
    input: UploadAndParseInput,
    fileSha256: string,
    dbFormat: ImportBatchFormat,
  ): Promise<ServiceResult> {
    const wallet = await repos.wallet.findById(actor, input.walletId);
    if (!wallet) throw notFound("Dompet tidak ditemukan.");
    if (wallet.archivedAt) throw walletUnavailable();

    const existing = await repos.imports.findBatchByHash(actor.householdId, fileSha256);
    if (existing) {
      return this.duplicateResponse(repos, actor, existing);
    }

    let parsed: ParsedImportResult;
    try {
      parsed = await parseStatementFile({
        buffer: input.file.bytes,
        fileName: input.file.fileName,
        mimeType: input.file.mimeType,
        password: input.pdfPassword,
      });
    } catch (error) {
      mapParseErrorToAppError(error);
    }

    const dateRange = this.dateRangeForRows(parsed.rows);
    const existingTx =
      parsed.rows.length > 0
        ? await repos.imports.findActiveTransactionsForDuplicateCheck(
            actor.householdId,
            wallet.id,
            dateRange,
          )
        : [];
    const matchedRows = matchDuplicateCandidates(parsed.rows, existingTx);

    const batchId = randomUUID();
    const draftRows = matchedRows.map((row) => this.buildDraftRowData(batchId, wallet.id, row));
    const counts = computeRowCounts(draftRows);
    const checksumSummary = buildChecksumSummary(parsed);
    const expiresAt = new Date(Date.now() + RETENTION_DAYS * 86_400_000);

    let storageKey: string | null = null;
    if (this.storage) {
      const uploaded = await this.storage.put(
        input.file.bytes,
        `imports/${actor.householdId}/${batchId}`,
        resolvedMimeType(dbFormat, input.file.mimeType),
      );
      storageKey = uploaded?.key ?? null;
    }

    try {
      const batch = await repos.imports.createBatchWithRows(
        {
          id: batchId,
          householdId: actor.householdId,
          createdByUserId: actor.userId,
          walletId: wallet.id,
          fileSha256,
          mimeType: resolvedMimeType(dbFormat, input.file.mimeType),
          fileSizeBytes: parsed.fileSizeBytes,
          sourceFormat: dbFormat,
          status: "REVIEW",
          rowCounts: counts,
          checksumSummary,
          storageKey,
          expiresAt,
        },
        draftRows,
      );

      const page = await repos.imports.listRows(batch.id, { limit: DEFAULT_IMPORT_PAGE_LIMIT });
      return {
        status: 201,
        body: {
          batch: toImportBatchDTO(batch, wallet),
          rows: page.rows.map((row) => toImportDraftRowDTO(row)),
          nextCursor: page.nextCursor,
        },
      };
    } catch (error) {
      if (storageKey && this.storage) {
        await this.storage.delete(storageKey).catch(() => {});
      }
      if (isUniqueConstraintError(error)) {
        const winner = await repos.imports.findBatchByHash(actor.householdId, fileSha256);
        if (winner) return this.duplicateResponse(repos, actor, winner);
      }
      throw error;
    }
  }

  private async duplicateResponse(
    repos: LedgerRepositories,
    actor: WalletActor,
    existing: ImportBatchRecord,
  ): Promise<ServiceResult> {
    const existingWallet = await repos.wallet.findById(actor, existing.walletId);
    const errorBody: Record<string, unknown> = {
      code: "DUPLICATE_IMPORT",
      message: "Berkas ini sudah pernah diimpor di keluarga Anda.",
      fieldErrors: null,
    };
    if (existingWallet) {
      errorBody.existingBatch = {
        id: existing.id,
        status: existing.status,
        createdAt: existing.createdAt.toISOString(),
        wallet: toWalletRef(existingWallet),
      };
    }
    return { status: 409, body: { error: errorBody } };
  }

  private dateRangeForRows(
    rows: readonly { occurredAt: string | null }[],
  ): { min: Date; max: Date } | undefined {
    const validDates = rows
      .map((row) => row.occurredAt)
      .filter((date): date is string => date !== null)
      .sort();
    if (validDates.length === 0) return undefined;
    const min = new Date(dateOnlyToNoonJakarta(validDates[0]!).getTime() - 2 * 86_400_000);
    const max = new Date(
      dateOnlyToNoonJakarta(validDates[validDates.length - 1]!).getTime() + 2 * 86_400_000,
    );
    return { min, max };
  }

  private buildDraftRowData(
    batchId: string,
    walletId: string,
    row: ParsedDraftRow,
  ): CreateImportDraftRowData {
    const validCore =
      row.occurredAt !== null &&
      row.amountMinor !== null &&
      row.amountMinor > 0 &&
      row.amountMinor <= INT32_MAX &&
      hasAtMostTwoDecimals(row.amountMinor) &&
      row.type !== null &&
      row.currencyCode === "IDR";

    let reviewStatus: ImportDraftRowStatus;
    let included: boolean;
    if (!validCore || row.reviewStatus === "INVALID") {
      reviewStatus = "INVALID";
      included = false;
    } else if (row.reviewStatus === "DUPLICATE_CANDIDATE") {
      reviewStatus = "DUPLICATE_CANDIDATE";
      included = false;
    } else if (row.sourceStatus !== "SETTLED" || row.type === "TRANSFER" || row.reviewStatus === "NEEDS_REVIEW") {
      reviewStatus = "NEEDS_REVIEW";
      included = false;
    } else {
      reviewStatus = "READY";
      included = true;
    }

    const category =
      row.type === "TRANSFER" || !validCore
        ? null
        : isValidCategoryForType(row.type, row.suggestedCategory)
          ? row.suggestedCategory
          : defaultCategoryForType(row.type);

    const merchant = row.description.trim()
      ? row.description.trim().slice(0, 120)
      : null;

    const fingerprint = computeRowFingerprint({
      walletId,
      date: row.occurredAt,
      amountMinor: row.amountMinor,
      type: row.type,
      description: row.description,
      sourceOrdinal: row.sourceOrdinal,
    });

    return {
      id: randomUUID(),
      batchId,
      sourceOrdinal: row.sourceOrdinal,
      sourceLocation: row.sourceLocation,
      sourceFingerprint: fingerprint,
      rawData: {
        rawData: row.rawData,
        rawSnippet: row.rawSnippet,
        issues: row.issues,
        duplicateHint: row.duplicateHint ?? null,
        sourceDescription: row.description,
      },
      occurredAt: row.occurredAt ? dateOnlyToNoonJakarta(row.occurredAt) : null,
      amountMinor: row.amountMinor,
      currencyCode: row.currencyCode,
      type: row.type,
      category,
      merchant,
      sourceStatus: row.sourceStatus,
      confidence: row.categoryConfidence,
      targetWalletId: null,
      included,
      reviewStatus,
      duplicateOfTransactionId: row.duplicateOfTransactionId ?? null,
    };
  }

  async getBatch(
    actor: WalletActor,
    batchId: string,
    query: GetImportBatchQuery,
  ): Promise<ServiceResult> {
    assertValidUuid(batchId, "Batch impor tidak ditemukan.");

    const batch = await this.repos.imports.findBatchForActor(actor, batchId);
    if (!batch) throw notFound("Batch impor tidak ditemukan.");

    if (batch.status === "EXPIRED" || batch.expiresAt.getTime() <= Date.now()) {
      throw importExpired(batch.id);
    }

    const wallet = await this.repos.wallet.findById(actor, batch.walletId);
    if (!wallet) throw notFound("Batch impor tidak ditemukan.");

    const cursorOrdinal = query.cursor ? Number(query.cursor) : null;
    const page = await this.repos.imports.listRows(batch.id, {
      cursor: cursorOrdinal,
      limit: query.limit,
    });

    const visibleWallets = await this.repos.wallet.list(actor, "all");
    const visibleIds = new Set(visibleWallets.map((item) => item.id));

    return {
      status: 200,
      body: {
        batch: toImportBatchDTO(batch, wallet),
        rows: page.rows.map((row) => toImportDraftRowDTO(row, visibleIds)),
        nextCursor: page.nextCursor,
      },
    };
  }

  async updateBatchWallet(
    actor: WalletActor,
    batchId: string,
    input: UpdateImportBatchWalletInput,
    idempotencyKey?: string,
  ): Promise<ServiceResult> {
    assertValidUuid(batchId, "Batch impor tidak ditemukan.");

    const run = (repos: LedgerRepositories) => this.persistBatchWallet(repos, actor, batchId, input);
    if (idempotencyKey) {
      const hash = computeRequestHash("PATCH", importBatchPath(batchId), {
        walletId: input.walletId,
      });
      return this.idempotency.run(actor.userId, idempotencyKey, hash, run);
    }
    return this.transaction(run);
  }

  private async persistBatchWallet(
    repos: LedgerRepositories,
    actor: WalletActor,
    batchId: string,
    input: UpdateImportBatchWalletInput,
  ): Promise<ServiceResult> {
    const batch = await repos.imports.lockBatchForActor(actor, batchId);
    if (!batch) throw notFound("Batch impor tidak ditemukan.");
    if (batch.status === "EXPIRED" || batch.expiresAt.getTime() <= Date.now()) {
      throw importExpired(batch.id);
    }
    if (batch.status !== "REVIEW") {
      throw importNotReviewable("Dompet batch hanya dapat diubah saat status tinjau.");
    }

    const nextWallet = await repos.wallet.findById(actor, input.walletId);
    if (!nextWallet) throw notFound("Dompet tidak ditemukan.");
    if (nextWallet.archivedAt) throw walletUnavailable();

    const lockIds = [...new Set([batch.walletId, nextWallet.id])].sort();
    for (const walletId of lockIds) {
      await repos.wallet.lockWallet(walletId);
    }

    const allRows = await repos.imports.listAllRows(batch.id);
    const dateRange = this.dateRangeForRows(
      allRows.map((row) => ({
        occurredAt: row.occurredAt ? jakartaDateOnly(row.occurredAt) : null,
      })),
    );
    const activeTx = dateRange
      ? await repos.imports.findActiveTransactionsForDuplicateCheck(
          actor.householdId,
          nextWallet.id,
          dateRange,
        )
      : [];

    const parsedForMatch: ParsedDraftRow[] = allRows.map((row) => {
      const meta = readRowMeta(row.rawData);
      const description = meta.sourceDescription ?? row.merchant ?? "";
      return {
        sourceOrdinal: row.sourceOrdinal,
        sourceLocation: readSourceLocation(row.sourceLocation) ?? "",
        rawData: meta.rawData ?? {},
        rawSnippet: meta.rawSnippet ?? "",
        occurredAt: row.occurredAt ? jakartaDateOnly(row.occurredAt) : null,
        amountMinor: row.amountMinor,
        currencyCode: row.currencyCode,
        type: row.type,
        description,
        sourceStatus: (row.sourceStatus as ParsedDraftRow["sourceStatus"]) ?? "UNKNOWN",
        reviewStatus:
          row.reviewStatus === "SAVED" || row.reviewStatus === "SAVE_FAILED"
            ? "READY"
            : row.reviewStatus,
        included: row.included,
        issues: meta.issues ?? [],
        suggestedCategory: row.category,
        categoryConfidence: row.confidence,
      };
    });

    const rematched = matchDuplicateCandidates(parsedForMatch, activeTx);
    let duplicateCandidates = 0;
    const updatedRows: ImportDraftRowRecord[] = [];

    for (let i = 0; i < allRows.length; i += 1) {
      const current = allRows[i]!;
      const matched = rematched[i]!;
      if (current.reviewStatus === "SAVED") {
        updatedRows.push(current);
        continue;
      }

      const meta = readRowMeta(current.rawData);
      const description = meta.sourceDescription ?? current.merchant ?? "";
      const dateOnly = current.occurredAt ? jakartaDateOnly(current.occurredAt) : null;
      const newFingerprint = computeRowFingerprint({
        walletId: nextWallet.id,
        date: dateOnly,
        amountMinor: current.amountMinor,
        type: current.type,
        description,
        sourceOrdinal: current.sourceOrdinal,
      });

      let targetWalletId = current.targetWalletId;
      let reviewStatus = current.reviewStatus;
      let included = current.included;
      let duplicateOfTransactionId = matched.duplicateOfTransactionId ?? null;
      let duplicateHint = matched.duplicateHint ?? null;
      const issues = [...(meta.issues ?? [])];

      if (current.type === "TRANSFER" && targetWalletId === nextWallet.id) {
        targetWalletId = null;
        reviewStatus = "NEEDS_REVIEW";
        included = false;
        if (!issues.includes("Dompet tujuan transfer harus berbeda dari dompet sumber.")) {
          issues.push("Dompet tujuan transfer harus berbeda dari dompet sumber.");
        }
      }

      if (matched.reviewStatus === "DUPLICATE_CANDIDATE") {
        duplicateCandidates += 1;
        reviewStatus = "DUPLICATE_CANDIDATE";
        included = false;
      } else if (current.reviewStatus === "DUPLICATE_CANDIDATE") {
        duplicateOfTransactionId = null;
        duplicateHint = null;
        const structurallyValid =
          current.occurredAt !== null &&
          current.amountMinor !== null &&
          current.amountMinor > 0 &&
          current.type !== null &&
          (current.type === "TRANSFER"
            ? targetWalletId !== null && targetWalletId !== nextWallet.id
            : isValidCategoryForType(current.type, current.category));
        if (!structurallyValid) {
          reviewStatus = "INVALID";
          included = false;
        } else if (current.sourceStatus !== "SETTLED" || current.type === "TRANSFER") {
          reviewStatus = "NEEDS_REVIEW";
          included = false;
        } else {
          reviewStatus = "READY";
        }
      }

      const nextRow = await repos.imports.updateRow(batch.id, current.id, {
        sourceFingerprint: newFingerprint,
        targetWalletId,
        reviewStatus,
        included,
        duplicateOfTransactionId,
        rawData: { ...meta, issues, duplicateHint },
      });
      updatedRows.push(nextRow);
    }

    const counts = computeRowCounts(updatedRows);
    const updatedBatch = await repos.imports.updateBatchWallet(
      actor.householdId,
      batch.id,
      nextWallet.id,
      counts,
    );

    return {
      status: 200,
      body: {
        batch: toImportBatchDTO(updatedBatch, nextWallet),
        updatedCandidates: {
          totalEvaluated: allRows.filter((row) => row.reviewStatus !== "SAVED").length,
          duplicateCandidates,
        },
      },
    };
  }

  async updateRow(
    actor: WalletActor,
    batchId: string,
    rowId: string,
    input: UpdateImportDraftRowInput,
    idempotencyKey?: string,
  ): Promise<ServiceResult> {
    assertValidUuid(batchId, "Batch impor tidak ditemukan.");
    if (!importRowIdSchema.safeParse(rowId).success) {
      throw notFound("Baris impor tidak ditemukan.");
    }

    const run = (repos: LedgerRepositories) =>
      this.persistRowUpdate(repos, actor, batchId, rowId, input);

    if (idempotencyKey) {
      const hash = computeRequestHash("PATCH", importRowPath(batchId, rowId), input);
      return this.idempotency.run(actor.userId, idempotencyKey, hash, run);
    }
    return this.transaction(run);
  }

  private async persistRowUpdate(
    repos: LedgerRepositories,
    actor: WalletActor,
    batchId: string,
    rowId: string,
    input: UpdateImportDraftRowInput,
  ): Promise<ServiceResult> {
    const batch = await repos.imports.lockBatchForActor(actor, batchId);
    if (!batch) throw notFound("Batch impor tidak ditemukan.");
    if (batch.status === "EXPIRED" || batch.expiresAt.getTime() <= Date.now()) {
      throw importExpired(batch.id);
    }
    if (batch.status !== "REVIEW") {
      throw importNotReviewable("Baris impor hanya dapat diubah saat batch berstatus tinjau.");
    }

    const row = await repos.imports.findRowForActor(actor, batch.id, rowId);
    if (!row) throw notFound("Baris impor tidak ditemukan.");
    if (row.reviewStatus === "SAVED") {
      throw importNotReviewable("Baris yang sudah disimpan tidak dapat diubah.");
    }

    const nextType = input.type !== undefined ? input.type : row.type;
    const nextMerchant =
      input.merchant !== undefined ? (input.merchant ? input.merchant : null) : row.merchant;
    const rowMeta = readRowMeta(row.rawData);
    const isIncomingTransferCandidate =
      rowMeta.issues?.includes(IMPORT_INCOMING_TRANSFER_REVIEW_ISSUE) ?? false;

    if (isIncomingTransferCandidate && nextType === "TRANSFER") {
      throw unprocessable({
        type: [
          "Transfer masuk belum dapat dicatat sebagai transfer. Konfirmasikan sebagai uang masuk atau lewati baris ini.",
        ],
      });
    }

    let nextCategory: string | null;
    if (nextType === "TRANSFER") {
      if (input.category !== undefined && input.category !== null) {
        throw unprocessable({ category: ["Transfer tidak memakai kategori."] });
      }
      nextCategory = null;
    } else if (nextType === "MONEY_IN" || nextType === "MONEY_OUT") {
      if (input.category !== undefined) {
        if (input.category === null || !isValidCategoryForType(nextType, input.category)) {
          throw unprocessable({ category: ["Pilih kategori yang sesuai."] });
        }
        nextCategory = input.category;
      } else if (isValidCategoryForType(nextType, row.category)) {
        nextCategory = row.category;
      } else {
        nextCategory = defaultCategoryForType(nextType);
      }
    } else {
      nextCategory = null;
    }

    let nextTargetWalletId: string | null;
    if (nextType !== "TRANSFER") {
      if (input.targetWalletId !== undefined && input.targetWalletId !== null) {
        throw transferWalletInvalid({
          targetWalletId: ["Dompet tujuan hanya berlaku untuk transfer."],
        });
      }
      nextTargetWalletId = null;
    } else {
      nextTargetWalletId =
        input.targetWalletId !== undefined ? input.targetWalletId : row.targetWalletId;
      if (nextTargetWalletId !== null) {
        const targetWallet = await repos.wallet.findById(actor, nextTargetWalletId);
        if (!targetWallet) throw notFound("Dompet tujuan tidak ditemukan.");
        if (targetWallet.archivedAt) {
          throw walletUnavailable("Dompet tujuan sudah diarsipkan. Pilih dompet lain.");
        }
        if (targetWallet.id === batch.walletId) {
          throw transferWalletInvalid({
            targetWalletId: ["Dompet tujuan harus berbeda dari dompet sumber batch."],
          });
        }
      }
    }

    const dateValid =
      row.occurredAt !== null && !isFutureDateOnly(jakartaDateOnly(row.occurredAt));
    const amountValid =
      row.amountMinor !== null &&
      row.amountMinor > 0 &&
      row.amountMinor <= INT32_MAX &&
      hasAtMostTwoDecimals(row.amountMinor);
    const typeAndTargetValid =
      nextType !== null &&
      (nextType === "TRANSFER"
        ? nextTargetWalletId !== null && nextTargetWalletId !== batch.walletId
        : isValidCategoryForType(nextType, nextCategory));
    const reviewableRow =
      row.occurredAt !== null &&
      !isFutureDateOnly(jakartaDateOnly(row.occurredAt)) &&
      row.amountMinor !== null &&
      row.amountMinor > 0 &&
      row.amountMinor <= INT32_MAX &&
      hasAtMostTwoDecimals(row.amountMinor) &&
      row.currencyCode === "IDR" &&
      nextType !== null &&
      (nextType === "TRANSFER" || isValidCategoryForType(nextType, nextCategory));
    const structurallyValid = dateValid && amountValid && row.currencyCode === "IDR" && typeAndTargetValid;

    let nextIncluded = input.included !== undefined ? input.included : row.included;
    let nextReviewStatus: ImportDraftRowStatus;

    if (input.reviewStatus === "SKIPPED") {
      nextIncluded = false;
      nextReviewStatus = "SKIPPED";
    } else if (
      row.reviewStatus === "NEEDS_REVIEW" &&
      input.included !== true &&
      reviewableRow
    ) {
      nextReviewStatus = "NEEDS_REVIEW";
      nextIncluded = false;
    } else if (
      row.reviewStatus === "INVALID" &&
      input.included !== true &&
      reviewableRow
    ) {
      nextReviewStatus = "NEEDS_REVIEW";
      nextIncluded = false;
    } else if (!structurallyValid) {
      if (input.included === true) {
        if (nextType === "TRANSFER" && !nextTargetWalletId) {
          throw transferWalletInvalid({
            targetWalletId: ["Pilih dompet tujuan sebelum menyertakan transfer."],
          });
        }
        throw unprocessable({
          included: ["Perbaiki tanggal, nominal, kategori, atau dompet tujuan sebelum menyertakan baris ini."],
        });
      }
      nextIncluded = false;
      nextReviewStatus = "INVALID";
    } else if (input.included === false) {
      nextReviewStatus =
        input.reviewStatus === "DUPLICATE_CANDIDATE" || input.reviewStatus === "NEEDS_REVIEW"
          ? input.reviewStatus
          : "SKIPPED";
    } else if (row.sourceStatus !== "SETTLED") {
      /* Non-settled rows stay NEEDS_REVIEW on server even if user explicitly includes them. */
      nextReviewStatus =
        row.duplicateOfTransactionId && !nextIncluded
          ? "DUPLICATE_CANDIDATE"
          : "NEEDS_REVIEW";
    } else if (row.duplicateOfTransactionId && !nextIncluded && input.reviewStatus !== "READY") {
      nextReviewStatus = "DUPLICATE_CANDIDATE";
    } else if (!nextIncluded && input.included !== true) {
      nextReviewStatus = "SKIPPED";
    } else {
      nextReviewStatus = "READY";
    }

    const updated = await repos.imports.updateRow(batch.id, row.id, {
      type: nextType,
      category: nextCategory,
      merchant: nextMerchant,
      targetWalletId: nextTargetWalletId,
      included: nextIncluded,
      reviewStatus: nextReviewStatus,
    });

    const allRows = await repos.imports.listAllRows(batch.id);
    const counts = computeRowCounts(allRows);
    await repos.imports.updateBatchState(actor.householdId, batch.id, { rowCounts: counts });

    return {
      status: 200,
      body: { row: toImportDraftRowDTO(updated) },
    };
  }

  async confirmBatch(
    actor: WalletActor,
    batchId: string,
    input: ConfirmImportBatchInput,
    idempotencyKey: string,
  ): Promise<ServiceResult> {
    if (!idempotencyKey) {
      throw badRequest("INVALID_IDEMPOTENCY_KEY", "Kunci idempotensi wajib diisi.");
    }
    assertValidUuid(batchId, "Batch impor tidak ditemukan.");
    if (!input.rowIds.length) throw emptySelection();

    const hash = computeRequestHash("POST", importConfirmPath(batchId), {
      rowIds: input.rowIds,
    });
    return this.idempotency.run(actor.userId, idempotencyKey, hash, (repos) =>
      this.persistConfirm(repos, actor, batchId, input),
    );
  }

  private async persistConfirm(
    repos: LedgerRepositories,
    actor: WalletActor,
    batchId: string,
    input: ConfirmImportBatchInput,
  ): Promise<ServiceResult> {
    const batch = await repos.imports.lockBatchForActor(actor, batchId);
    if (!batch) throw notFound("Batch impor tidak ditemukan.");
    if (batch.status === "EXPIRED" || batch.expiresAt.getTime() <= Date.now()) {
      throw importExpired(batch.id);
    }
    if (batch.status !== "REVIEW") {
      throw importNotReviewable("Batch impor ini sudah dikonfirmasi atau tidak dapat disimpan.");
    }

    const sourceWallet = await repos.wallet.findById(actor, batch.walletId);
    if (!sourceWallet) throw notFound("Dompet sumber tidak ditemukan.");
    if (sourceWallet.archivedAt) {
      throw walletUnavailable("Dompet sumber sudah diarsipkan. Pilih dompet lain sebelum menyimpan.");
    }

    const allRows = await repos.imports.listAllRows(batch.id);
    const rowById = new Map(allRows.map((row) => [row.id, row]));
    const selectedSet = new Set(input.rowIds);

    const selectedRows: ImportDraftRowRecord[] = [];
    for (const rowId of input.rowIds) {
      const row = rowById.get(rowId);
      if (!row) {
        throw notFound("Sebagian baris yang dipilih tidak ditemukan pada batch ini.");
      }
      selectedRows.push(row);
    }

    const walletIdsToLock = new Set<string>([sourceWallet.id]);
    for (const row of selectedRows) {
      if (row.reviewStatus === "SAVED" || row.transactionId !== null) {
        throw importNotReviewable("Sebagian baris yang dipilih sudah tersimpan.");
      }
      if (!row.included) {
        if (row.reviewStatus === "DUPLICATE_CANDIDATE") {
          throw duplicateRequiresDecision({
            rowIds: ["Kandidat duplikat harus diputuskan secara eksplisit sebelum disimpan."],
          });
        }
        throw unprocessable({
          rowIds: ["Hanya baris yang ditandai ikutkan yang dapat disimpan."],
        });
      }
      if (row.currencyCode !== "IDR") {
        throw importUnprocessable(
          "UNSUPPORTED_CURRENCY",
          { rowIds: ["Mata uang transaksi impor harus IDR."] },
          "Mata uang transaksi impor harus IDR.",
        );
      }
      if (!row.occurredAt || isFutureDateOnly(jakartaDateOnly(row.occurredAt))) {
        throw unprocessable({
          rowIds: ["Tanggal transaksi pada baris terpilih tidak valid atau di masa depan."],
        });
      }
      if (
        row.amountMinor === null ||
        row.amountMinor <= 0 ||
        row.amountMinor > INT32_MAX ||
        !hasAtMostTwoDecimals(row.amountMinor)
      ) {
        throw unprocessable({
          rowIds: ["Nominal transaksi pada baris terpilih tidak valid."],
        });
      }
      if (!row.type) {
        throw unprocessable({ rowIds: ["Jenis transaksi pada baris terpilih belum lengkap."] });
      }
      if (row.type === "TRANSFER") {
        if (!row.targetWalletId || row.targetWalletId === sourceWallet.id) {
          throw transferWalletInvalid({
            rowIds: ["Baris transfer harus memiliki dompet tujuan aktif yang berbeda dari dompet sumber."],
          });
        }
        const targetWallet = await repos.wallet.findById(actor, row.targetWalletId);
        if (!targetWallet) throw notFound("Dompet tujuan transfer tidak ditemukan.");
        if (targetWallet.archivedAt) {
          throw walletUnavailable("Dompet tujuan transfer sudah diarsipkan.");
        }
        walletIdsToLock.add(targetWallet.id);
      } else if (!isValidCategoryForType(row.type, row.category)) {
        throw unprocessable({
          rowIds: ["Kategori pada baris terpilih tidak valid."],
        });
      }
    }

    /* Lock wallets in sorted ID order to avoid deadlocks across concurrent confirms. */
    for (const walletId of [...walletIdsToLock].sort()) {
      const locked = await repos.wallet.lockWallet(walletId);
      if (!locked) throw notFound("Dompet tidak ditemukan.");
      if (locked.archivedAt) throw walletUnavailable();
    }

    const createdTransactions: ImportConfirmTransactionDTO[] = [];
    const savedRowIds: string[] = [];

    for (const row of selectedRows) {
      if (row.type === "TRANSFER") {
        const transferGroupId = randomUUID();
        const outLeg = await repos.transaction.create({
          householdId: actor.householdId,
          createdByUserId: actor.userId,
          type: "MONEY_OUT",
          amountMinor: row.amountMinor!,
          category: null,
          merchant: row.merchant,
          note: null,
          occurredAt: row.occurredAt!,
          source: "IMPORT",
          importBatchId: batch.id,
          transferGroupId,
          walletId: sourceWallet.id,
        });
        const inLeg = await repos.transaction.create({
          householdId: actor.householdId,
          createdByUserId: actor.userId,
          type: "MONEY_IN",
          amountMinor: row.amountMinor!,
          category: null,
          merchant: row.merchant,
          note: null,
          occurredAt: row.occurredAt!,
          source: "IMPORT",
          importBatchId: batch.id,
          transferGroupId,
          walletId: row.targetWalletId!,
        });
        createdTransactions.push(
          {
            rowId: row.id,
            transactionId: outLeg.id,
            type: "MONEY_OUT",
            walletId: sourceWallet.id,
            transferGroupId,
          },
          {
            rowId: row.id,
            transactionId: inLeg.id,
            type: "MONEY_IN",
            walletId: row.targetWalletId!,
            transferGroupId,
          },
        );
        await repos.imports.updateRow(batch.id, row.id, {
          reviewStatusBeforeSave: row.reviewStatus,
          reviewStatus: "SAVED",
          transactionId: outLeg.id,
        });
      } else {
        const tx = await repos.transaction.create({
          householdId: actor.householdId,
          createdByUserId: actor.userId,
          type: row.type!,
          amountMinor: row.amountMinor!,
          category: row.category,
          merchant: row.merchant,
          note: null,
          occurredAt: row.occurredAt!,
          source: "IMPORT",
          importBatchId: batch.id,
          walletId: sourceWallet.id,
        });
        createdTransactions.push({
          rowId: row.id,
          transactionId: tx.id,
          type: row.type!,
          walletId: sourceWallet.id,
          transferGroupId: null,
        });
        await repos.imports.updateRow(batch.id, row.id, {
          reviewStatusBeforeSave: row.reviewStatus,
          reviewStatus: "SAVED",
          transactionId: tx.id,
        });
      }
      savedRowIds.push(row.id);
    }

    const skippedRowIds = allRows
      .filter((row) => !selectedSet.has(row.id))
      .map((row) => row.id);

    const refreshedRows = await repos.imports.listAllRows(batch.id);
    const counts = computeRowCounts(refreshedRows);
    const updatedBatch = await repos.imports.updateBatchState(actor.householdId, batch.id, {
      status: "CONFIRMED",
      confirmedAt: new Date(),
      rowCounts: counts,
    });

    const body: ImportConfirmResultDTO = {
      batch: toImportBatchDTO(updatedBatch, sourceWallet),
      savedRowIds,
      skippedRowIds,
      transactions: createdTransactions,
      counts,
    };

    return { status: 201, body };
  }

  async undoBatch(
    actor: WalletActor,
    batchId: string,
    idempotencyKey: string,
  ): Promise<ServiceResult> {
    if (!idempotencyKey) {
      throw badRequest("INVALID_IDEMPOTENCY_KEY", "Kunci idempotensi wajib diisi.");
    }
    assertValidUuid(batchId, "Batch impor tidak ditemukan.");

    const hash = computeRequestHash("POST", importUndoPath(batchId), {});
    return this.idempotency.run(actor.userId, idempotencyKey, hash, (repos) =>
      this.persistUndo(repos, actor, batchId),
    );
  }

  private async persistUndo(
    repos: LedgerRepositories,
    actor: WalletActor,
    batchId: string,
  ): Promise<ServiceResult> {
    const batch = await repos.imports.lockBatchForActor(actor, batchId);
    if (!batch) throw notFound("Batch impor tidak ditemukan.");
    if (batch.status === "EXPIRED" || batch.expiresAt.getTime() <= Date.now()) {
      throw importExpired(batch.id);
    }

    const wallet = await repos.wallet.findById(actor, batch.walletId);
    if (!wallet) throw notFound("Batch impor tidak ditemukan.");

    if (batch.status === "REVIEW" && batch.undoneAt !== null) {
      const body: ImportUndoResultDTO = {
        batch: toImportBatchDTO(batch, wallet),
        restoredRows: 0,
        softDeletedTransactions: 0,
      };
      return { status: 200, body };
    }

    if (batch.status !== "CONFIRMED" && batch.status !== "PARTIAL") {
      throw importNotUndoable("Batch impor ini belum dapat dibatalkan.");
    }

    const softDeletedTransactions = await repos.imports.softDeleteBatchTransactions(
      actor.householdId,
      batch.id,
      actor.userId,
    );
    const restoredRows = await repos.imports.restoreSavedRowsToReview(batch.id);
    const refreshedRows = await repos.imports.listAllRows(batch.id);
    const counts = computeRowCounts(refreshedRows);

    const updatedBatch = await repos.imports.updateBatchState(actor.householdId, batch.id, {
      status: "REVIEW",
      undoneAt: new Date(),
      rowCounts: counts,
    });

    const body: ImportUndoResultDTO = {
      batch: toImportBatchDTO(updatedBatch, wallet),
      restoredRows,
      softDeletedTransactions,
    };

    return { status: 200, body };
  }
}
