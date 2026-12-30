import { z } from "zod";
import { hasAtMostTwoDecimals } from "@/lib/money-input";

const INT32_MAX = 2_147_483_647;

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid.");

const noteSchema = z
  .string()
  .trim()
  .max(300, "Catatan maksimal 300 karakter.");

const balanceSchema = z
  .number({ message: "Saldo aktual harus berupa angka." })
  .min(0, "Saldo aktual tidak boleh negatif.")
  .max(INT32_MAX, "Saldo aktual terlalu besar.")
  .refine(hasAtMostTwoDecimals, "Saldo aktual maksimal dua angka desimal.");

export const createBalanceAdjustmentSchema = z
  .object({
    occurredAt: dateOnlySchema,
    note: noteSchema.optional(),
    includeInBudget: z.boolean().default(false),
    items: z
      .array(
        z.object({
          walletId: z.string().uuid("Dompet tidak ditemukan."),
          actualBalanceMinor: balanceSchema,
          note: noteSchema.optional(),
        }),
      )
      .min(1, "Pilih minimal satu dompet.")
      .max(50, "Maksimal 50 dompet per penyesuaian.")
      .superRefine((items, ctx) => {
        const seen = new Set<string>();
        items.forEach((item, index) => {
          if (seen.has(item.walletId)) {
            ctx.addIssue({
              code: "custom",
              path: [index, "walletId"],
              message: "Dompet tidak boleh dipilih lebih dari sekali.",
            });
          }
          seen.add(item.walletId);
        });
      }),
  });

export type CreateBalanceAdjustmentInput = z.input<typeof createBalanceAdjustmentSchema>;
export type CreateBalanceAdjustmentParsed = z.output<typeof createBalanceAdjustmentSchema>;
