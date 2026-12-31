import { beforeEach, describe, expect, it } from "vitest";
import { createFakeLedger, createFakeStore, type FakeStore } from "../testing/fakes";
import type {
  BudgetCycleRepository,
  BudgetCycleSettingsRecord,
  LedgerRepositories,
  PersonalBudgetCycleRepository,
} from "../repositories/ledger";
import { IdempotencyService } from "./idempotency";
import { PeriodService } from "./period";
import { RecurringBillService } from "./bills";
import { TransactionService } from "./transaction";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const OWNER = { userId: OWNER_ID, householdId: HOUSEHOLD, role: "OWNER" };
const MEMBER = { userId: MEMBER_ID, householdId: HOUSEHOLD, role: "MEMBER" };
const W_SHARED = "66666666-6666-4666-8666-666666666666";
const W_OWNER = "77777777-7777-4777-8777-777777777777";
const W_MEMBER = "88888888-8888-4888-8888-888888888888";
const NOW = new Date("2026-10-15T05:00:00Z"); // 15 Oct 2026 12:00 WIB

function seedWallet(store: FakeStore, id: string, owner: string, scope: "SHARING" | "PERSONAL") {
  store.wallets.push({
    id,
    householdId: HOUSEHOLD,
    createdByUserId: owner,
    createdByDisplayName: owner === OWNER_ID ? "Owner" : "Member",
    scope,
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

function setup(): {
  service: RecurringBillService;
  repos: LedgerRepositories;
  store: FakeStore;
} {
  const store = createFakeStore();
  seedWallet(store, W_SHARED, OWNER_ID, "SHARING");
  seedWallet(store, W_OWNER, OWNER_ID, "PERSONAL");
  seedWallet(store, W_MEMBER, MEMBER_ID, "PERSONAL");
  const { repos, transaction } = createFakeLedger(store);
  let householdSettings: BudgetCycleSettingsRecord | null = null;
  const householdCycles: BudgetCycleRepository = {
    async findHousehold() {
      return householdSettings;
    },
    async updateHousehold(_id, input) {
      householdSettings = { ...input };
    },
  };
  const personalCycles: PersonalBudgetCycleRepository = {
    async findByUser() {
      return null;
    },
    async updateUser() {
      return undefined;
    },
  };
  const service = new RecurringBillService(
    repos,
    transaction,
    new IdempotencyService(transaction),
    new PeriodService(),
    householdCycles,
    personalCycles,
  );
  return { service, repos, store };
}

const sharedBillInput = {
  scope: "SHARED" as const,
  name: "Wi-Fi Biznet",
  amountMinor: 375_000,
  dueDay: 20,
  category: "bills" as const,
  walletId: W_SHARED,
};

describe("RecurringBillService", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("lets OWNER create a SHARED bill and blocks MEMBER from managing it", async () => {
    const bill = await ctx.service.create(OWNER, sharedBillInput);
    expect(bill).toMatchObject({ scope: "SHARING", name: "Wi-Fi Biznet", dueDay: 20 });
    await expect(ctx.service.create(MEMBER, sharedBillInput)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      ctx.service.update(MEMBER, bill.id, { name: "Ubah" }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(ctx.service.remove(MEMBER, bill.id)).rejects.toMatchObject({ statusCode: 403 });
    const updated = await ctx.service.update(OWNER, bill.id, { amountMinor: 400_000 });
    expect(updated.amountMinor).toBe(400_000);
  });

  it("validates the wallet scope for PERSONAL and SHARED bills", async () => {
    await expect(
      ctx.service.create(MEMBER, {
        scope: "PERSONAL",
        name: "Paket data",
        amountMinor: 65_000,
        dueDay: 4,
        category: "bills",
        walletId: W_OWNER,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      ctx.service.create(MEMBER, {
        scope: "PERSONAL",
        name: "Paket data",
        amountMinor: 65_000,
        dueDay: 4,
        category: "bills",
        walletId: W_SHARED,
      }),
    ).rejects.toMatchObject({ statusCode: 422 });
    const personal = await ctx.service.create(MEMBER, {
      scope: "PERSONAL",
      name: "Paket data",
      amountMinor: 65_000,
      dueDay: 4,
      category: "bills",
      walletId: W_MEMBER,
    });
    expect(personal.scope).toBe("PERSONAL");
    expect(await ctx.service.list(OWNER)).toEqual([]);
  });

  it("pays once per period, allows undo, and prevents double-pay", async () => {
    const bill = await ctx.service.create(OWNER, sharedBillInput);
    const paid = await ctx.service.pay(MEMBER, bill.id, undefined, NOW);
    expect(paid.status).toBe(201);
    const body = paid.body as { bill: { paidThisPeriod: boolean }; transaction: { id: string; amountMinor: number } };
    expect(body.bill.paidThisPeriod).toBe(true);
    expect(body.transaction.amountMinor).toBe(375_000);
    expect(ctx.store.transactions).toHaveLength(1);

    await expect(ctx.service.pay(MEMBER, bill.id, undefined, NOW)).rejects.toMatchObject({
      statusCode: 409,
      code: "BILL_ALREADY_PAID",
    });
    expect(ctx.store.transactions).toHaveLength(1);

    const undone = await ctx.service.undoPay(MEMBER, bill.id, NOW);
    expect(undone.bill.paidThisPeriod).toBe(false);
    expect(ctx.store.transactions[0]?.deletedAt).not.toBeNull();
    expect(ctx.store.recurringBillPayments[0]?.undoneAt).not.toBeNull();

    const again = await ctx.service.pay(MEMBER, bill.id, undefined, NOW);
    expect(again.status).toBe(201);
    expect(ctx.store.recurringBillPayments).toHaveLength(2);
  });

  it("replays the same idempotency key without creating a second payment", async () => {
    const bill = await ctx.service.create(OWNER, sharedBillInput);
    const first = await ctx.service.pay(OWNER, bill.id, "key-pay-bill-1", NOW);
    const second = await ctx.service.pay(OWNER, bill.id, "key-pay-bill-1", NOW);
    expect((first.body as { transaction: { id: string } }).transaction.id).toBe(
      (second.body as { transaction: { id: string } }).transaction.id,
    );
    expect(ctx.store.transactions).toHaveLength(1);
  });

  it("lists only bills due within 7 days and excludes paid or deleted ones", async () => {
    const dueSoon = await ctx.service.create(OWNER, { ...sharedBillInput, name: "Listrik", dueDay: 20 });
    await ctx.service.create(OWNER, { ...sharedBillInput, name: "Akhir bulan", dueDay: 28 });
    const personalDue = await ctx.service.create(MEMBER, {
      scope: "PERSONAL",
      name: "Paket data",
      amountMinor: 65_000,
      dueDay: 18,
      category: "bills",
      walletId: W_MEMBER,
    });
    const memberUpcoming = await ctx.service.listUpcoming(MEMBER, NOW);
    expect(memberUpcoming.map((item) => item.id).sort()).toEqual([dueSoon.id, personalDue.id].sort());
    expect(memberUpcoming.find((item) => item.id === dueSoon.id)?.daysUntilDue).toBe(5);

    await ctx.service.pay(MEMBER, dueSoon.id, undefined, NOW);
    const afterPay = await ctx.service.listUpcoming(MEMBER, NOW);
    expect(afterPay.map((item) => item.id)).toEqual([personalDue.id]);

    await ctx.service.remove(OWNER, dueSoon.id);
    expect((await ctx.service.list(OWNER, "shared")).find((bill) => bill.id === dueSoon.id)).toBeUndefined();
  });

  it("trashing the payment transaction also reopens the bill for the same period", async () => {
    const bill = await ctx.service.create(OWNER, sharedBillInput);
    const paid = await ctx.service.pay(MEMBER, bill.id, undefined, NOW);
    const transactionId = (paid.body as { transaction: { id: string } }).transaction.id;
    const transactions = new TransactionService(
      ctx.repos,
      (fn) => fn(ctx.repos),
      new IdempotencyService((fn) => fn(ctx.repos)),
    );
    await transactions.softDelete(MEMBER, transactionId, MEMBER_ID);
    const storedPayment = ctx.store.recurringBillPayments[0];
    expect(storedPayment?.undoneAt).not.toBeNull();
    expect(ctx.store.transactions[0]?.deletedAt).not.toBeNull();
    const reopened = await ctx.service.list(OWNER, "shared");
    expect(reopened[0]?.paidThisPeriod).toBe(false);
    const upcoming = await ctx.service.listUpcoming(OWNER, NOW);
    expect(upcoming.map((item) => item.id)).toContain(bill.id);
  });

  it("soft-deletes a PERSONAL bill only for its owner", async () => {
    const personal = await ctx.service.create(MEMBER, {
      scope: "PERSONAL",
      name: "Paket data",
      amountMinor: 65_000,
      dueDay: 4,
      category: "bills",
      walletId: W_MEMBER,
    });
    await expect(ctx.service.remove(OWNER, personal.id)).rejects.toMatchObject({ statusCode: 404 });
    await ctx.service.remove(MEMBER, personal.id);
    expect(await ctx.service.list(MEMBER, "personal")).toEqual([]);
  });
});
