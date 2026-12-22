/* Pure builders for the five-section intelligence; money values arrive aggregated. */

import type {
  ReportBasisSource,
  ReportCashflowDTO,
  ReportCategorySignalDTO,
  ReportExpensesDTO,
  ReportHistoryMonthDTO,
  ReportInstallmentDTO,
  ReportIntelligenceDTO,
  ReportRecurringDTO,
  ReportSafetyDTO,
} from "@/types/api";
import type {
  ReportCategoryCountSum,
  ReportMonthlyCategorySum,
  ReportPeriod,
  ReportRecurringMonthRow,
} from "../repositories/reports";
import { roundMoneyValue } from "@/lib/money-input";

export type IntelligenceScope = "ALL" | "SHARED" | "PERSONAL";

export interface IntelligenceInput {
  scope: IntelligenceScope;
  period: ReportPeriod;
  /** Asia/Jakarta date-only for today. */
  today: string;
  /** Three complete months, chronological `YYYY-MM`. */
  historyMonths: string[];
  currentCategories: ReportCategoryCountSum[];
  previousCategories: ReportCategoryCountSum[] | null;
  historyCategories: ReportMonthlyCategorySum[];
  recurringRows: ReportRecurringMonthRow[];
  moneyInMinor: number;
  moneyOutMinor: number;
  closingMinor: number;
  /** Matching budget for the period; `scopeMatches` is false for a wallet subset. */
  budget: {
    amountMinor: number | null;
    spentMinor: number | null;
    comparable: boolean;
    scopeMatches?: boolean;
  };
  previous: { hasData: boolean; moneyInMinor: number; moneyOutMinor: number };
}

function round(value: number): number {
  return Math.round(value);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function percent(part: number, total: number): number | null {
  if (total <= 0) return null;
  return round1((part / total) * 100);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2)
    : (sorted[middle] ?? 0);
}

function daysBetween(from: string, to: string): number {
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T00:00:00.000Z`).getTime();
  return Math.round((end - start) / 86_400_000);
}

export function elapsedDays(period: ReportPeriod, today: string): { elapsed: number; total: number } {
  const total = daysBetween(period.periodStartDateOnly, period.periodEndDateOnly) + 1;
  const isCurrent = period.periodStartDateOnly <= today && today <= period.periodEndDateOnly;
  const elapsed = isCurrent
    ? Math.min(total, Math.max(1, daysBetween(period.periodStartDateOnly, today) + 1))
    : total;
  return { elapsed, total };
}

type SafetyBasis = {
  basisSource: ReportBasisSource;
  basisMonths: number;
  baselineExpenseMinor: number | null;
  historyComplete: boolean;
  avg3mExpenseMinor: number | null;
  avg3mIncomeMinor: number | null;
};

function unavailableInstallment(basisSource: ReportBasisSource): ReportInstallmentDTO {
  return {
    available: false,
    avgIncomeMinor: null,
    avgExpenseMinor: null,
    minSurplusMinor: null,
    historyComplete: false,
    basisSource,
    basisMonths: 0,
    baselineExpenseMinor: null,
  };
}

function computeBasis(input: {
  history: ReportHistoryMonthDTO[];
  period: ReportPeriod;
  today: string;
  incomeMinor: number;
  expenseMinor: number;
}): { safety: SafetyBasis; installment: ReportInstallmentDTO } {
  const available = input.history.filter((month) => month.hasData);
  const historyComplete = input.history.length > 0 && available.length === input.history.length;

  if (historyComplete) {
    const avgExpense = round(available.reduce((sum, month) => sum + month.expenseMinor, 0) / available.length);
    const avgIncome = round(available.reduce((sum, month) => sum + month.incomeMinor, 0) / available.length);
    const minSurplus = Math.min(...available.map((month) => month.surplusMinor));
    return {
      safety: {
        basisSource: "history_3m",
        basisMonths: available.length,
        baselineExpenseMinor: avgExpense,
        historyComplete: true,
        avg3mExpenseMinor: avgExpense,
        avg3mIncomeMinor: avgIncome,
      },
      installment: {
        available: true,
        avgIncomeMinor: avgIncome,
        avgExpenseMinor: avgExpense,
        minSurplusMinor: minSurplus,
        historyComplete: true,
        basisSource: "history_3m",
        basisMonths: available.length,
        baselineExpenseMinor: avgExpense,
      },
    };
  }

  if (available.length > 0) {
    const avgExpense = round(available.reduce((sum, month) => sum + month.expenseMinor, 0) / available.length);
    const avgIncome = round(available.reduce((sum, month) => sum + month.incomeMinor, 0) / available.length);
    const minSurplus = Math.min(...available.map((month) => month.surplusMinor));
    if (avgExpense > 0) {
      return {
        safety: {
          basisSource: "history_partial",
          basisMonths: available.length,
          baselineExpenseMinor: avgExpense,
          historyComplete: false,
          avg3mExpenseMinor: null,
          avg3mIncomeMinor: null,
        },
        installment: {
          available: avgIncome > 0,
          avgIncomeMinor: avgIncome,
          avgExpenseMinor: avgExpense,
          minSurplusMinor: minSurplus,
          historyComplete: false,
          basisSource: "history_partial",
          basisMonths: available.length,
          baselineExpenseMinor: avgExpense,
        },
      };
    }
  }

  if (input.expenseMinor > 0) {
    const { elapsed, total } = elapsedDays(input.period, input.today);
    const isCurrent = input.period.periodStartDateOnly <= input.today && input.today <= input.period.periodEndDateOnly;
    const avgDaily = elapsed > 0 ? round(input.expenseMinor / elapsed) : null;
    const projected = isCurrent && elapsed < total && avgDaily !== null ? round(avgDaily * total) : input.expenseMinor;
    const baselineExpense = isCurrent && projected > 0 ? projected : input.expenseMinor;
    const incomeBased = input.incomeMinor > 0 && baselineExpense > 0;
    return {
      safety: {
        basisSource: "current_period",
        basisMonths: 1,
        baselineExpenseMinor: baselineExpense,
        historyComplete: false,
        avg3mExpenseMinor: null,
        avg3mIncomeMinor: null,
      },
      installment: incomeBased
        ? {
            available: true,
            avgIncomeMinor: input.incomeMinor,
            avgExpenseMinor: baselineExpense,
            minSurplusMinor: input.incomeMinor - baselineExpense,
            historyComplete: false,
            basisSource: "current_period",
            basisMonths: 1,
            baselineExpenseMinor: baselineExpense,
          }
        : unavailableInstallment("none"),
    };
  }

  return {
    safety: {
      basisSource: "none",
      basisMonths: 0,
      baselineExpenseMinor: null,
      historyComplete: false,
      avg3mExpenseMinor: null,
      avg3mIncomeMinor: null,
    },
    installment: unavailableInstallment("none"),
  };
}

function monthTotals(rows: ReportMonthlyCategorySum[], month: string) {
  let income = 0;
  let expense = 0;
  let count = 0;
  for (const row of rows) {
    if (row.month !== month) continue;
    count += row.count;
    if (row.type === "MONEY_IN") income += row.amountMinor;
    else expense += row.amountMinor;
  }
  return { income, expense, surplus: income - expense, hasData: count > 0 };
}

function categoryTotals(rows: ReportCategoryCountSum[], type: "MONEY_IN" | "MONEY_OUT") {
  const map = new Map<string, { amountMinor: number; count: number }>();
  for (const row of rows) {
    if (row.type !== type) continue;
    const key = row.category ?? "";
    const current = map.get(key) ?? { amountMinor: 0, count: 0 };
    map.set(key, {
      amountMinor: current.amountMinor + row.amountMinor,
      count: current.count + row.count,
    });
  }
  return map;
}

function deriveSafety(input: {
  scope: IntelligenceScope;
  period: ReportPeriod;
  today: string;
  expenseMinor: number;
  closingMinor: number;
  basis: SafetyBasis;
  budget: {
    amountMinor: number | null;
    spentMinor: number | null;
    comparable: boolean;
    scopeMatches?: boolean;
  };
}): ReportSafetyDTO {
  const { elapsed, total } = elapsedDays(input.period, input.today);
  const remainingDays = Math.max(0, total - elapsed);
  const isCurrent = input.period.periodStartDateOnly <= input.today && input.today <= input.period.periodEndDateOnly;
  const avgDaily = elapsed > 0 ? round(input.expenseMinor / elapsed) : null;
  const projected = isCurrent && avgDaily !== null ? round(avgDaily * total) : input.expenseMinor;
  const baselineExpense = input.basis.baselineExpenseMinor;
  const hasBaseline = baselineExpense !== null && baselineExpense > 0;
  const runway = hasBaseline
    ? round1(Math.max(0, input.closingMinor) / baselineExpense)
    : null;
  const multiplier = input.scope === "PERSONAL" ? 3 : 6;
  const available = hasBaseline;
  const target = available
    ? round(baselineExpense * multiplier)
    : null;
  const coverage = available && target !== null && target > 0
    ? Math.max(0, round((input.closingMinor / target) * 100))
    : null;

  const scopeMatches = input.budget.scopeMatches ?? true;
  const budgetAmount = input.budget.comparable && scopeMatches ? input.budget.amountMinor : null;
  const budgetSpent = budgetAmount !== null ? input.budget.spentMinor : null;
  const budgetRemaining = budgetAmount !== null && budgetSpent !== null
    ? roundMoneyValue(budgetAmount - budgetSpent)
    : null;
  const safeDaily = budgetRemaining !== null && remainingDays > 0
    ? roundMoneyValue(Math.max(0, budgetRemaining) / remainingDays)
    : null;
  const budgetUnavailableReason = safeDaily !== null
    ? null
    : !input.budget.comparable
      ? "PERIOD_MISMATCH"
      : !scopeMatches
        ? "SCOPE_MISMATCH"
        : budgetAmount === null || budgetSpent === null
          ? "NOT_SET"
          : "PERIOD_CLOSED";

  return {
    elapsedDays: elapsed,
    totalDays: total,
    remainingDays,
    avgDailyExpenseMinor: avgDaily,
    projectedExpenseMinor: projected,
    runwayMonths: runway,
    avg3mExpenseMinor: input.basis.avg3mExpenseMinor,
    avg3mIncomeMinor: input.basis.avg3mIncomeMinor,
    historyComplete: input.basis.historyComplete,
    basisSource: input.basis.basisSource,
    basisMonths: input.basis.basisMonths,
    baselineExpenseMinor: input.basis.baselineExpenseMinor,
    budget: {
      available: safeDaily !== null,
      amountMinor: budgetAmount,
      spentMinor: budgetSpent,
      remainingMinor: budgetRemaining,
      safeDailyMinor: safeDaily,
      unavailableReason: budgetUnavailableReason,
    },
    emergency: {
      available,
      multiplier,
      targetMinor: target,
      coveragePercent: coverage,
      gapMinor: available && target !== null ? Math.max(0, target - input.closingMinor) : null,
      surplusMinor: available && target !== null ? Math.max(0, input.closingMinor - target) : null,
    },
  };
}

function buildCategorySignals(input: {
  currentCategories: ReportCategoryCountSum[];
  previousCategories: ReportCategoryCountSum[] | null;
  historyCategories: ReportMonthlyCategorySum[];
  historyMonths: string[];
  historyComplete: boolean;
}): {
  categories: ReportCategorySignalDTO[];
  totalMinor: number;
  previousAvailable: boolean;
  historyComplete: boolean;
  other: ReportExpensesDTO["other"];
} {
  const current = categoryTotals(input.currentCategories, "MONEY_OUT");
  const previous = input.previousCategories
    ? categoryTotals(input.previousCategories, "MONEY_OUT")
    : null;
  const totalMinor = [...current.values()].reduce((sum, row) => sum + row.amountMinor, 0);

  const historyByCategory = new Map<string, number>();
  if (input.historyComplete) {
    for (const month of input.historyMonths) {
      for (const row of input.historyCategories) {
        if (row.month !== month || row.type !== "MONEY_OUT") continue;
        const key = row.category ?? "";
        historyByCategory.set(key, (historyByCategory.get(key) ?? 0) + row.amountMinor);
      }
    }
  }

  /* Keep zero-current categories that still have a prior/history comparison. */
  const names = new Set<string>([
    ...current.keys(),
    ...(previous ? previous.keys() : []),
    ...(input.historyComplete ? historyByCategory.keys() : []),
  ]);
  const categories: ReportCategorySignalDTO[] = [...names]
    .map((name) => {
      const row = current.get(name) ?? { amountMinor: 0, count: 0 };
      const previousMinor = previous ? (previous.get(name)?.amountMinor ?? 0) : null;
      const changeMinor = previousMinor === null ? null : row.amountMinor - previousMinor;
      const avg3mMinor = input.historyComplete
        ? round((historyByCategory.get(name) ?? 0) / Math.max(1, input.historyMonths.length))
        : null;
      return {
        name,
        amountMinor: row.amountMinor,
        count: row.count,
        sharePercent: percent(row.amountMinor, totalMinor) ?? 0,
        previousMinor,
        changeMinor,
        changePercent: previousMinor !== null && previousMinor > 0
          ? round1((changeMinor! / previousMinor) * 100)
          : null,
        avg3mMinor,
        changeVsAvgMinor: avg3mMinor === null ? null : row.amountMinor - avg3mMinor,
        changeVsAvgPercent: avg3mMinor !== null && avg3mMinor > 0
          ? round1(((row.amountMinor - avg3mMinor) / avg3mMinor) * 100)
          : null,
      };
    })
    .sort((left, right) => right.amountMinor - left.amountMinor || left.name.localeCompare(right.name, "id"));

  const otherRow = categories.find((row) => row.name === "other");
  return {
    categories,
    totalMinor,
    previousAvailable: previous !== null && previous.size > 0,
    historyComplete: input.historyComplete,
    other: otherRow
      ? {
          name: otherRow.name,
          amountMinor: otherRow.amountMinor,
          count: otherRow.count,
          sharePercent: otherRow.sharePercent,
        }
      : null,
  };
}

function buildRecurring(rows: ReportRecurringMonthRow[]): { patterns: ReportRecurringDTO[]; totalMinor: number } {
  const byLabel = new Map<string, { amounts: number[]; months: Set<string> }>();
  for (const row of rows) {
    const entry = byLabel.get(row.label) ?? { amounts: [], months: new Set<string>() };
    entry.amounts.push(row.amountMinor);
    entry.months.add(row.month);
    byLabel.set(row.label, entry);
  }
  const patterns = [...byLabel.entries()]
    .filter(([, entry]) => entry.months.size >= 2)
    .map(([label, entry]) => ({
      label,
      amountMinor: median(entry.amounts),
      months: entry.months.size,
    }))
    .sort((left, right) => right.amountMinor - left.amountMinor || left.label.localeCompare(right.label, "id"))
    .slice(0, 5);
  return {
    patterns,
    totalMinor: patterns.reduce((sum, pattern) => sum + pattern.amountMinor, 0),
  };
}

export function buildIntelligence(input: IntelligenceInput): ReportIntelligenceDTO {
  const history: ReportHistoryMonthDTO[] = input.historyMonths.map((month) => {
    const totals = monthTotals(input.historyCategories, month);
    return {
      month,
      hasData: totals.hasData,
      incomeMinor: totals.income,
      expenseMinor: totals.expense,
      surplusMinor: totals.surplus,
    };
  });
  const incomeMinor = input.moneyInMinor;
  const expenseMinor = input.moneyOutMinor;
  const historyComplete = history.length > 0 && history.every((month) => month.hasData);
  const basis = computeBasis({
    history,
    period: input.period,
    today: input.today,
    incomeMinor,
    expenseMinor,
  });
  const surplusMinor = incomeMinor - expenseMinor;
  const previousAvailable = input.previous.hasData;
  const previousIncome = previousAvailable ? input.previous.moneyInMinor : null;
  const previousExpense = previousAvailable ? input.previous.moneyOutMinor : null;
  const cashflow: ReportCashflowDTO = {
    incomeMinor,
    expenseMinor,
    surplusMinor,
    previous: {
      available: previousAvailable,
      incomeMinor: previousIncome,
      expenseMinor: previousExpense,
      surplusMinor:
        previousIncome !== null && previousExpense !== null
          ? previousIncome - previousExpense
          : null,
    },
    savingsRatio: incomeMinor > 0 ? round1((surplusMinor / incomeMinor) * 100) : null,
    avgDailyExpenseMinor: (() => {
      const { elapsed } = elapsedDays(input.period, input.today);
      return elapsed > 0 ? round(expenseMinor / elapsed) : null;
    })(),
  };

  const signals = buildCategorySignals({
    currentCategories: input.currentCategories,
    previousCategories: input.previousCategories,
    historyCategories: input.historyCategories,
    historyMonths: input.historyMonths,
    historyComplete,
  });
  const recurring = buildRecurring(input.recurringRows);

  return {
    cashflow,
    safety: deriveSafety({
      scope: input.scope,
      period: input.period,
      today: input.today,
      expenseMinor,
      closingMinor: input.closingMinor,
      basis: basis.safety,
      budget: input.budget,
    }),
    expenses: {
      totalMinor: signals.totalMinor,
      categories: signals.categories,
      recurring: recurring.patterns,
      recurringTotalMinor: recurring.totalMinor,
      previousAvailable: signals.previousAvailable,
      historyComplete: signals.historyComplete,
      other: signals.other,
    },
    installment: basis.installment,
    history,
  };
}

/* `Semua` adds SHARED and PERSONAL amounts; ratios are recomputed, never averaged again. */
export function mergeIntelligence(
  reports: ReportIntelligenceDTO[],
  context: {
    scope: IntelligenceScope;
    period: ReportPeriod;
    today: string;
    closingMinor: number;
  },
): ReportIntelligenceDTO {
  const first = reports[0];
  if (!first) throw new Error("Ringkasan intelligence kosong.");

  const incomeMinor = reports.reduce((sum, report) => sum + report.cashflow.incomeMinor, 0);
  const expenseMinor = reports.reduce((sum, report) => sum + report.cashflow.expenseMinor, 0);
  const previousAvailable = reports.every((report) => report.cashflow.previous.available);
  const previousIncome = previousAvailable
    ? reports.reduce((sum, report) => sum + (report.cashflow.previous.incomeMinor ?? 0), 0)
    : null;
  const previousExpense = previousAvailable
    ? reports.reduce((sum, report) => sum + (report.cashflow.previous.expenseMinor ?? 0), 0)
    : null;
  const cashflow: ReportCashflowDTO = {
    incomeMinor,
    expenseMinor,
    surplusMinor: incomeMinor - expenseMinor,
    previous: {
      available: previousAvailable,
      incomeMinor: previousIncome,
      expenseMinor: previousExpense,
      surplusMinor:
        previousIncome !== null && previousExpense !== null ? previousIncome - previousExpense : null,
    },
    savingsRatio: incomeMinor > 0 ? round1(((incomeMinor - expenseMinor) / incomeMinor) * 100) : null,
    avgDailyExpenseMinor: (() => {
      const { elapsed } = elapsedDays(context.period, context.today);
      return elapsed > 0 ? round(expenseMinor / elapsed) : null;
    })(),
  };

  const monthKeys = first.history.map((month) => month.month);
  const history: ReportHistoryMonthDTO[] = monthKeys.map((month) => {
    const rows = reports.map((report) => report.history.find((row) => row.month === month));
    const income = rows.reduce((sum, row) => sum + (row?.incomeMinor ?? 0), 0);
    const expense = rows.reduce((sum, row) => sum + (row?.expenseMinor ?? 0), 0);
    return {
      month,
      hasData: rows.some((row) => row?.hasData ?? false),
      incomeMinor: income,
      expenseMinor: expense,
      surplusMinor: income - expense,
    };
  });
  const basis = computeBasis({
    history,
    period: context.period,
    today: context.today,
    incomeMinor,
    expenseMinor,
  });

  const categoryMap = new Map<string, { amountMinor: number; count: number }>();
  for (const report of reports) {
    for (const category of report.expenses.categories) {
      const current = categoryMap.get(category.name) ?? { amountMinor: 0, count: 0 };
      categoryMap.set(category.name, {
        amountMinor: current.amountMinor + category.amountMinor,
        count: current.count + category.count,
      });
    }
  }
  const totalMinor = [...categoryMap.values()].reduce((sum, row) => sum + row.amountMinor, 0);
  /* Sum every scope; a missing current category counts as zero for comparisons. */
  const previousComparable = reports.every((report) => report.expenses.previousAvailable);
  const historyComparable = reports.every((report) => report.expenses.historyComplete);
  const categories: ReportCategorySignalDTO[] = [...categoryMap.entries()]
    .map(([name, row]) => {
      const previousMinor = previousComparable
        ? reports.reduce(
            (sum, report) =>
              sum + (report.expenses.categories.find((category) => category.name === name)?.previousMinor ?? 0),
            0,
          )
        : null;
      const avg3mMinor = historyComparable
        ? reports.reduce(
            (sum, report) =>
              sum + (report.expenses.categories.find((category) => category.name === name)?.avg3mMinor ?? 0),
            0,
          )
        : null;
      const changeMinor = previousMinor === null ? null : row.amountMinor - previousMinor;
      return {
        name,
        amountMinor: row.amountMinor,
        count: row.count,
        sharePercent: percent(row.amountMinor, totalMinor) ?? 0,
        previousMinor,
        changeMinor,
        changePercent: previousMinor !== null && previousMinor > 0
          ? round1((changeMinor! / previousMinor) * 100)
          : null,
        avg3mMinor,
        changeVsAvgMinor: avg3mMinor === null ? null : row.amountMinor - avg3mMinor,
        changeVsAvgPercent: avg3mMinor !== null && avg3mMinor > 0
          ? round1(((row.amountMinor - avg3mMinor) / avg3mMinor) * 100)
          : null,
      };
    })
    .sort((left, right) => right.amountMinor - left.amountMinor || left.name.localeCompare(right.name, "id"));
  const otherRow = categories.find((row) => row.name === "other");

  const recurringMap = new Map<string, ReportRecurringDTO>();
  for (const report of reports) {
    for (const pattern of report.expenses.recurring) {
      const current = recurringMap.get(pattern.label);
      recurringMap.set(pattern.label, {
        label: pattern.label,
        amountMinor: (current?.amountMinor ?? 0) + pattern.amountMinor,
        months: Math.max(current?.months ?? 0, pattern.months),
      });
    }
  }
  const recurring = [...recurringMap.values()]
    .sort((left, right) => right.amountMinor - left.amountMinor || left.label.localeCompare(right.label, "id"))
    .slice(0, 5);
  const budgetComparable = reports.every(
    (report) => report.safety.budget.unavailableReason !== "PERIOD_MISMATCH",
  );
  const budgetScopeMatches = reports.every(
    (report) => report.safety.budget.unavailableReason !== "SCOPE_MISMATCH",
  );
  const budgetSet = reports.every(
    (report) =>
      report.safety.budget.amountMinor !== null &&
      report.safety.budget.spentMinor !== null,
  );
  const budgetAmount = budgetComparable && budgetScopeMatches && budgetSet
    ? reports.reduce((sum, report) => sum + (report.safety.budget.amountMinor ?? 0), 0)
    : null;
  const budgetSpent = budgetComparable && budgetScopeMatches && budgetSet
    ? reports.reduce((sum, report) => sum + (report.safety.budget.spentMinor ?? 0), 0)
    : null;

  return {
    cashflow,
    safety: deriveSafety({
      scope: context.scope,
      period: context.period,
      today: context.today,
      expenseMinor,
      closingMinor: context.closingMinor,
      basis: basis.safety,
      budget: {
        amountMinor: budgetAmount,
        spentMinor: budgetSpent,
        comparable: budgetComparable,
        scopeMatches: budgetScopeMatches,
      },
    }),
    expenses: {
      totalMinor,
      categories,
      recurring,
      recurringTotalMinor: recurring.reduce((sum, pattern) => sum + pattern.amountMinor, 0),
      previousAvailable: previousComparable,
      historyComplete: historyComparable,
      other: otherRow
        ? {
            name: otherRow.name,
            amountMinor: otherRow.amountMinor,
            count: otherRow.count,
            sharePercent: otherRow.sharePercent,
          }
        : null,
    },
    installment: basis.installment,
    history,
  };
}
