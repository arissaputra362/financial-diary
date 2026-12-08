import { z } from "zod";
import {
  CATEGORIES,
  MONEY_IN_CATEGORIES,
  MONEY_OUT_CATEGORIES,
} from "./transactions";

export const IMPORT_BATCH_FORMATS = ["CSV", "XLSX", "PDF_TEXT"] as const;

export const IMPORT_BATCH_STATUSES = [
  "PARSING",
  "REVIEW",
  "CONFIRMED",
  "PARTIAL",
  "FAILED",
  "EXPIRED",
] as const;

export const IMPORT_DRAFT_ROW_STATUSES = [
  "READY",
  "NEEDS_REVIEW",
  "DUPLICATE_CANDIDATE",
  "INVALID",
  "SKIPPED",
  "SAVED",
  "SAVE_FAILED",
] as const;

/** Client PATCH may only assign draft statuses; server exclusively sets SAVED/SAVE_FAILED. */
export const CLIENT_MUTABLE_ROW_STATUSES = [
  "READY",
  "NEEDS_REVIEW",
  "DUPLICATE_CANDIDATE",
  "INVALID",
  "SKIPPED",
] as const;

export const IMPORT_DRAFT_ROW_TYPES = ["MONEY_IN", "MONEY_OUT", "TRANSFER"] as const;

export const MAX_CONFIRM_ROW_IDS = 5_000;
export const MAX_IMPORT_PAGE_LIMIT = 100;
export const DEFAULT_IMPORT_PAGE_LIMIT = 50;

export const importBatchIdSchema = z.string().uuid("Data tidak ditemukan.");
export const importRowIdSchema = z.string().uuid("Data tidak ditemukan.");

export const uploadImportFieldsSchema = z
  .object({
    walletId: z.string().uuid("Pilih dompet."),
    pdfPassword: z.string().max(256, "Password PDF terlalu panjang.").optional(),
  })
  .strict();

export const importCursorSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Penanda halaman tidak valid.");

export const getImportBatchQuerySchema = z.object({
  cursor: importCursorSchema.optional(),
  limit: z.coerce
    .number()
    .int("Jumlah per halaman tidak valid.")
    .min(1, "Jumlah per halaman minimal 1.")
    .max(MAX_IMPORT_PAGE_LIMIT, "Jumlah per halaman maksimal 100.")
    .default(DEFAULT_IMPORT_PAGE_LIMIT),
});

export const updateImportBatchWalletSchema = z
  .object({
    walletId: z.string().uuid("Pilih dompet."),
  })
  .strict();

export const updateImportDraftRowSchema = z
  .object({
    included: z.boolean({ message: "Pilihan ikutkan harus berupa boolean." }).optional(),
    type: z.enum(IMPORT_DRAFT_ROW_TYPES, { message: "Pilih jenis transaksi." }).optional(),
    category: z.enum(CATEGORIES, { message: "Pilih kategori yang sesuai." }).nullable().optional(),
    targetWalletId: z.string().uuid("Pilih dompet tujuan.").nullable().optional(),
    merchant: z.string().trim().max(120, "Nama toko maksimal 120 karakter.").nullable().optional(),
    reviewStatus: z
      .enum(CLIENT_MUTABLE_ROW_STATUSES, { message: "Status tinjauan tidak valid." })
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.type === "TRANSFER") {
      if (value.category !== undefined && value.category !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["category"],
          message: "Transfer tidak memakai kategori.",
        });
      }
      return;
    }

    if (value.type === "MONEY_IN" || value.type === "MONEY_OUT") {
      if (value.targetWalletId !== undefined && value.targetWalletId !== null) {
        ctx.addIssue({
          code: "custom",
          path: ["targetWalletId"],
          message: "Dompet tujuan hanya berlaku untuk transfer.",
        });
      }
      if (value.category !== undefined && value.category !== null) {
        const allowed = value.type === "MONEY_IN" ? MONEY_IN_CATEGORIES : MONEY_OUT_CATEGORIES;
        if (!(allowed as readonly string[]).includes(value.category)) {
          ctx.addIssue({
            code: "custom",
            path: ["category"],
            message: "Pilih kategori yang sesuai.",
          });
        }
      }
    }
  });

export const confirmImportBatchSchema = z
  .object({
    rowIds: z
      .array(z.string().uuid("ID baris tidak valid."))
      .min(1, "Pilih minimal satu transaksi untuk disimpan.")
      .max(MAX_CONFIRM_ROW_IDS, "Maksimal 5.000 baris per konfirmasi.")
      .refine((ids) => new Set(ids).size === ids.length, "Terdapat ID baris ganda."),
  })
  .strict();

export function importBatchPath(batchId: string): string {
  return `/api/imports/${batchId}`;
}

export function importRowPath(batchId: string, rowId: string): string {
  return `/api/imports/${batchId}/rows/${rowId}`;
}

export function importConfirmPath(batchId: string): string {
  return `/api/imports/${batchId}/confirm`;
}

export function importUndoPath(batchId: string): string {
  return `/api/imports/${batchId}/undo`;
}

export type UploadImportFieldsInput = z.infer<typeof uploadImportFieldsSchema>;
export type GetImportBatchQuery = z.infer<typeof getImportBatchQuerySchema>;
export type UpdateImportBatchWalletInput = z.infer<typeof updateImportBatchWalletSchema>;
export type UpdateImportDraftRowInput = z.infer<typeof updateImportDraftRowSchema>;
export type ConfirmImportBatchInput = z.infer<typeof confirmImportBatchSchema>;
