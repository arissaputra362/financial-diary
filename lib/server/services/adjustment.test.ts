import { beforeEach, describe, expect, it } from "vitest";
import { jakartaDateOnly } from "../jakarta";
import { IdempotencyService } from "./idempotency";
import { AdjustmentService } from "./adjustment";
import { createFakeLedger, createFakeStore, type FakeStore } from "../testing/fakes";
import type { WalletActor, WalletRecord } from "../repositories/ledger";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const OWNER = "33333333-3333-4333-8333-333333333333";
const MEMBER = "44444444-4444-4444-8444-444444444444";
const OTHER = "55555555-5555-4555-8555-555555555555";

const owner: WalletActor = { userId: OWNER, householdId: HOUSEHOLD, role: "OWNER" };
const member: WalletActor = { userId: MEMBER, householdId: HOUSEHOLD, role: "MEMBER" };

function pushWallet(store: FakeStore, overrides: Partial<WalletRecord>): WalletRecord {
  const row: WalletRecord = {
    id: crypto.randomUUID(),
    householdId: HOUSEHOLD,
    createdByUserId: OWNER,
    createdByDisplayName: "Owner",
    scope: "SHARING",
    name: "Dompet",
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
    ...overrides,
  };
  store.wallets.push(row);
  return row;
}

function setup() {
  const store = createFakeStore();
  const { repos, transaction } = createFakeLedger(store);
  const idempotency = new IdempotencyService(transaction);
  const service = new AdjustmentService(repos, transaction, idempotency);
  return { service, repos, store };
}

function today(): string {
  return jakartaDateOnly();
}

describe("AdjustmentService", () => {
  let ctx: ReturnType<typeof setup>;
  let shared: WalletRecord;
  let personal: WalletRecord;

  beforeEach(() => {
    ctx = setup();
    shared = pushWallet(ctx.store, {
      scope: "SHARING",
      name: "Dompet Bersama",
      openingBalanceMinor: 1_000_000,
    });
    personal = pushWallet(ctx.store, {
      scope: "PERSONAL",
      createdByUserId: OWNER,
      name: "Dompet Pribadi",
      openingBalanceMinor: 500_000,
    });
  });

  it("creates MONEY_IN and MONEY_OUT adjustments for multiple wallets in one batch", async () => {
    const result = await ctx.service.create(owner, {
      occurredAt: today(),
      note: "Penyesuaian saldo",
      includeInBudget: false,
      items: [
        { walletId: shared.id, actualBalanceMinor: 1_250_000 },
        { walletId: personal.id, actualBalanceMinor: 450_000 },
      ],
    });
    expect(result.status).toBe(201);
    const body = result.body as {
      batchId: string;
      adjustedCount: number;
      transactions: Array<Record<string, unknown>>;
    };
    expect(body.adjustedCount).toBe(2);
    expect(body.transactions).toHaveLength(2);
    expect(new Set(body.transactions.map((row) => row.adjustmentBatchId))).toEqual(new Set([body.batchId]));

    const sharedTx = ctx.store.transactions.find((row) => row.walletId === shared.id)!;
    expect(sharedTx).toMatchObject({
      type: "MONEY_IN",
      amountMinor: 250_000,
      category: "adjustment",
      source: "ADJUSTMENT",
      adjustmentBatchId: body.batchId,
      excludeFromBudget: true,
      note: "Penyesuaian saldo",
    });
    const personalTx = ctx.store.transactions.find((row) => row.walletId === personal.id)!;
    expect(personalTx).toMatchObject({
      type: "MONEY_OUT",
      amountMinor: 50_000,
      excludeFromBudget: true,
      createdByUserId: OWNER,
    });

    const balances = await ctx.repos.wallet.balances(HOUSEHOLD);
    expect(balances.find((row) => row.walletId === shared.id)?.balanceMinor).toBe(1_250_000);
    expect(balances.find((row) => row.walletId === personal.id)?.balanceMinor).toBe(450_000);
  });

  it("skips zero-diff wallets and rejects a batch where every diff is zero", async () => {
    const skipped = await ctx.service.create(owner, {
      occurredAt: today(),
      includeInBudget: false,
      items: [
        { walletId: shared.id, actualBalanceMinor: 1_000_000 },
        { walletId: personal.id, actualBalanceMinor: 450_000 },
      ],
    });
    expect((skipped.body as { adjustedCount: number }).adjustedCount).toBe(1);
    expect(ctx.store.transactions).toHaveLength(1);

    await expect(
      ctx.service.create(owner, {
        occurredAt: today(),
        includeInBudget: false,
        items: [
          { walletId: shared.id, actualBalanceMinor: 1_000_000 },
          { walletId: personal.id, actualBalanceMinor: 450_000 },
        ],
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: "NO_BALANCE_CHANGE" });
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("applies per-wallet note override and includeInBudget false/true", async () => {
    const override = await ctx.service.create(owner, {
      occurredAt: today(),
      note: "Catatan umum",
      includeInBudget: true,
      items: [
        { walletId: shared.id, actualBalanceMinor: 900_000, note: "Catatan khusus" },
        { walletId: personal.id, actualBalanceMinor: 550_000 },
      ],
    });
    expect(override.status).toBe(201);
    expect(ctx.store.transactions.find((row) => row.walletId === shared.id)?.note).toBe("Catatan khusus");
    expect(ctx.store.transactions.find((row) => row.walletId === personal.id)?.note).toBe("Catatan umum");
    expect(ctx.store.transactions.every((row) => row.excludeFromBudget === false)).toBe(true);
  });

  it("replays the same Idempotency-Key without creating duplicate rows", async () => {
    const input = {
      occurredAt: today(),
      note: "Penyesuaian saldo",
      includeInBudget: false,
      items: [{ walletId: shared.id, actualBalanceMinor: 1_100_000 }],
    };
    const first = await ctx.service.create(owner, input, "adjust-key-1");
    const second = await ctx.service.create(owner, input, "adjust-key-1");
    expect(first.body).toEqual(second.body);
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("guards another member's PERSONAL wallet but allows SHARING wallets", async () => {
    const foreignPersonal = pushWallet(ctx.store, {
      scope: "PERSONAL",
      createdByUserId: OTHER,
      openingBalanceMinor: 200_000,
      name: "Dompet Orang Lain",
    });
    await expect(
      ctx.service.create(member, {
        occurredAt: today(),
        includeInBudget: false,
        items: [{ walletId: foreignPersonal.id, actualBalanceMinor: 300_000 }],
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "ACCESS_DENIED" });

    const sharedByOther = pushWallet(ctx.store, {
      scope: "SHARING",
      createdByUserId: OTHER,
      openingBalanceMinor: 100_000,
      name: "Dompet Bersama Lain",
    });
    const allowed = await ctx.service.create(member, {
      occurredAt: today(),
      includeInBudget: false,
      items: [{ walletId: sharedByOther.id, actualBalanceMinor: 150_000 }],
    });
    expect(allowed.status).toBe(201);
  });

  it("rejects archived wallets and future dates", async () => {
    const archived = pushWallet(ctx.store, {
      scope: "SHARING",
      archivedAt: new Date(),
      openingBalanceMinor: 100_000,
    });
    await expect(
      ctx.service.create(owner, {
        occurredAt: today(),
        includeInBudget: false,
        items: [{ walletId: archived.id, actualBalanceMinor: 200_000 }],
      }),
    ).rejects.toMatchObject({ statusCode: 422, code: "WALLET_UNAVAILABLE" });

    await expect(
      ctx.service.create(owner, {
        occurredAt: "2999-01-01",
        includeInBudget: false,
        items: [{ walletId: shared.id, actualBalanceMinor: 1_100_000 }],
      }),
    ).rejects.toMatchObject({ statusCode: 422 });
  });

  it("undoes the whole batch for its creator and is idempotent", async () => {
    const created = await ctx.service.create(owner, {
      occurredAt: today(),
      includeInBudget: false,
      items: [
        { walletId: shared.id, actualBalanceMinor: 1_100_000 },
        { walletId: personal.id, actualBalanceMinor: 400_000 },
      ],
    });
    const batchId = (created.body as { batchId: string }).batchId;

    const foreignUndo = await ctx.service.undo(member, batchId);
    expect((foreignUndo.body as { undoneCount: number }).undoneCount).toBe(0);
    expect(ctx.store.transactions.every((row) => row.deletedAt === null)).toBe(true);

    const undone = await ctx.service.undo(owner, batchId);
    expect(undone.status).toBe(200);
    expect(undone.body).toEqual({ batchId, undoneCount: 2 });
    expect(ctx.store.transactions.every((row) => row.deletedAt !== null)).toBe(true);
    const balances = await ctx.repos.wallet.balances(HOUSEHOLD);
    expect(balances.find((row) => row.walletId === shared.id)?.balanceMinor).toBe(1_000_000);
    expect(balances.find((row) => row.walletId === personal.id)?.balanceMinor).toBe(500_000);

    const again = await ctx.service.undo(owner, batchId);
    expect(again.body).toEqual({ batchId, undoneCount: 0 });
  });

  it("lists ADJUSTMENT transactions through the activity source filter", async () => {
    await ctx.service.create(owner, {
      occurredAt: today(),
      includeInBudget: false,
      items: [{ walletId: shared.id, actualBalanceMinor: 1_050_000 }],
    });
    const page = await ctx.repos.transaction.listActive(owner, { source: "ADJUSTMENT" });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]?.source).toBe("ADJUSTMENT");
    const otherSources = await ctx.repos.transaction.listActive(owner, { source: "MANUAL" });
    expect(otherSources.rows).toHaveLength(0);
  });
});
