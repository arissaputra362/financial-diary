import { beforeEach, describe, expect, it } from "vitest";
import {
  createDashboardFake,
  createDashboardFakeStore,
  DEFAULT_WALLET_ID,
  fakeTransaction,
  type DashboardFakeStore,
} from "../testing/dashboard-fakes";
import type { RecurringBillRecord } from "../repositories/ledger";
import { BudgetService } from "./budget";
import { PeriodService } from "./period";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const OWNER_ID = "33333333-3333-4333-8333-333333333333";
const MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const MEMBER = { userId: MEMBER_ID, role: "MEMBER", householdId: HOUSEHOLD };
const NOW = new Date("2026-10-15T05:00:00Z"); // 15 Oct 2026 12:00 WIB
const PERIOD_START = new Date("2026-10-01T00:00:00.000Z");

function setup(): { service: BudgetService; store: DashboardFakeStore } {
  const store = createDashboardFakeStore();
  const fake = createDashboardFake(store);
  return {
    store,
    service: new BudgetService(
      fake.budget,
      fake.personalBudget,
      fake.transaction,
      fake.householdCycle,
      fake.personalCycle,
      new PeriodService(),
      fake.recurringBill,
    ),
  };
}

function setBudget(store: DashboardFakeStore, amountMinor: number): void {
  store.budgets.push({
    id: "b1",
    householdId: HOUSEHOLD,
    periodStart: PERIOD_START,
    amountMinor,
    createdByUserId: OWNER_ID,
  });
}

function addSharingBill(
  store: DashboardFakeStore,
  overrides: Partial<RecurringBillRecord> = {},
): RecurringBillRecord {
  const now = new Date("2026-10-01T00:00:00Z");
  const bill: RecurringBillRecord = {
    id: crypto.randomUUID(),
    householdId: HOUSEHOLD,
    createdByUserId: OWNER_ID,
    scope: "SHARING",
    name: "Listrik",
    amountMinor: 300_000,
    dueDay: 20,
    category: "bills",
    walletId: DEFAULT_WALLET_ID,
    note: null,
    isActive: true,
    deletedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  store.recurringBills.push(bill);
  return bill;
}

describe("BudgetService.dailyGuidance (Retention Phase 1)", () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it("returns status unset with null guidance numbers when no budget exists", async () => {
    const dto = await ctx.service.get(HOUSEHOLD, NOW);
    expect(dto.dailyGuidance).toMatchObject({
      scope: "SHARED",
      isSet: false,
      status: "unset",
      budgetMinor: null,
      todayRemainingMinor: null,
      dailyStartLimitMinor: null,
      remainingDays: 17,
    });
  });

  it("computes the safe daily limit with 2-decimal rounding", async () => {
    setBudget(ctx.store, 1_700_000);
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 200_000, occurredAt: new Date("2026-10-05T05:00:00Z") }),
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 50_000, occurredAt: new Date("2026-10-15T03:00:00Z") }),
    );
    const g = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(g.status).toBe("safe");
    expect(g.remainingDays).toBe(17);
    expect(g.startOfDayRemainingMinor).toBe(1_500_000);
    expect(g.spentTodayMinor).toBe(50_000);
    expect(g.dailyStartLimitMinor).toBe(88_235.29);
    expect(g.todayRemainingMinor).toBe(38_235.29);
    expect(g.tomorrowEstimateMinor).toBe(90_625);
    expect(g.spentPercent).toBe(15);
    expect(g.todayPercent).toBe(57);
  });

  it("marks warning when monthly spent reaches 80 percent", async () => {
    setBudget(ctx.store, 300_000);
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 240_000, occurredAt: new Date("2026-10-05T05:00:00Z") }),
    );
    const g = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(g.status).toBe("warning");
    expect(g.spentPercent).toBe(80);
  });

  it("marks over_daily when today's spending passes the daily limit", async () => {
    setBudget(ctx.store, 1_700_000);
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 200_000, occurredAt: new Date("2026-10-05T05:00:00Z") }),
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 100_000, occurredAt: new Date("2026-10-15T03:00:00Z") }),
    );
    const g = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(g.status).toBe("over_daily");
    expect(g.todayRemainingMinor).toBe(-11_764.71);
  });

  it("marks over_monthly when the period budget is already exceeded", async () => {
    setBudget(ctx.store, 100_000);
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 150_000, occurredAt: new Date("2026-10-05T05:00:00Z") }),
    );
    const g = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(g.status).toBe("over_monthly");
    expect(g.remainingMinor).toBe(-50_000);
  });

  it("supports FIXED_DAY and END_OF_MONTH custom cycles", async () => {
    ctx.store.householdCycles.set(HOUSEHOLD, {
      mode: "FIXED_DAY",
      day: 10,
      pendingMode: null,
      pendingDay: null,
      pendingEffectiveFrom: null,
    });
    setBudget(ctx.store, 1_000_000);
    const fixed = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(fixed.remainingDays).toBe(26); // 15 Oct .. 9 Nov inclusive

    ctx.store.householdCycles.set(HOUSEHOLD, {
      mode: "END_OF_MONTH",
      day: null,
      pendingMode: null,
      pendingDay: null,
      pendingEffectiveFrom: null,
    });
    const endOfMonth = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(endOfMonth.remainingDays).toBe(16); // 15 Oct .. 30 Oct inclusive
  });

  it("reserves unpaid sharing bills and stays stable after the bill is paid", async () => {
    setBudget(ctx.store, 1_700_000);
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 200_000, occurredAt: new Date("2026-10-05T05:00:00Z") }),
      fakeTransaction({ householdId: HOUSEHOLD, amountMinor: 50_000, occurredAt: new Date("2026-10-15T03:00:00Z") }),
    );
    const bill = addSharingBill(ctx.store, { amountMinor: 300_000, dueDay: 20 });
    const before = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(before.reservedBillsMinor).toBe(300_000);
    expect(before.reservedBillsCount).toBe(1);
    expect(before.dailyStartLimitMinor).toBe(70_588.24);
    expect(before.todayRemainingMinor).toBe(20_588.24);

    const paymentTx = fakeTransaction({
      householdId: HOUSEHOLD,
      amountMinor: 300_000,
      category: "bills",
      occurredAt: new Date("2026-10-15T04:00:00Z"),
    });
    ctx.store.transactions.push(paymentTx);
    ctx.store.recurringBillPayments.push({
      id: "pay-1",
      billId: bill.id,
      householdId: HOUSEHOLD,
      periodStart: PERIOD_START,
      transactionId: paymentTx.id,
      paidByUserId: OWNER_ID,
      paidAt: new Date("2026-10-15T04:00:00Z"),
      undoneAt: null,
    });
    const after = (await ctx.service.get(HOUSEHOLD, NOW)).dailyGuidance;
    expect(after.reservedBillsMinor).toBe(0);
    expect(after.spentTodayMinor).toBe(50_000);
    expect(after.dailyStartLimitMinor).toBe(before.dailyStartLimitMinor);
    expect(after.todayRemainingMinor).toBe(before.todayRemainingMinor);
  });

  it("keeps PERSONAL guidance strictly separate from shared bills and spending", async () => {
    const memberWallet = "wp-member";
    ctx.store.wallets.push({
      id: memberWallet,
      householdId: HOUSEHOLD,
      createdByUserId: MEMBER_ID,
      createdByDisplayName: "Member",
      scope: "PERSONAL",
      name: "Pribadi",
      purpose: null,
      openingBalanceMinor: 0,
      officialInstitutionId: null,
      customInstitutionId: null,
      institution: null,
      archivedAt: null,
      archivedByUserId: null,
      systemKey: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    });
    ctx.store.personalBudgets.push({
      id: "pb-1",
      householdId: HOUSEHOLD,
      userId: MEMBER_ID,
      periodStart: PERIOD_START,
      amountMinor: 500_000,
      createdByUserId: MEMBER_ID,
    });
    addSharingBill(ctx.store, { amountMinor: 300_000 });
    ctx.store.recurringBills.push({
      id: "personal-bill",
      householdId: HOUSEHOLD,
      createdByUserId: MEMBER_ID,
      scope: "PERSONAL",
      name: "Paket data",
      amountMinor: 65_000,
      dueDay: 18,
      category: "bills",
      walletId: memberWallet,
      note: null,
      isActive: true,
      deletedAt: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
    });
    ctx.store.transactions.push(
      fakeTransaction({ householdId: HOUSEHOLD, walletId: memberWallet, amountMinor: 20_000, occurredAt: new Date("2026-10-15T03:00:00Z") }),
      fakeTransaction({ householdId: HOUSEHOLD, walletId: DEFAULT_WALLET_ID, amountMinor: 999_000, occurredAt: new Date("2026-10-15T03:00:00Z") }),
    );
    const personal = (await ctx.service.getPersonal(MEMBER, NOW)).dailyGuidance;
    expect(personal.scope).toBe("PERSONAL");
    expect(personal.spentTodayMinor).toBe(20_000);
    expect(personal.reservedBillsMinor).toBe(65_000);
    expect(personal.reservedBillsCount).toBe(1);
  });
});
