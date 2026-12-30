import { beforeEach, describe, expect, it } from "vitest";
import { BudgetService } from "./budget";
import { DashboardService } from "./dashboard";
import { PeriodService } from "./period";
import { ReportService } from "./report";
import {
  createDashboardFake,
  createDashboardFakeStore,
  fakeTransaction,
  type DashboardFakeStore,
} from "../testing/dashboard-fakes";
import { createReportFake, fakeReportWallet } from "../testing/report-fakes";

const HOUSEHOLD = "11111111-1111-4111-8111-111111111111";
const ACTOR = { userId: "33333333-3333-4333-8333-333333333333", householdId: HOUSEHOLD, role: "OWNER" };
const NOW = new Date("2026-12-15T05:00:00Z");
const SHARED = "w-default";
const PERSONAL = "w-personal";

function setup() {
  const store = createDashboardFakeStore();
  const fake = createDashboardFake(store);
  const periods = new PeriodService();
  const budget = new BudgetService(
    fake.budget,
    fake.personalBudget,
    fake.transaction,
    fake.householdCycle,
    fake.personalCycle,
    periods,
  );
  const dashboard = new DashboardService(
    { transaction: fake.transaction, wallet: fake.wallet },
    fake.goal,
    budget,
    periods,
  );
  const report = new ReportService(createReportFake(store), periods);
  return { store, fake, budget, dashboard, report };
}

function seed(store: DashboardFakeStore) {
  store.wallets.push(
    fakeReportWallet({
      id: SHARED,
      householdId: HOUSEHOLD,
      createdByUserId: "owner-fake",
      scope: "SHARING",
      name: "Dompet Keluarga",
      openingBalanceMinor: 1_000_000,
    }),
    fakeReportWallet({
      id: PERSONAL,
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      scope: "PERSONAL",
      name: "Dompet Pribadi",
      openingBalanceMinor: 500_000,
    }),
  );

  store.transactions.push(
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: SHARED,
      type: "MONEY_OUT",
      amountMinor: 100_000,
      category: "food",
      occurredAt: new Date("2026-12-05T05:00:00Z"),
    }),
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: SHARED,
      type: "MONEY_OUT",
      amountMinor: 50_000,
      category: "adjustment",
      source: "ADJUSTMENT",
      excludeFromBudget: true,
      adjustmentBatchId: "batch-1",
      occurredAt: new Date("2026-12-06T05:00:00Z"),
    }),
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: SHARED,
      type: "MONEY_IN",
      amountMinor: 20_000,
      category: "adjustment",
      source: "ADJUSTMENT",
      excludeFromBudget: true,
      adjustmentBatchId: "batch-1",
      occurredAt: new Date("2026-12-07T05:00:00Z"),
    }),
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: SHARED,
      type: "MONEY_OUT",
      amountMinor: 30_000,
      category: "adjustment",
      source: "ADJUSTMENT",
      excludeFromBudget: false,
      adjustmentBatchId: "batch-2",
      occurredAt: new Date("2026-12-08T05:00:00Z"),
    }),
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: PERSONAL,
      type: "MONEY_OUT",
      amountMinor: 40_000,
      category: "transport",
      occurredAt: new Date("2026-12-09T05:00:00Z"),
    }),
    fakeTransaction({
      householdId: HOUSEHOLD,
      createdByUserId: ACTOR.userId,
      walletId: PERSONAL,
      type: "MONEY_OUT",
      amountMinor: 10_000,
      category: "adjustment",
      source: "ADJUSTMENT",
      excludeFromBudget: true,
      adjustmentBatchId: "batch-3",
      occurredAt: new Date("2026-12-10T05:00:00Z"),
    }),
  );
}

describe("Adjustment budget and spending exclusion", () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(async () => {
    ctx = setup();
    seed(ctx.store);
    await ctx.budget.upsert(ACTOR, HOUSEHOLD, 1_000_000, "SHARED", NOW);
    await ctx.budget.upsert(ACTOR, HOUSEHOLD, 500_000, "PERSONAL", NOW);
  });

  it("excludes excludeFromBudget rows from shared and personal budget spending", async () => {
    const sharedBudget = await ctx.budget.get(HOUSEHOLD, NOW);
    expect(sharedBudget.spentMinor).toBe(130_000);
    expect(sharedBudget.remainingMinor).toBe(870_000);
    const personalBudget = await ctx.budget.getPersonal(ACTOR, NOW);
    expect(personalBudget.spentMinor).toBe(40_000);
    expect(personalBudget.remainingMinor).toBe(460_000);
  });

  it("keeps wallet balances inclusive while dashboard spending excludes them", async () => {
    const dto = await ctx.dashboard.get(ACTOR, { periodDays: 30, now: NOW });
    expect(dto.sharedBalanceMinor).toBe(840_000);
    expect(dto.personalBalanceMinor).toBe(450_000);
    expect(dto.spending.totalOutMinor).toBe(130_000);
    expect(dto.personalSpending.totalOutMinor).toBe(40_000);
  });

  it("excludes budget-excluded rows from monthly reports but keeps closing balance inclusive", async () => {
    const report = await ctx.report.get(ACTOR, { month: "2026-12", scope: "shared" });
    expect(report.moneyOutMinor).toBe(130_000);
    expect(report.moneyInMinor).toBe(0);
    expect(report.closingMinor).toBe(840_000);
    expect(report.expense.totalMinor).toBe(130_000);
    expect(report.expense.categories.find((item) => item.name === "adjustment")?.amountMinor).toBe(30_000);
  });

  it("computes daysSinceLastTransaction from the latest active visible row", async () => {
    const dto = await ctx.dashboard.get(ACTOR, { periodDays: 30, now: NOW });
    expect(dto.daysSinceLastTransaction).toBe(5);
  });

  it("returns null daysSinceLastTransaction when the user has no transactions", async () => {
    const empty = setup();
    const dto = await empty.dashboard.get(ACTOR, { periodDays: 30, now: NOW });
    expect(dto.daysSinceLastTransaction).toBeNull();
  });
});
