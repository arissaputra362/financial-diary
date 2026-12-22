import { describe, expect, it } from "vitest";
import { buildIntelligence, mergeIntelligence } from "./report-intelligence";
import type { ReportPeriod } from "../repositories/reports";

function period(start: string, end: string): ReportPeriod {
  return {
    start: new Date(`${start}T00:00:00+07:00`),
    end: new Date(`${end}T23:59:59.999+07:00`),
    periodStartDateOnly: start,
    periodEndDateOnly: end,
  };
}

const HISTORY = ["2026-09", "2026-10", "2026-11"];

function historyRows(income: number, expense: number) {
  return HISTORY.flatMap((month) => [
    { month, type: "MONEY_IN" as const, category: "income", amountMinor: income, count: 1 },
    { month, type: "MONEY_OUT" as const, category: "food", amountMinor: expense, count: 1 },
  ]);
}

function build(overrides: Partial<Parameters<typeof buildIntelligence>[0]> = {}) {
  return buildIntelligence({
    scope: "SHARED",
    period: period("2026-12-01", "2026-12-31"),
    today: "2026-12-20",
    historyMonths: HISTORY,
    currentCategories: [
      { type: "MONEY_OUT", category: "food", amountMinor: 4_000_000, count: 8 },
      { type: "MONEY_OUT", category: "other", amountMinor: 2_000_000, count: 3 },
    ],
    previousCategories: [
      { type: "MONEY_OUT", category: "food", amountMinor: 3_000_000, count: 7 },
      { type: "MONEY_OUT", category: "other", amountMinor: 500_000, count: 1 },
    ],
    historyCategories: historyRows(10_000_000, 5_000_000),
    recurringRows: [
      { label: "Internet Rumah", month: "2026-10", amountMinor: 365_000 },
      { label: "Internet Rumah", month: "2026-11", amountMinor: 365_000 },
      { label: "Sekali Ini", month: "2026-11", amountMinor: 90_000 },
    ],
    moneyInMinor: 12_000_000,
    moneyOutMinor: 6_000_000,
    closingMinor: 30_000_000,
    budget: { amountMinor: 9_000_000, spentMinor: 6_000_000, comparable: true },
    previous: { hasData: true, moneyInMinor: 11_000_000, moneyOutMinor: 4_000_000 },
    ...overrides,
  });
}

describe("buildIntelligence", () => {
  it("derives surplus, runway, emergency target and installment from complete history", () => {
    const result = build();

    expect(result.cashflow).toMatchObject({
      incomeMinor: 12_000_000,
      expenseMinor: 6_000_000,
      surplusMinor: 6_000_000,
      savingsRatio: 50,
    });
    expect(result.cashflow.previous).toMatchObject({
      available: true,
      surplusMinor: 7_000_000,
    });
    expect(result.safety.historyComplete).toBe(true);
    expect(result.safety.basisSource).toBe("history_3m");
    expect(result.safety.basisMonths).toBe(3);
    expect(result.safety.baselineExpenseMinor).toBe(5_000_000);
    expect(result.safety.avg3mExpenseMinor).toBe(5_000_000);
    expect(result.safety.runwayMonths).toBe(6);
    expect(result.safety.emergency).toMatchObject({
      available: true,
      multiplier: 6,
      targetMinor: 30_000_000,
      coveragePercent: 100,
      gapMinor: 0,
      surplusMinor: 0,
    });
    expect(result.installment).toMatchObject({
      available: true,
      avgIncomeMinor: 10_000_000,
      avgExpenseMinor: 5_000_000,
      minSurplusMinor: 5_000_000,
      basisSource: "history_3m",
      basisMonths: 3,
      baselineExpenseMinor: 5_000_000,
    });
  });

  it("uses three times the average expense for Pribadi", () => {
    const result = build({ scope: "PERSONAL" });
    expect(result.safety.emergency.multiplier).toBe(3);
    expect(result.safety.emergency.targetMinor).toBe(15_000_000);
    expect(result.safety.emergency.coveragePercent).toBe(200);
    expect(result.safety.emergency.surplusMinor).toBe(15_000_000);
  });

  it("estimates from the available months when one history month has no data", () => {
    const incomplete = historyRows(10_000_000, 5_000_000).filter((row) => row.month !== "2026-10");
    const result = build({ historyCategories: incomplete });

    expect(result.safety.historyComplete).toBe(false);
    expect(result.safety.basisSource).toBe("history_partial");
    expect(result.safety.basisMonths).toBe(2);
    expect(result.safety.baselineExpenseMinor).toBe(5_000_000);
    expect(result.safety.avg3mExpenseMinor).toBeNull();
    expect(result.safety.runwayMonths).toBe(6);
    expect(result.safety.emergency).toMatchObject({
      available: true,
      targetMinor: 30_000_000,
      coveragePercent: 100,
      gapMinor: 0,
    });
    expect(result.installment).toMatchObject({
      available: true,
      avgIncomeMinor: 10_000_000,
      avgExpenseMinor: 5_000_000,
      minSurplusMinor: 5_000_000,
      basisSource: "history_partial",
      basisMonths: 2,
      baselineExpenseMinor: 5_000_000,
    });
    expect(result.history.find((month) => month.month === "2026-10")?.hasData).toBe(false);
  });

  it("shows category changes and the other category without any cutoff", () => {
    const result = build();
    const food = result.expenses.categories.find((row) => row.name === "food");
    const other = result.expenses.categories.find((row) => row.name === "other");

    expect(food).toMatchObject({
      amountMinor: 4_000_000,
      previousMinor: 3_000_000,
      changeMinor: 1_000_000,
      avg3mMinor: 5_000_000,
      changeVsAvgMinor: -1_000_000,
    });
    expect(other).toMatchObject({
      amountMinor: 2_000_000,
      previousMinor: 500_000,
      changeMinor: 1_500_000,
    });
    expect(result.expenses.other).toMatchObject({
      amountMinor: 2_000_000,
      sharePercent: 33.3,
    });
    expect(result.expenses.totalMinor).toBe(6_000_000);
  });

  it("keeps a null category separate from the other-category signal", () => {
    const result = build({
      currentCategories: [
        { type: "MONEY_OUT", category: null, amountMinor: 50_000, count: 1 },
      ],
      previousCategories: [
        { type: "MONEY_OUT", category: null, amountMinor: 40_000, count: 1 },
      ],
      historyCategories: HISTORY.map((month) => ({
        month,
        type: "MONEY_OUT" as const,
        category: null,
        amountMinor: 30_000,
        count: 1,
      })),
      moneyOutMinor: 50_000,
    });

    expect(result.expenses.categories).toContainEqual(
      expect.objectContaining({
        name: "",
        amountMinor: 50_000,
        previousMinor: 40_000,
        avg3mMinor: 30_000,
      }),
    );
    expect(result.expenses.other).toBeNull();
    expect(result.expenses.totalMinor).toBe(50_000);
  });

  it("keeps only labels that recur in at least two months", () => {
    const result = build();
    expect(result.expenses.recurring).toEqual([
      { label: "Internet Rumah", amountMinor: 365_000, months: 2 },
    ]);
    expect(result.expenses.recurringTotalMinor).toBe(365_000);
  });

  it("projects the current period from the elapsed daily pace", () => {
    const result = build();
    expect(result.safety.elapsedDays).toBe(20);
    expect(result.safety.remainingDays).toBe(11);
    expect(result.safety.avgDailyExpenseMinor).toBe(300_000);
    expect(result.safety.projectedExpenseMinor).toBe(9_300_000);
  });

  it("derives a safe daily amount from the remaining matching budget, separate from actual pace", () => {
    const result = build();
    expect(result.safety.budget).toMatchObject({
      available: true,
      amountMinor: 9_000_000,
      spentMinor: 6_000_000,
      remainingMinor: 3_000_000,
      safeDailyMinor: 272_727.27,
      unavailableReason: null,
    });
    expect(result.safety.avgDailyExpenseMinor).toBe(300_000);
  });

  it("marks the safe daily amount unavailable when the budget is unset", () => {
    const result = build({ budget: { amountMinor: null, spentMinor: null, comparable: true } });
    expect(result.safety.budget).toMatchObject({
      available: false,
      amountMinor: null,
      spentMinor: null,
      safeDailyMinor: null,
      unavailableReason: "NOT_SET",
    });
    expect(result.safety.avgDailyExpenseMinor).toBe(300_000);
  });

  it("marks the safe daily amount unavailable for a non-month period", () => {
    const result = build({ budget: { amountMinor: 9_000_000, spentMinor: 6_000_000, comparable: false } });
    expect(result.safety.budget).toMatchObject({
      available: false,
      amountMinor: null,
      spentMinor: null,
      safeDailyMinor: null,
      unavailableReason: "PERIOD_MISMATCH",
    });
  });

  it("marks the safe daily amount unavailable for a wallet subset", () => {
    const result = build({
      budget: { amountMinor: 9_000_000, spentMinor: 6_000_000, comparable: true, scopeMatches: false },
    });
    expect(result.safety.budget).toMatchObject({
      available: false,
      amountMinor: null,
      safeDailyMinor: null,
      unavailableReason: "SCOPE_MISMATCH",
    });
  });

  it("does not invent a daily limit for a closed period", () => {
    const result = build({
      period: period("2026-11-01", "2026-11-30"),
      today: "2026-12-09",
    });
    expect(result.safety.budget).toMatchObject({
      available: false,
      amountMinor: 9_000_000,
      spentMinor: 6_000_000,
      remainingMinor: 3_000_000,
      safeDailyMinor: null,
      unavailableReason: "PERIOD_CLOSED",
    });
  });
});

function rowsFor(months: string[], income: number, expense: number) {
  return months.flatMap((month) => [
    { month, type: "MONEY_IN" as const, category: "income", amountMinor: income, count: 1 },
    { month, type: "MONEY_OUT" as const, category: "food", amountMinor: expense, count: 1 },
  ]);
}

describe("progressive estimation basis", () => {
  it("returns none when there is no history and no current-period expense", () => {
    const result = build({
      historyCategories: [],
      currentCategories: [],
      moneyInMinor: 0,
      moneyOutMinor: 0,
    });

    expect(result.safety).toMatchObject({
      basisSource: "none",
      basisMonths: 0,
      baselineExpenseMinor: null,
      runwayMonths: null,
      historyComplete: false,
      emergency: { available: false, targetMinor: null },
    });
    expect(result.installment).toMatchObject({
      available: false,
      basisSource: "none",
      basisMonths: 0,
      baselineExpenseMinor: null,
      avgIncomeMinor: null,
      avgExpenseMinor: null,
      minSurplusMinor: null,
    });
  });

  it("estimates from the current period pace when history is empty", () => {
    const result = build({ historyCategories: [] });

    expect(result.safety).toMatchObject({
      basisSource: "current_period",
      basisMonths: 1,
      baselineExpenseMinor: 9_300_000,
      avg3mExpenseMinor: null,
      avg3mIncomeMinor: null,
      runwayMonths: 3.2,
      historyComplete: false,
      emergency: {
        available: true,
        targetMinor: 55_800_000,
        coveragePercent: 54,
        gapMinor: 25_800_000,
      },
    });
    expect(result.installment).toMatchObject({
      available: true,
      basisSource: "current_period",
      basisMonths: 1,
      baselineExpenseMinor: 9_300_000,
      avgIncomeMinor: 12_000_000,
      avgExpenseMinor: 9_300_000,
      minSurplusMinor: 2_700_000,
    });
  });

  it("keeps installment unavailable from the current period when there is no income", () => {
    const result = build({
      historyCategories: [],
      moneyInMinor: 0,
      moneyOutMinor: 6_000_000,
    });

    expect(result.safety).toMatchObject({
      basisSource: "current_period",
      basisMonths: 1,
      baselineExpenseMinor: 9_300_000,
      runwayMonths: 3.2,
    });
    expect(result.safety.emergency.available).toBe(true);
    expect(result.installment).toMatchObject({
      available: false,
      basisSource: "none",
      basisMonths: 0,
      baselineExpenseMinor: null,
      avgIncomeMinor: null,
    });
  });

  it("uses one available history month as a partial estimate", () => {
    const result = build({
      historyCategories: rowsFor(["2026-11"], 10_000_000, 5_000_000),
    });

    expect(result.safety).toMatchObject({
      basisSource: "history_partial",
      basisMonths: 1,
      baselineExpenseMinor: 5_000_000,
      avg3mExpenseMinor: null,
      runwayMonths: 6,
      emergency: { available: true, targetMinor: 30_000_000 },
    });
    expect(result.installment).toMatchObject({
      available: true,
      basisSource: "history_partial",
      basisMonths: 1,
      baselineExpenseMinor: 5_000_000,
      avgIncomeMinor: 10_000_000,
      avgExpenseMinor: 5_000_000,
      minSurplusMinor: 5_000_000,
    });
  });

  it("averages two available history months as a partial estimate", () => {
    const result = build({
      historyCategories: [
        ...rowsFor(["2026-09"], 10_000_000, 4_000_000),
        ...rowsFor(["2026-11"], 12_000_000, 6_000_000),
      ],
    });

    expect(result.safety).toMatchObject({
      basisSource: "history_partial",
      basisMonths: 2,
      baselineExpenseMinor: 5_000_000,
      avg3mExpenseMinor: null,
      runwayMonths: 6,
      emergency: { available: true, targetMinor: 30_000_000 },
    });
    expect(result.installment).toMatchObject({
      available: true,
      basisSource: "history_partial",
      basisMonths: 2,
      baselineExpenseMinor: 5_000_000,
      avgIncomeMinor: 11_000_000,
      avgExpenseMinor: 5_000_000,
      minSurplusMinor: 6_000_000,
    });
  });

  it("uses the current period expense fallback for a closed period without history", () => {
    const result = build({
      historyCategories: [],
      period: period("2026-11-01", "2026-11-30"),
      today: "2026-12-20",
    });

    expect(result.safety).toMatchObject({
      basisSource: "current_period",
      basisMonths: 1,
      baselineExpenseMinor: 6_000_000,
      runwayMonths: 5,
    });
  });
});

describe("mergeIntelligence", () => {
  it("adds both scopes and recomputes ratios from merged totals", () => {
    const shared = build();
    const personal = build({
      scope: "PERSONAL",
      moneyInMinor: 4_000_000,
      moneyOutMinor: 2_000_000,
      closingMinor: 10_000_000,
      historyCategories: historyRows(4_000_000, 2_000_000),
      currentCategories: [{ type: "MONEY_OUT", category: "food", amountMinor: 2_000_000, count: 4 }],
      previousCategories: [{ type: "MONEY_OUT", category: "food", amountMinor: 1_000_000, count: 2 }],
      recurringRows: [{ label: "Internet Rumah", month: "2026-11", amountMinor: 365_000 }],
    });

    const merged = mergeIntelligence([shared, personal], {
      scope: "ALL",
      period: period("2026-12-01", "2026-12-31"),
      today: "2026-12-20",
      closingMinor: 40_000_000,
    });

    expect(merged.cashflow.incomeMinor).toBe(16_000_000);
    expect(merged.cashflow.expenseMinor).toBe(8_000_000);
    expect(merged.cashflow.surplusMinor).toBe(8_000_000);
    expect(merged.expenses.totalMinor).toBe(8_000_000);
    expect(merged.safety.emergency.multiplier).toBe(6);
    expect(merged.safety.emergency.targetMinor).toBe(42_000_000);
    expect(merged.safety.emergency.gapMinor).toBe(2_000_000);
    expect(merged.installment.avgIncomeMinor).toBe(14_000_000);
    expect(merged.installment.avgExpenseMinor).toBe(7_000_000);
  });

  it("includes a scope's prior category amount even when that scope has no current row", () => {
    const shared = build({
      currentCategories: [{ type: "MONEY_OUT", category: "food", amountMinor: 1_000_000, count: 2 }],
      previousCategories: [{ type: "MONEY_OUT", category: "food", amountMinor: 400_000, count: 1 }],
      historyCategories: [
        ...historyRows(10_000_000, 5_000_000).filter((row) => row.category !== "food"),
        ...HISTORY.map((month) => ({
          month,
          type: "MONEY_OUT" as const,
          category: "food",
          amountMinor: 300_000,
          count: 1,
        })),
      ],
      recurringRows: [],
    });
    const personal = build({
      scope: "PERSONAL",
      currentCategories: [],
      previousCategories: [{ type: "MONEY_OUT", category: "food", amountMinor: 200_000, count: 1 }],
      historyCategories: HISTORY.map((month) => ({
        month,
        type: "MONEY_OUT" as const,
        category: "food",
        amountMinor: 100_000,
        count: 1,
      })),
      recurringRows: [],
      moneyInMinor: 4_000_000,
      moneyOutMinor: 0,
      closingMinor: 10_000_000,
    });

    const merged = mergeIntelligence([shared, personal], {
      scope: "ALL",
      period: period("2026-12-01", "2026-12-31"),
      today: "2026-12-20",
      closingMinor: 40_000_000,
    });
    const food = merged.expenses.categories.find((row) => row.name === "food");

    expect(food).toMatchObject({
      amountMinor: 1_000_000,
      previousMinor: 600_000,
      avg3mMinor: 400_000,
      changeVsAvgMinor: 600_000,
    });
    expect(merged.expenses.previousAvailable).toBe(true);
    expect(merged.expenses.historyComplete).toBe(true);
  });

  it("recomputes partial basis from merged history instead of averaging scope ratios", () => {
    const shared = build({
      historyCategories: rowsFor(["2026-09"], 10_000_000, 5_000_000),
      moneyInMinor: 0,
      moneyOutMinor: 0,
      closingMinor: 20_000_000,
    });
    const personal = build({
      scope: "PERSONAL",
      historyCategories: rowsFor(["2026-09"], 4_000_000, 3_000_000),
      moneyInMinor: 0,
      moneyOutMinor: 0,
      closingMinor: 20_000_000,
    });

    const merged = mergeIntelligence([shared, personal], {
      scope: "ALL",
      period: period("2026-12-01", "2026-12-31"),
      today: "2026-12-20",
      closingMinor: 40_000_000,
    });

    expect(merged.safety).toMatchObject({
      basisSource: "history_partial",
      basisMonths: 1,
      baselineExpenseMinor: 8_000_000,
      avg3mExpenseMinor: null,
      runwayMonths: 5,
      emergency: {
        available: true,
        multiplier: 6,
        targetMinor: 48_000_000,
        coveragePercent: 83,
        gapMinor: 8_000_000,
      },
    });
    expect(merged.installment).toMatchObject({
      available: true,
      basisSource: "history_partial",
      basisMonths: 1,
      baselineExpenseMinor: 8_000_000,
      avgIncomeMinor: 14_000_000,
      avgExpenseMinor: 8_000_000,
      minSurplusMinor: 6_000_000,
    });
  });

  it("keeps the merged prior comparison unavailable when one scope has no prior data", () => {
    const shared = build();
    const personal = build({
      scope: "PERSONAL",
      previousCategories: null,
      previous: { hasData: false, moneyInMinor: 0, moneyOutMinor: 0 },
    });

    const merged = mergeIntelligence([shared, personal], {
      scope: "ALL",
      period: period("2026-12-01", "2026-12-31"),
      today: "2026-12-20",
      closingMinor: 40_000_000,
    });

    expect(merged.expenses.previousAvailable).toBe(false);
    expect(merged.expenses.categories.every((row) => row.previousMinor === null)).toBe(true);
  });

  it("falls back to current_period when partial history only has income and no expense", () => {
    const result = build({
      historyCategories: [
        { month: "2026-11", type: "MONEY_IN", category: "salary", amountMinor: 8_000_000, count: 1 },
      ],
      moneyInMinor: 8_000_000,
      moneyOutMinor: 2_000_000,
      today: "2026-12-31",
      closingMinor: 10_000_000,
    });

    expect(result.safety.basisSource).toBe("current_period");
    expect(result.safety.basisMonths).toBe(1);
    expect(result.safety.baselineExpenseMinor).toBe(2_000_000);
    expect(result.safety.runwayMonths).toBe(5);
    expect(result.safety.emergency.available).toBe(true);
    expect(result.installment.available).toBe(true);
  });
});
