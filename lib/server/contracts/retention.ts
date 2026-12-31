import { z } from "zod";
import { hasAtMostTwoDecimals } from "@/lib/money-input";
import { CATEGORIES, MONEY_OUT_CATEGORIES } from "./transactions";

const INT32_MAX = 2_147_483_647;

const amountSchema = z
  .number({ message: "Jumlah harus berupa angka." })
  .positive("Jumlah harus lebih dari 0.")
  .max(INT32_MAX, "Jumlah terlalu besar.")
  .refine(hasAtMostTwoDecimals, "Jumlah maksimal dua angka desimal.");

const noteSchema = z.string().trim().max(500, "Catatan maksimal 500 karakter.").nullable().optional();

const quickTemplateFields = {
  label: z
    .string({ message: "Nama tombol wajib diisi." })
    .trim()
    .min(1, "Nama tombol wajib diisi.")
    .max(60, "Nama tombol maksimal 60 karakter."),
  type: z.enum(["MONEY_IN", "MONEY_OUT"], { message: "Jenis transaksi tidak dikenal." }).default("MONEY_OUT"),
  amountMinor: amountSchema,
  category: z.enum(CATEGORIES, { message: "Pilih kategori yang sesuai." }),
  walletId: z.string().uuid("Pilih dompet."),
  note: noteSchema,
  sortOrder: z.number().int().min(0).max(1000).optional(),
};

export const createQuickTemplateSchema = z.object(quickTemplateFields);
export const updateQuickTemplateSchema = z.object({
  label: quickTemplateFields.label.optional(),
  type: quickTemplateFields.type.optional(),
  amountMinor: amountSchema.optional(),
  category: quickTemplateFields.category.optional(),
  walletId: quickTemplateFields.walletId.optional(),
  note: noteSchema,
  sortOrder: quickTemplateFields.sortOrder,
});

const billingFields = {
  scope: z.enum(["SHARED", "PERSONAL"], { message: "Cakupan tagihan tidak dikenal." }),
  name: z
    .string({ message: "Nama tagihan wajib diisi." })
    .trim()
    .min(1, "Nama tagihan wajib diisi.")
    .max(80, "Nama tagihan maksimal 80 karakter."),
  amountMinor: amountSchema,
  dueDay: z
    .number({ message: "Tanggal jatuh tempo harus berupa angka." })
    .int("Tanggal jatuh tempo harus bilangan bulat.")
    .min(1, "Tanggal jatuh tempo antara 1 dan 28.")
    .max(28, "Tanggal jatuh tempo antara 1 dan 28."),
  category: z.enum(MONEY_OUT_CATEGORIES, { message: "Pilih kategori yang sesuai." }).default("bills"),
  walletId: z.string().uuid("Pilih dompet."),
  note: noteSchema,
  isActive: z.boolean().optional(),
};

export const createRecurringBillSchema = z.object(billingFields);
export const updateRecurringBillSchema = z.object({
  name: billingFields.name.optional(),
  amountMinor: amountSchema.optional(),
  dueDay: billingFields.dueDay.optional(),
  category: billingFields.category.optional(),
  walletId: billingFields.walletId.optional(),
  note: noteSchema,
  isActive: billingFields.isActive,
});

export const billsQuerySchema = z.object({
  scope: z.enum(["shared", "personal", "all"], { message: "Cakupan tagihan tidak dikenal." }).optional(),
});

export type CreateQuickTemplateInput = z.infer<typeof createQuickTemplateSchema>;
export type UpdateQuickTemplateInput = z.infer<typeof updateQuickTemplateSchema>;
export type CreateRecurringBillInput = z.infer<typeof createRecurringBillSchema>;
export type UpdateRecurringBillInput = z.infer<typeof updateRecurringBillSchema>;
export type BillsQuery = z.infer<typeof billsQuerySchema>;
