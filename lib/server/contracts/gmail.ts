import { z } from "zod";
import { hasAtMostTwoDecimals } from "@/lib/money-input";
import { isFutureDateOnly } from "../jakarta";
import { CATEGORIES, MONEY_IN_CATEGORIES, MONEY_OUT_CATEGORIES } from "./transactions";

const INT32_MAX = 2_147_483_647;
const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid.");

export const gmailConnectionStatusFilterSchema = z.enum([
  "ACTIVE",
  "PAUSED",
  "REAUTH_REQUIRED",
  "DISCONNECTED",
]);

export const updateGmailConnectionSchema = z
  .object({
    fallbackWalletId: z.string().uuid("Pilih dompet cadangan.").nullable().optional(),
    useFallbackWallet: z.boolean().optional(),
    autoSaveEnabled: z.boolean().optional(),
    autoSaveMinConfidence: z.number().min(0).max(1).optional(),
    status: z.enum(["ACTIVE", "PAUSED"]).optional(),
  })
  .refine((value) => Object.values(value).some((entry) => entry !== undefined), {
    message: "Pilih minimal satu pengaturan.",
  });

export const createGmailWalletRuleSchema = z.object({
  institutionKey: z
    .string()
    .trim()
    .min(1, "Nama bank atau dompet digital wajib diisi.")
    .max(80, "Nama bank atau dompet digital maksimal 80 karakter."),
  senderDomain: z
    .string()
    .trim()
    .max(120, "Domain pengirim maksimal 120 karakter.")
    .optional(),
  accountLast4: z
    .string()
    .trim()
    .regex(/^\d{4}$/, "Gunakan 4 digit terakhir rekening atau kartu.")
    .optional(),
  targetWalletId: z.string().uuid("Pilih dompet tujuan."),
});

export const gmailSyncRequestSchema = z.object({
  connectionId: z.string().uuid("Akun Gmail tidak ditemukan.").optional(),
});

export const gmailItemsQuerySchema = z.object({
  status: z
    .enum(["AUTO_SAVED", "NEEDS_REVIEW", "CONFIRMED", "SKIPPED", "DUPLICATE", "FAILED"])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const confirmCommonFields = {
  amountMinor: z
    .number({ message: "Jumlah harus berupa angka." })
    .positive("Jumlah harus lebih dari 0.")
    .max(INT32_MAX, "Jumlah terlalu besar.")
    .refine(hasAtMostTwoDecimals, "Jumlah maksimal dua angka desimal."),
  occurredAt: dateOnlySchema,
  merchant: z.string().trim().max(120, "Nama toko maksimal 120 karakter.").optional(),
  note: z.string().trim().max(500, "Catatan maksimal 500 karakter.").optional(),
};

const moneyConfirmSchema = z
  .object({
    type: z.enum(["MONEY_IN", "MONEY_OUT"], { message: "Pilih jenis transaksi." }),
    ...confirmCommonFields,
    category: z.enum(CATEGORIES, { message: "Pilih kategori yang sesuai." }),
    walletId: z.string().uuid("Pilih dompet."),
    rememberWalletRule: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    const allowed = value.type === "MONEY_IN" ? MONEY_IN_CATEGORIES : MONEY_OUT_CATEGORIES;
    if (!(allowed as readonly string[]).includes(value.category)) {
      ctx.addIssue({
        code: "custom",
        path: ["category"],
        message: "Pilih kategori yang sesuai.",
      });
    }
    if (isFutureDateOnly(value.occurredAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["occurredAt"],
        message: "Tanggal tidak boleh di masa depan.",
      });
    }
  });

const transferConfirmSchema = z
  .object({
    type: z.literal("TRANSFER"),
    ...confirmCommonFields,
    fromWalletId: z.string().uuid("Pilih dompet asal."),
    toWalletId: z.string().uuid("Pilih dompet tujuan."),
  })
  .superRefine((value, ctx) => {
    if (isFutureDateOnly(value.occurredAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["occurredAt"],
        message: "Tanggal tidak boleh di masa depan.",
      });
    }
    if (value.fromWalletId === value.toWalletId) {
      ctx.addIssue({
        code: "custom",
        path: ["toWalletId"],
        message: "Dompet asal dan tujuan harus berbeda.",
      });
    }
  });

export const confirmGmailItemSchema = z.discriminatedUnion("type", [
  moneyConfirmSchema,
  transferConfirmSchema,
]);

/** Structured output contract from Gemini (untrusted until parsed here). */
export const gmailParseExtractionSchema = z
  .object({
    isFinancialSlip: z.boolean(),
    type: z.enum(["MONEY_IN", "MONEY_OUT"]).nullable().optional(),
    amountMinor: z
      .number()
      .positive()
      .max(INT32_MAX)
      .refine(hasAtMostTwoDecimals, "Jumlah maksimal dua angka desimal.")
      .nullable()
      .optional(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Kode mata uang harus 3 huruf.")
      .nullable()
      .optional(),
    occurredAt: dateOnlySchema.nullable().optional(),
    category: z.enum(CATEGORIES).nullable().optional(),
    sourceInstitution: z.string().trim().max(120).nullable().optional(),
    accountLast4: z.preprocess(
      (value) => {
        if (typeof value !== "string") return value;
        const trimmed = value.trim();
        return /^\d{4}$/.test(trimmed) ? trimmed : null;
      },
      z
        .string()
        .regex(/^\d{4}$/, "Gunakan 4 digit terakhir.")
        .nullable()
        .optional(),
    ),
    merchant: z.string().trim().max(120).nullable().optional(),
    isCashWithdrawal: z.boolean().nullable().optional(),
    confidence: z.number().min(0).max(1),
    notes: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.isFinancialSlip) return;
    if (!value.type) {
      ctx.addIssue({ code: "custom", path: ["type"], message: "Jenis transaksi tidak terbaca." });
    }
    if (value.amountMinor === null || value.amountMinor === undefined) {
      ctx.addIssue({ code: "custom", path: ["amountMinor"], message: "Nominal tidak terbaca." });
    }
    if (!value.currencyCode) {
      ctx.addIssue({ code: "custom", path: ["currencyCode"], message: "Mata uang tidak terbaca." });
    }
    if (!value.occurredAt) {
      ctx.addIssue({ code: "custom", path: ["occurredAt"], message: "Tanggal tidak terbaca." });
    } else if (isFutureDateOnly(value.occurredAt)) {
      ctx.addIssue({
        code: "custom",
        path: ["occurredAt"],
        message: "Tanggal tidak boleh di masa depan.",
      });
    }
    if (!value.category) {
      ctx.addIssue({ code: "custom", path: ["category"], message: "Kategori tidak terbaca." });
    } else if (value.type) {
      const allowed = value.type === "MONEY_IN" ? MONEY_IN_CATEGORIES : MONEY_OUT_CATEGORIES;
      if (!(allowed as readonly string[]).includes(value.category)) {
        ctx.addIssue({
          code: "custom",
          path: ["category"],
          message: "Kategori tidak sesuai dengan jenis transaksi.",
        });
      }
    }
  });

export type UpdateGmailConnectionInput = z.infer<typeof updateGmailConnectionSchema>;
export type CreateGmailWalletRuleInput = z.infer<typeof createGmailWalletRuleSchema>;
export type GmailSyncRequestInput = z.infer<typeof gmailSyncRequestSchema>;
export type GmailItemsQueryInput = z.infer<typeof gmailItemsQuerySchema>;
export type ConfirmGmailItemInput = z.infer<typeof confirmGmailItemSchema>;
export type GmailParseExtraction = z.infer<typeof gmailParseExtractionSchema>;
