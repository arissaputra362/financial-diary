import { beforeEach, describe, expect, it } from "vitest";
import { dateOnlyToNoonJakarta, jakartaDateOnly } from "../jakarta";
import { IdempotencyService } from "./idempotency";
import { TransactionService } from "./transaction";
import { createFakeLedger, createFakeStore, type FakeStore } from "../testing/fakes";
import type { LedgerRepositories } from "../repositories/ledger";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const USER = "33333333-3333-4333-8333-333333333333";
const RECEIPT = "44444444-4444-4444-8444-444444444444";
const WALLET = "66666666-6666-4666-8666-666666666666";
const WALLET_B = "77777777-7777-4777-8777-777777777777";
const actor = { userId: USER, householdId: HOUSEHOLD, role: "OWNER" };

const baseInput = {
  type: "MONEY_OUT" as const,
  amountMinor: 25_000,
  category: "food" as const,
  occurredAt: jakartaDateOnly(),
  walletId: WALLET,
};

function seedWallet(store: FakeStore, id: string): void {
  store.wallets.push({
    id,
    householdId: HOUSEHOLD,
    createdByUserId: USER,
    createdByDisplayName: "Ana",
    scope: "SHARING",
    name: `Dompet ${id.slice(0, 4)}`,
    purpose: null,
    openingBalanceMinor: 0,
    officialInstitutionId: null,
    customInstitutionId: null,
    institution: null,
    archivedAt: null,
    archivedByUserId: null,
    systemKey: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

function tomorrow(): string {
  return jakartaDateOnly(new Date(Date.now() + 24 * 60 * 60 * 1000));
}

function setup(): { service: TransactionService; repos: LedgerRepositories; store: FakeStore } {
  const store = createFakeStore();
  seedWallet(store, WALLET);
  seedWallet(store, WALLET_B);
  const { repos, transaction } = createFakeLedger(store);
  const service = new TransactionService(repos, transaction, new IdempotencyService(transaction));
  return { service, repos, store };
}

describe("TransactionService", () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
  });

  it("rejects amount 0, negative, and above int32 max (AC-F3-1)", async () => {
    await expect(ctx.service.createManual(actor, { ...baseInput, amountMinor: 0 })).rejects.toMatchObject({
      statusCode: 422,
    });
    await expect(ctx.service.createManual(actor, { ...baseInput, amountMinor: -5 })).rejects.toMatchObject({
      statusCode: 422,
    });
    await expect(
      ctx.service.createManual(actor, { ...baseInput, amountMinor: 2_147_483_648 }),
    ).rejects.toMatchObject({ code: "AMOUNT_OUT_OF_RANGE", statusCode: 422 });
  });

  it("rejects occurred_at in the future on the Jakarta calendar (AC-F3-1)", async () => {
    await expect(
      ctx.service.createManual(actor, { ...baseInput, occurredAt: tomorrow() }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("enforces category per type (A-09)", async () => {
    await expect(
      ctx.service.createManual(actor, { ...baseInput, type: "MONEY_IN", category: "food" }),
    ).rejects.toMatchObject({ statusCode: 422 });
    await expect(
      ctx.service.createManual(actor, { ...baseInput, type: "MONEY_OUT", category: "income" }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("stores integer minor with the Minor DTO suffix (AC-F3-2)", async () => {
    const result = await ctx.service.createManual(actor, baseInput);
    expect(result.status).toBe(201);
    const body = result.body as { transactions: Array<Record<string, unknown>> };
    expect(body.transactions[0]?.amountMinor).toBe(25_000);
    expect(body.transactions[0]).not.toHaveProperty("amount");
    expect(body.transactions[0]?.currencyCode).toBe("IDR");
  });

  it("creates exactly two transfer legs with one shared transfer_group_id (AC-F3-3)", async () => {
    const result = await ctx.service.createManual(actor, {
      type: "TRANSFER",
      amountMinor: 100_000,
      occurredAt: jakartaDateOnly(),
      fromWalletId: WALLET,
      toWalletId: WALLET_B,
    });
    expect(result.status).toBe(201);
    const body = result.body as { transactions: Array<{ id: string; type: string; transferGroupId: string | null }> };
    expect(body.transactions).toHaveLength(2);
    expect(body.transactions[0]?.type).toBe("MONEY_OUT");
    expect(body.transactions[1]?.type).toBe("MONEY_IN");
    expect(body.transactions[0]?.transferGroupId).toBe(body.transactions[1]?.transferGroupId);
    expect(ctx.store.transactions).toHaveLength(2);
  });

  it("converts date-only D to occurred_at 12:00 Asia/Jakarta (AC-F3-4, D-14)", async () => {
    const result = await ctx.service.createManual(actor, baseInput);
    const row = ctx.store.transactions[0];
    expect(row?.occurredAt.getTime()).toBe(dateOnlyToNoonJakarta(baseInput.occurredAt).getTime());
    const body = result.body as { transactions: Array<{ occurredAt: string }> };
    expect(body.transactions[0]?.occurredAt).toBe(row?.occurredAt.toISOString());
  });

  it("creates an OCR-sourced transaction only with a household receipt (AC-F3-4)", async () => {
    ctx.store.receipts.push({
      id: RECEIPT,
      householdId: HOUSEHOLD,
      uploadedByUserId: USER,
      contentSha256: "a".repeat(64),
      mimeType: "image/jpeg",
      sizeBytes: 100,
      storageKey: "receipts/x",
    });
    const result = await ctx.service.createFromOcr(actor, {
      ...baseInput,
      source: "OCR",
      receiptId: RECEIPT,
    });
    const row = ctx.store.transactions[0];
    expect(row?.source).toBe("OCR");
    expect(row?.receiptId).toBe(RECEIPT);
    expect(result.status).toBe(201);

    await expect(
      ctx.service.createFromOcr(actor, { ...baseInput, source: "OCR", receiptId: "55555555-5555-4555-8555-555555555555" }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  const seedReceipt = () => {
    ctx.store.receipts.push({
      id: RECEIPT,
      householdId: HOUSEHOLD,
      uploadedByUserId: USER,
      contentSha256: "b".repeat(64),
      mimeType: "image/jpeg",
      sizeBytes: 100,
      storageKey: "receipts/transfer",
    });
  };

  const ocrTransferInput = (overrides: Record<string, unknown> = {}) => ({
    type: "TRANSFER" as const,
    amountMinor: 10_000,
    occurredAt: jakartaDateOnly(),
    fromWalletId: WALLET,
    toWalletId: WALLET_B,
    source: "OCR" as const,
    receiptId: RECEIPT,
    ...overrides,
  });

  it("creates an OCR transfer with the receipt on the outgoing leg only", async () => {
    seedReceipt();
    const result = await ctx.service.createFromOcr(actor, ocrTransferInput());
    expect(result.status).toBe(201);
    const rows = (result.body as { transactions: Array<Record<string, unknown>> }).transactions;
    expect(rows).toHaveLength(2);
    const out = rows.find((row) => row.type === "MONEY_OUT")!;
    const inn = rows.find((row) => row.type === "MONEY_IN")!;
    expect(out.receiptId).toBe(RECEIPT);
    expect(inn.receiptId).toBeNull();
    expect(out.source).toBe("OCR");
    expect(inn.source).toBe("OCR");
    expect(out.category).toBeNull();
    expect(inn.category).toBeNull();
    expect(out.transferGroupId).toBe(inn.transferGroupId);
    expect(out.transferCounterpartWallet).toMatchObject({ id: WALLET_B });
    expect(inn.transferCounterpartWallet).toMatchObject({ id: WALLET });
    expect(ctx.store.transactions).toHaveLength(2);
  });

  it("rejects an OCR transfer without receiptId (422)", async () => {
    await expect(
      ctx.service.createFromOcr(actor, ocrTransferInput({ receiptId: undefined })),
    ).rejects.toMatchObject({ statusCode: 422, fieldErrors: { receiptId: ["Struk tidak ditemukan."] } });
    expect(ctx.store.transactions).toHaveLength(0);
  });

  it("rejects an OCR transfer whose receipt is not found (404)", async () => {
    await expect(
      ctx.service.createFromOcr(
        actor,
        ocrTransferInput({ receiptId: "55555555-5555-4555-8555-555555555555" }),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(ctx.store.transactions).toHaveLength(0);
  });

  it("rejects an OCR transfer to the same wallet (422)", async () => {
    seedReceipt();
    await expect(
      ctx.service.createFromOcr(actor, ocrTransferInput({ toWalletId: WALLET })),
    ).rejects.toMatchObject({
      statusCode: 422,
      fieldErrors: { toWalletId: ["Dompet asal dan tujuan harus berbeda."] },
    });
    expect(ctx.store.transactions).toHaveLength(0);
  });

  it("replays the committed response for the same idempotency key + payload (AC-F3-8)", async () => {
    const first = await ctx.service.createManual(actor, baseInput, "key-aaaaaaaa");
    const second = await ctx.service.createManual(actor, baseInput, "key-aaaaaaaa");
    expect(second).toEqual(first);
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("returns IDEMPOTENCY_CONFLICT for the same key with a different payload (AC-F3-8)", async () => {
    await ctx.service.createManual(actor, baseInput, "key-bbbbbbbb");
    await expect(
      ctx.service.createManual(actor, { ...baseInput, amountMinor: 99_000 }, "key-bbbbbbbb"),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT", statusCode: 409 });
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("executes normally without a key: no claim, no replay (AC-F3-8)", async () => {
    const first = await ctx.service.createManual(actor, baseInput);
    const second = await ctx.service.createManual(actor, baseInput);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    /* Two distinct rows: a keyless retry is a new mutation, not a replay. */
    expect(ctx.store.transactions).toHaveLength(2);
    expect(ctx.store.transactions[0]?.id).not.toBe(ctx.store.transactions[1]?.id);
    expect(ctx.store.idempotency.size).toBe(0);
  });

  it("lists active rows only and supports soft delete + restore (A-17)", async () => {
    await ctx.service.createManual(actor, baseInput);
    await ctx.service.softDelete(actor, ctx.store.transactions[0]!.id, USER);

    const active = await ctx.service.list(actor, {});
    expect((active.body as { rows: unknown[] }).rows).toHaveLength(0);
    const trash = await ctx.service.listTrash(actor);
    expect((trash.body as { rows: unknown[] }).rows).toHaveLength(1);

    await ctx.service.restore(actor, ctx.store.transactions[0]!.id);
    const restored = await ctx.service.list(actor, {});
    expect((restored.body as { rows: unknown[] }).rows).toHaveLength(1);
  });

  it("reports a second soft delete as alreadyDeleted but still 200 (A-17)", async () => {
    await ctx.service.createManual(actor, baseInput);
    const id = ctx.store.transactions[0]!.id;
    await ctx.service.softDelete(actor, id, USER);
    const second = await ctx.service.softDelete(actor, id, USER);
    expect(second.status).toBe(200);
    expect((second.body as { alreadyDeleted: boolean }).alreadyDeleted).toBe(true);
  });

  it("returns 404 for cross-household ids without revealing existence (ADR-006)", async () => {
    await expect(
      ctx.service.softDelete(
        { ...actor, householdId: "22222222-2222-4222-8222-222222222222" },
        ctx.store.transactions[0]?.id ?? "x",
        USER,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});
describe("TransactionService edit conversions", () => {
  let ctx: ReturnType<typeof setup>;
  const pastDate = "2026-01-15";

  beforeEach(() => {
    ctx = setup();
  });

  const transferInput = (overrides: Record<string, unknown> = {}) => ({
    type: "TRANSFER" as const,
    amountMinor: 50_000,
    occurredAt: jakartaDateOnly(),
    fromWalletId: WALLET,
    toWalletId: WALLET_B,
    ...overrides,
  });

  const netOfWallet = (walletId: string) =>
    ctx.store.transactions
      .filter((row) => row.walletId === walletId && row.deletedAt === null)
      .reduce((total, row) => total + (row.type === "MONEY_IN" ? row.amountMinor : -row.amountMinor), 0);

  const rowsOf = (result: { body: unknown }) =>
    (result.body as { transactions: Array<Record<string, unknown> & { wallet: { id: string } | null; transferCounterpartWallet?: { id: string } | null }> }).transactions;

  it("converts MONEY_OUT to TRANSFER while keeping the original row id and source", async () => {
    const created = await ctx.service.createManual(actor, baseInput);
    const originalId = rowsOf(created)[0]!.id as string;

    const result = await ctx.service.update(
      actor,
      originalId,
      transferInput({ amountMinor: 50_000, note: "pindah dana" }),
    );
    expect(result.status).toBe(200);
    const rows = rowsOf(result);
    expect(rows).toHaveLength(2);
    const out = rows.find((row) => row.type === "MONEY_OUT")!;
    const inn = rows.find((row) => row.type === "MONEY_IN")!;
    expect(out.id).toBe(originalId);
    expect(out.wallet?.id).toBe(WALLET);
    expect(inn.wallet?.id).toBe(WALLET_B);
    expect(out.transferGroupId).not.toBeNull();
    expect(out.transferGroupId).toBe(inn.transferGroupId);
    expect(out.source).toBe("MANUAL");
    expect(out.category).toBeNull();
    expect(out.note).toBe("pindah dana");
    expect(out.transferCounterpartWallet?.id).toBe(WALLET_B);
    expect(inn.transferCounterpartWallet?.id).toBe(WALLET);
    expect(ctx.store.transactions).toHaveLength(2);
    expect(netOfWallet(WALLET)).toBe(-50_000);
    expect(netOfWallet(WALLET_B)).toBe(50_000);
  });

  it("converts MONEY_IN to TRANSFER keeping the original row as the incoming leg", async () => {
    const created = await ctx.service.createManual(actor, {
      ...baseInput,
      type: "MONEY_IN",
      category: "income",
      walletId: WALLET_B,
    });
    const originalId = rowsOf(created)[0]!.id as string;

    const result = await ctx.service.update(
      actor,
      originalId,
      transferInput({ amountMinor: 40_000, fromWalletId: WALLET, toWalletId: WALLET_B }),
    );
    const rows = rowsOf(result);
    expect(rows).toHaveLength(2);
    const inn = rows.find((row) => row.type === "MONEY_IN")!;
    const out = rows.find((row) => row.type === "MONEY_OUT")!;
    expect(inn.id).toBe(originalId);
    expect(inn.wallet?.id).toBe(WALLET_B);
    expect(out.wallet?.id).toBe(WALLET);
    expect(out.id).not.toBe(originalId);
    expect(netOfWallet(WALLET)).toBe(-40_000);
    expect(netOfWallet(WALLET_B)).toBe(40_000);
  });

  it("keeps receiptId on the original row and copies source to the new transfer leg", async () => {
    const row = await ctx.repos.transaction.create({
      householdId: HOUSEHOLD,
      createdByUserId: USER,
      type: "MONEY_OUT",
      amountMinor: 30_000,
      category: "food",
      occurredAt: dateOnlyToNoonJakarta(jakartaDateOnly()),
      source: "OCR",
      receiptId: RECEIPT,
      walletId: WALLET,
    });

    const result = await ctx.service.update(actor, row.id, transferInput({ amountMinor: 30_000 }));
    const original = ctx.store.transactions.find((item) => item.id === row.id)!;
    const counterpart = ctx.store.transactions.find((item) => item.id !== row.id)!;
    expect(original.receiptId).toBe(RECEIPT);
    expect(original.source).toBe("OCR");
    expect(original.type).toBe("MONEY_OUT");
    expect(counterpart.source).toBe("OCR");
    expect(counterpart.receiptId).toBeNull();
    expect(rowsOf(result)).toHaveLength(2);
  });

  it("edits TRANSFER to TRANSFER across both legs and wallet pair", async () => {
    const created = await ctx.service.createManual(actor, transferInput());
    const before = rowsOf(created);
    const outId = before.find((row) => row.type === "MONEY_OUT")!.id as string;
    const inId = before.find((row) => row.type === "MONEY_IN")!.id as string;
    const groupId = before[0]!.transferGroupId;
    const outLeg = ctx.store.transactions.find((row) => row.id === outId)!;

    const result = await ctx.service.update(actor, outId, {
      type: "TRANSFER",
      amountMinor: 75_000,
      occurredAt: pastDate,
      fromWalletId: WALLET_B,
      toWalletId: WALLET,
      merchant: "Bank",
      note: "dibalik",
    });
    const rows = rowsOf(result);
    expect(rows).toHaveLength(2);
    const out = rows.find((row) => row.type === "MONEY_OUT")!;
    const inn = rows.find((row) => row.type === "MONEY_IN")!;
    expect(out.id).toBe(outId);
    expect(inn.id).toBe(inId);
    expect(out.wallet?.id).toBe(WALLET_B);
    expect(inn.wallet?.id).toBe(WALLET);
    expect(out.transferGroupId).toBe(groupId);
    expect(inn.transferGroupId).toBe(groupId);
    expect(out.amountMinor).toBe(75_000);
    expect(inn.amountMinor).toBe(75_000);
    expect(out.note).toBe("dibalik");
    expect(out.transferCounterpartWallet?.id).toBe(WALLET);
    expect(outLeg.occurredAt.getTime()).toBe(dateOnlyToNoonJakarta(pastDate).getTime());
    expect(ctx.store.transactions).toHaveLength(2);
  });

  it("converts TRANSFER to MONEY_OUT and removes the counterpart leg", async () => {
    const created = await ctx.service.createManual(actor, transferInput());
    const outId = rowsOf(created).find((row) => row.type === "MONEY_OUT")!.id as string;

    const result = await ctx.service.update(actor, outId, {
      type: "MONEY_OUT",
      amountMinor: 60_000,
      category: "food",
      occurredAt: pastDate,
      walletId: WALLET,
      note: "kembali",
    });
    const rows = rowsOf(result);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(outId);
    expect(rows[0]!.type).toBe("MONEY_OUT");
    expect(rows[0]!.category).toBe("food");
    expect(rows[0]!.transferGroupId).toBeNull();
    expect(rows[0]!.transferCounterpartWallet).toBeNull();
    expect(rows[0]!.wallet?.id).toBe(WALLET);
    expect(ctx.store.transactions).toHaveLength(1);
    expect(netOfWallet(WALLET)).toBe(-60_000);
    expect(netOfWallet(WALLET_B)).toBe(0);
  });

  it("converts TRANSFER to MONEY_IN, preferring the leg that holds receipt/import attachment", async () => {
    const created = await ctx.service.createManual(actor, transferInput());
    const rows = rowsOf(created);
    const outId = rows.find((row) => row.type === "MONEY_OUT")!.id as string;
    const inLeg = ctx.store.transactions.find((row) => row.id === rows.find((item) => item.type === "MONEY_IN")!.id)!;
    inLeg.receiptId = RECEIPT;
    inLeg.importBatchId = "88888888-8888-4888-8888-888888888888";

    const result = await ctx.service.update(actor, outId, {
      type: "MONEY_IN",
      amountMinor: 45_000,
      category: "income",
      occurredAt: jakartaDateOnly(),
      walletId: WALLET,
    });
    const updatedRows = rowsOf(result);
    expect(updatedRows).toHaveLength(1);
    expect(updatedRows[0]!.id).toBe(inLeg.id);
    expect(updatedRows[0]!.type).toBe("MONEY_IN");
    expect(updatedRows[0]!.category).toBe("income");
    expect(updatedRows[0]!.transferGroupId).toBeNull();
    expect(updatedRows[0]!.wallet?.id).toBe(WALLET);
    expect(ctx.store.transactions).toHaveLength(1);
    expect(ctx.store.transactions[0]?.id).toBe(inLeg.id);
    expect(ctx.store.transactions[0]?.receiptId).toBe(RECEIPT);
    expect(netOfWallet(WALLET)).toBe(45_000);
    expect(netOfWallet(WALLET_B)).toBe(0);
  });

  it("rejects ADJUSTMENT edits with 422 even though it has a wallet", async () => {
    const row = await ctx.repos.transaction.create({
      householdId: HOUSEHOLD,
      createdByUserId: USER,
      type: "MONEY_OUT",
      amountMinor: 10_000,
      category: "other",
      occurredAt: dateOnlyToNoonJakarta(jakartaDateOnly()),
      source: "ADJUSTMENT",
      adjustmentBatchId: "99999999-9999-4999-8999-999999999999",
      walletId: WALLET,
    });
    await expect(ctx.service.update(actor, row.id, baseInput)).rejects.toMatchObject({
      statusCode: 422,
      fieldErrors: { type: ["Penyesuaian saldo tidak bisa diedit."] },
    });
  });

  it("rejects a future date and a same-wallet transfer on edit with 422", async () => {
    const created = await ctx.service.createManual(actor, baseInput);
    const id = rowsOf(created)[0]!.id as string;
    await expect(
      ctx.service.update(actor, id, { ...baseInput, occurredAt: tomorrow() }),
    ).rejects.toMatchObject({ statusCode: 422, fieldErrors: { occurredAt: ["Tanggal tidak boleh di masa depan."] } });
    await expect(
      ctx.service.update(actor, id, transferInput({ fromWalletId: WALLET, toWalletId: WALLET })),
    ).rejects.toMatchObject({
      statusCode: 422,
      fieldErrors: { toWalletId: ["Dompet asal dan tujuan harus berbeda."] },
    });
  });

  it("rejects choosing an archived wallet as the new wallet on edit (422)", async () => {
    ctx.store.wallets.find((wallet) => wallet.id === WALLET_B)!.archivedAt = new Date();
    const created = await ctx.service.createManual(actor, baseInput);
    const id = rowsOf(created)[0]!.id as string;
    await expect(
      ctx.service.update(actor, id, { ...baseInput, walletId: WALLET_B }),
    ).rejects.toMatchObject({ statusCode: 422, code: "WALLET_UNAVAILABLE" });
  });

  it("attaches the counterpart wallet on visible transfer legs", async () => {
    await ctx.service.createManual(actor, transferInput());
    const listed = await ctx.service.list(actor, {});
    const rows = (listed.body as { rows: Array<{ type: string; transferCounterpartWallet: { id: string } | null }> }).rows;
    expect(rows).toHaveLength(2);
    const out = rows.find((row) => row.type === "MONEY_OUT")!;
    const inn = rows.find((row) => row.type === "MONEY_IN")!;
    expect(out.transferCounterpartWallet?.id).toBe(WALLET_B);
    expect(inn.transferCounterpartWallet?.id).toBe(WALLET);
  });
});
