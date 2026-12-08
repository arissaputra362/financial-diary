import { describe, expect, it } from "vitest";
import {
  confirmImportBatchSchema,
  getImportBatchQuerySchema,
  updateImportBatchWalletSchema,
  updateImportDraftRowSchema,
  uploadImportFieldsSchema,
} from "./imports";
import { parseConfirmImportBatch, parseUploadImportForm } from "../http";

const WALLET_A = "66666666-6666-4666-8666-666666666666";
const WALLET_B = "77777777-7777-4777-8777-777777777777";
const ROW_1 = "88888888-8888-4888-8888-888888888888";

describe("import contracts", () => {
  it("validates upload fields strictly", () => {
    expect(uploadImportFieldsSchema.parse({ walletId: WALLET_A })).toEqual({
      walletId: WALLET_A,
    });
    expect(uploadImportFieldsSchema.safeParse({ walletId: "bukan-uuid" }).success).toBe(false);
    expect(
      uploadImportFieldsSchema.safeParse({ walletId: WALLET_A, extra: "x" }).success,
    ).toBe(false);
  });

  it("enforces pagination query limits (1..100) and numeric cursor", () => {
    expect(getImportBatchQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(getImportBatchQuerySchema.parse({ cursor: "100", limit: "100" })).toEqual({
      cursor: "100",
      limit: 100,
    });
    expect(getImportBatchQuerySchema.safeParse({ limit: "101" }).success).toBe(false);
    expect(getImportBatchQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(getImportBatchQuerySchema.safeParse({ cursor: "0" }).success).toBe(false);
    expect(getImportBatchQuerySchema.safeParse({ cursor: "abc" }).success).toBe(false);
  });

  it("rejects unknown keys on batch wallet patch", () => {
    expect(updateImportBatchWalletSchema.parse({ walletId: WALLET_A })).toEqual({
      walletId: WALLET_A,
    });
    expect(
      updateImportBatchWalletSchema.safeParse({ walletId: WALLET_A, status: "CONFIRMED" }).success,
    ).toBe(false);
  });

  it("validates draft row patch fields, categories, transfer invariants, and rejects server-only statuses", () => {
    expect(
      updateImportDraftRowSchema.parse({
        included: true,
        type: "MONEY_OUT",
        category: "food",
        merchant: "Warung Kopi",
        reviewStatus: "READY",
      }),
    ).toMatchObject({ included: true, category: "food" });

    expect(
      updateImportDraftRowSchema.safeParse({ reviewStatus: "SAVED" }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({ reviewStatus: "SAVE_FAILED" }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({ sourceStatus: "SETTLED" }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({ merchant: "a".repeat(121) }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({ type: "MONEY_IN", category: "food" }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({ type: "MONEY_OUT", category: "income" }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({
        type: "TRANSFER",
        category: "food",
        targetWalletId: WALLET_B,
      }).success,
    ).toBe(false);
    expect(
      updateImportDraftRowSchema.safeParse({
        type: "MONEY_OUT",
        category: "food",
        targetWalletId: WALLET_B,
      }).success,
    ).toBe(false);
  });

  it("requires unique non-empty rowIds up to 5,000 for confirm", () => {
    expect(confirmImportBatchSchema.parse({ rowIds: [ROW_1] })).toEqual({ rowIds: [ROW_1] });
    expect(confirmImportBatchSchema.safeParse({ rowIds: [] }).success).toBe(false);
    expect(confirmImportBatchSchema.safeParse({ rowIds: [ROW_1, ROW_1] }).success).toBe(false);
    expect(() => parseConfirmImportBatch({ rowIds: [] })).toThrowError(
      expect.objectContaining({ code: "EMPTY_SELECTION", statusCode: 422 }),
    );
  });

  it("rejects unknown multipart fields on upload form parsing", async () => {
    const form = new FormData();
    form.set("file", new File(["tanggal,keterangan,nominal\n2026-10-01,Kopi,15000"], "m.csv", { type: "text/csv" }));
    form.set("walletId", WALLET_A);
    form.set("householdId", "11111111-1111-4111-8111-111111111111");

    const request = new Request("http://localhost/api/imports", {
      method: "POST",
      body: form,
    });

    await expect(parseUploadImportForm(request)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 422,
      fieldErrors: { householdId: ["Field tidak dikenal."] },
    });
  });
});
