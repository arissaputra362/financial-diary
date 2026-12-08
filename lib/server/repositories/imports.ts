import type {
  ImportBatchChecksumDTO,
  ImportBatchCountsDTO,
  ImportBatchFormat,
  ImportBatchStatus,
  ImportDraftRowStatus,
  ImportDraftRowType,
} from "@/types/api";
import type { ExistingWalletTransaction } from "../imports";
import { visibleWalletWhere, type WalletActor } from "./ledger";
import type { Db } from "./types";

export interface ImportBatchRecord {
  id: string;
  householdId: string;
  createdByUserId: string;
  walletId: string;
  fileSha256: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceFormat: ImportBatchFormat;
  status: ImportBatchStatus;
  rowCounts: ImportBatchCountsDTO;
  checksumSummary: ImportBatchChecksumDTO | null;
  storageKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  confirmedAt: Date | null;
  undoneAt: Date | null;
}

export interface ImportDraftRowMeta {
  rawData?: Record<string, string>;
  rawSnippet?: string | null;
  issues?: string[];
  duplicateHint?: string | null;
  sourceDescription?: string | null;
}

export interface ImportDraftRowRecord {
  id: string;
  batchId: string;
  sourceOrdinal: number;
  sourceLocation: unknown;
  sourceFingerprint: string | null;
  rawData: unknown;
  occurredAt: Date | null;
  amountMinor: number | null;
  currencyCode: string;
  type: ImportDraftRowType | null;
  category: string | null;
  merchant: string | null;
  sourceStatus: string | null;
  confidence: number | null;
  targetWalletId: string | null;
  included: boolean;
  reviewStatus: ImportDraftRowStatus;
  reviewStatusBeforeSave: ImportDraftRowStatus | null;
  duplicateOfTransactionId: string | null;
  transactionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateImportBatchData {
  id: string;
  householdId: string;
  createdByUserId: string;
  walletId: string;
  fileSha256: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceFormat: ImportBatchFormat;
  status: ImportBatchStatus;
  rowCounts: ImportBatchCountsDTO;
  checksumSummary: ImportBatchChecksumDTO;
  storageKey: string | null;
  expiresAt: Date;
}

export interface CreateImportDraftRowData {
  id: string;
  batchId: string;
  sourceOrdinal: number;
  sourceLocation: unknown;
  sourceFingerprint: string | null;
  rawData: ImportDraftRowMeta;
  occurredAt: Date | null;
  amountMinor: number | null;
  currencyCode: string;
  type: ImportDraftRowType | null;
  category: string | null;
  merchant: string | null;
  sourceStatus: string | null;
  confidence: number | null;
  targetWalletId: string | null;
  included: boolean;
  reviewStatus: ImportDraftRowStatus;
  duplicateOfTransactionId: string | null;
}

export type UpdateImportDraftRowPatch = Partial<{
  type: ImportDraftRowType | null;
  category: string | null;
  merchant: string | null;
  targetWalletId: string | null;
  included: boolean;
  reviewStatus: ImportDraftRowStatus;
  reviewStatusBeforeSave: ImportDraftRowStatus | null;
  duplicateOfTransactionId: string | null;
  sourceFingerprint: string | null;
  rawData: unknown;
  transactionId: string | null;
}>;

export interface ImportRepository {
  findBatchByHash(householdId: string, fileSha256: string): Promise<ImportBatchRecord | null>;
  findBatchForActor(actor: WalletActor, batchId: string): Promise<ImportBatchRecord | null>;
  lockBatchForActor(actor: WalletActor, batchId: string): Promise<ImportBatchRecord | null>;
  createBatchWithRows(
    batch: CreateImportBatchData,
    rows: CreateImportDraftRowData[],
  ): Promise<ImportBatchRecord>;
  listRows(
    batchId: string,
    options: { cursor?: number | null; limit: number },
  ): Promise<{ rows: ImportDraftRowRecord[]; nextCursor: string | null }>;
  listAllRows(batchId: string): Promise<ImportDraftRowRecord[]>;
  findRowForActor(
    actor: WalletActor,
    batchId: string,
    rowId: string,
  ): Promise<ImportDraftRowRecord | null>;
  updateBatchWallet(
    householdId: string,
    batchId: string,
    walletId: string,
    rowCounts: ImportBatchCountsDTO,
  ): Promise<ImportBatchRecord>;
  updateBatchState(
    householdId: string,
    batchId: string,
    patch: {
      status?: ImportBatchStatus;
      rowCounts?: ImportBatchCountsDTO;
      confirmedAt?: Date | null;
      undoneAt?: Date | null;
      storageKey?: string | null;
    },
  ): Promise<ImportBatchRecord>;
  updateRow(
    batchId: string,
    rowId: string,
    patch: UpdateImportDraftRowPatch,
  ): Promise<ImportDraftRowRecord>;
  findActiveTransactionsForDuplicateCheck(
    householdId: string,
    walletId: string,
    dateRange?: { min: Date; max: Date },
  ): Promise<ExistingWalletTransaction[]>;
  softDeleteBatchTransactions(
    householdId: string,
    importBatchId: string,
    deletedByUserId: string,
  ): Promise<number>;
  restoreSavedRowsToReview(batchId: string): Promise<number>;
}

const DEFAULT_COUNTS: ImportBatchCountsDTO = {
  total: 0,
  ready: 0,
  needsReview: 0,
  duplicates: 0,
  invalid: 0,
  skipped: 0,
  saved: 0,
};

function toImportBatchRecord(row: {
  id: string;
  householdId: string;
  createdByUserId: string;
  walletId: string;
  fileSha256: string;
  mimeType: string;
  fileSizeBytes: number;
  sourceFormat: string;
  status: ImportBatchStatus;
  rowCounts: unknown;
  checksumSummary: unknown;
  storageKey: string | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  confirmedAt: Date | null;
  undoneAt: Date | null;
}): ImportBatchRecord {
  return {
    ...row,
    sourceFormat: row.sourceFormat as ImportBatchFormat,
    rowCounts: (row.rowCounts as ImportBatchCountsDTO | null) ?? DEFAULT_COUNTS,
    checksumSummary: (row.checksumSummary as ImportBatchChecksumDTO | null) ?? null,
  };
}

function toImportDraftRowRecord(row: {
  id: string;
  batchId: string;
  sourceOrdinal: number;
  sourceLocation: unknown;
  sourceFingerprint: string | null;
  rawData: unknown;
  occurredAt: Date | null;
  amountMinor: unknown;
  currencyCode: string;
  type: ImportDraftRowType | null;
  category: string | null;
  merchant: string | null;
  sourceStatus: string | null;
  confidence: unknown;
  targetWalletId: string | null;
  included: boolean;
  reviewStatus: ImportDraftRowStatus;
  reviewStatusBeforeSave: ImportDraftRowStatus | null;
  duplicateOfTransactionId: string | null;
  transactionId: string | null;
  createdAt: Date;
  updatedAt: Date;
}): ImportDraftRowRecord {
  return {
    ...row,
    amountMinor: row.amountMinor !== null && row.amountMinor !== undefined ? Number(row.amountMinor) : null,
    confidence: row.confidence !== null && row.confidence !== undefined ? Number(row.confidence) : null,
  };
}

export function createImportRepository(db: Db): ImportRepository {
  return {
    async findBatchByHash(householdId, fileSha256) {
      const row = await db.importBatch.findUnique({
        where: { householdId_fileSha256: { householdId, fileSha256 } },
      });
      return row ? toImportBatchRecord(row) : null;
    },

    async findBatchForActor(actor, batchId) {
      const row = await db.importBatch.findFirst({
        where: {
          id: batchId,
          householdId: actor.householdId,
          sourceWallet: { is: visibleWalletWhere(actor) },
        },
      });
      return row ? toImportBatchRecord(row) : null;
    },

    async lockBatchForActor(actor, batchId) {
      /* Lock scoped by household_id before reading visibility so foreign IDs never lock. */
      const locked = await db.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "import_batch"
        WHERE "id" = ${batchId}::uuid AND "household_id" = ${actor.householdId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) return null;
      return this.findBatchForActor(actor, batchId);
    },

    async createBatchWithRows(batch, rows) {
      const created = await db.importBatch.create({
        data: {
          id: batch.id,
          householdId: batch.householdId,
          createdByUserId: batch.createdByUserId,
          walletId: batch.walletId,
          fileSha256: batch.fileSha256,
          mimeType: batch.mimeType,
          fileSizeBytes: batch.fileSizeBytes,
          sourceFormat: batch.sourceFormat,
          status: batch.status,
          rowCounts: batch.rowCounts as never,
          checksumSummary: batch.checksumSummary as never,
          storageKey: batch.storageKey,
          expiresAt: batch.expiresAt,
        },
      });

      if (rows.length > 0) {
        await db.importDraftRow.createMany({
          data: rows.map((row) => ({
            id: row.id,
            batchId: row.batchId,
            sourceOrdinal: row.sourceOrdinal,
            sourceLocation: row.sourceLocation as never,
            sourceFingerprint: row.sourceFingerprint,
            rawData: row.rawData as never,
            occurredAt: row.occurredAt,
            amountMinor: row.amountMinor,
            currencyCode: row.currencyCode,
            type: row.type,
            category: row.category,
            merchant: row.merchant,
            sourceStatus: row.sourceStatus,
            confidence: row.confidence,
            targetWalletId: row.targetWalletId,
            included: row.included,
            reviewStatus: row.reviewStatus,
            duplicateOfTransactionId: row.duplicateOfTransactionId,
          })),
        });
      }

      return toImportBatchRecord(created);
    },

    async listRows(batchId, options) {
      const rows = await db.importDraftRow.findMany({
        where: {
          batchId,
          ...(options.cursor !== null && options.cursor !== undefined
            ? { sourceOrdinal: { gt: options.cursor } }
            : {}),
        },
        orderBy: { sourceOrdinal: "asc" },
        take: options.limit + 1,
      });
      const hasMore = rows.length > options.limit;
      const sliced = rows.slice(0, options.limit).map(toImportDraftRowRecord);
      const last = sliced[sliced.length - 1];
      return {
        rows: sliced,
        nextCursor: hasMore && last ? String(last.sourceOrdinal) : null,
      };
    },

    async listAllRows(batchId) {
      const rows = await db.importDraftRow.findMany({
        where: { batchId },
        orderBy: { sourceOrdinal: "asc" },
      });
      return rows.map(toImportDraftRowRecord);
    },

    async findRowForActor(actor, batchId, rowId) {
      const row = await db.importDraftRow.findFirst({
        where: {
          id: rowId,
          batchId,
          batch: {
            is: {
              householdId: actor.householdId,
              sourceWallet: { is: visibleWalletWhere(actor) },
            },
          },
        },
      });
      return row ? toImportDraftRowRecord(row) : null;
    },

    async updateBatchWallet(householdId, batchId, walletId, rowCounts) {
      await db.importBatch.updateMany({
        where: { id: batchId, householdId },
        data: { walletId, rowCounts: rowCounts as never },
      });
      const updated = await db.importBatch.findFirstOrThrow({
        where: { id: batchId, householdId },
      });
      return toImportBatchRecord(updated);
    },

    async updateBatchState(householdId, batchId, patch) {
      await db.importBatch.updateMany({
        where: { id: batchId, householdId },
        data: {
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.rowCounts !== undefined ? { rowCounts: patch.rowCounts as never } : {}),
          ...(patch.confirmedAt !== undefined ? { confirmedAt: patch.confirmedAt } : {}),
          ...(patch.undoneAt !== undefined ? { undoneAt: patch.undoneAt } : {}),
          ...(patch.storageKey !== undefined ? { storageKey: patch.storageKey } : {}),
        },
      });
      const updated = await db.importBatch.findFirstOrThrow({
        where: { id: batchId, householdId },
      });
      return toImportBatchRecord(updated);
    },

    async updateRow(batchId, rowId, patch) {
      await db.importDraftRow.updateMany({
        where: { id: rowId, batchId },
        data: patch as never,
      });
      const updated = await db.importDraftRow.findFirstOrThrow({
        where: { id: rowId, batchId },
      });
      return toImportDraftRowRecord(updated);
    },

    async findActiveTransactionsForDuplicateCheck(householdId, walletId, dateRange) {
      const rows = await db.transaction.findMany({
        where: {
          householdId,
          walletId,
          deletedAt: null,
          ...(dateRange
            ? {
                occurredAt: {
                  gte: dateRange.min,
                  lte: dateRange.max,
                },
              }
            : {}),
        },
        select: {
          id: true,
          occurredAt: true,
          amountMinor: true,
          type: true,
          merchant: true,
          note: true,
          category: true,
          wallet: { select: { name: true } },
        },
      });
      return rows.map((row) => ({
        id: row.id,
        occurredAt: row.occurredAt,
        amountMinor: Number(row.amountMinor),
        type: row.type,
        merchant: row.merchant,
        note: row.note,
        category: row.category,
        walletName: row.wallet.name,
      }));
    },

    async softDeleteBatchTransactions(householdId, importBatchId, deletedByUserId) {
      const result = await db.transaction.updateMany({
        where: { householdId, importBatchId, deletedAt: null },
        data: { deletedAt: new Date(), deletedByUserId },
      });
      return result.count;
    },

    async restoreSavedRowsToReview(batchId) {
      const count = await db.$executeRaw`
        UPDATE "import_draft_row"
        SET
          "review_status" = COALESCE("review_status_before_save", 'READY'),
          "review_status_before_save" = NULL,
          "transaction_id" = NULL,
          "updated_at" = CURRENT_TIMESTAMP
        WHERE "batch_id" = ${batchId}::uuid
          AND "review_status" = 'SAVED'
      `;
      return Number(count);
    },
  };
}
