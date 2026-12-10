/* v3.3 planning estimate; the active-installment input stays local and is never persisted. */

import type { ReportCategorySignalDTO, ReportInstallmentDTO } from "@/types/api";

export interface InstallmentCapacity {
  existingDebtMinor: number;
  /** Lower of the 30% income cap and the 50% lowest-surplus cap. */
  safeMaxMinor: number;
  /** Wider planning bound, never below the safe value. */
  toleranceMaxMinor: number;
  limitingFactor: "income" | "cashflow";
  /** Surplus left after a 10% expense increase and the safe installment. */
  stressLeftoverMinor: number;
}

export function parseExistingDebt(raw: string): number {
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return 0;
  const value = Number(digits);
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

export function computeInstallmentCapacity(
  installment: Pick<ReportInstallmentDTO, "avgIncomeMinor" | "avgExpenseMinor" | "minSurplusMinor">,
  existingDebtMinor: number,
): InstallmentCapacity | null {
  const income = installment.avgIncomeMinor;
  const expense = installment.avgExpenseMinor;
  const minSurplus = installment.minSurplusMinor;
  if (income === null || expense === null || minSurplus === null) return null;

  const existingDebt = Math.max(0, Math.round(existingDebtMinor));
  const dsr30 = Math.max(0, Math.round(income * 0.3) - existingDebt);
  const dsr35 = Math.max(0, Math.round(income * 0.35) - existingDebt);
  const cashflow50 = Math.max(0, Math.round(minSurplus * 0.5));
  const cashflow60 = Math.max(0, Math.round(minSurplus * 0.6));

  const safeMax = Math.min(dsr30, cashflow50);
  return {
    existingDebtMinor: existingDebt,
    safeMaxMinor: safeMax,
    toleranceMaxMinor: Math.max(safeMax, Math.min(dsr35, cashflow60)),
    limitingFactor: dsr30 <= cashflow50 ? "income" : "cashflow",
    stressLeftoverMinor: minSurplus - Math.round(expense * 0.1) - safeMax,
  };
}

export interface PriorityCategory {
  category: ReportCategorySignalDTO;
  basis: "avg3m" | "previous";
  changeMinor: number;
  changePercent: number | null;
}

/* Largest absolute increase, no percentage cutoff; the actual basis is shown. */
export function pickPriorityCategory(categories: ReportCategorySignalDTO[]): PriorityCategory | null {
  let best: PriorityCategory | null = null;
  for (const category of categories) {
    if (!category.name) continue;
    const changeMinor = category.changeVsAvgMinor ?? category.changeMinor;
    if (changeMinor === null || changeMinor <= 0) continue;
    const changePercent = category.changeVsAvgMinor !== null
      ? category.changeVsAvgPercent
      : category.changePercent;
    if (!best || changeMinor > best.changeMinor) {
      best = {
        category,
        basis: category.changeVsAvgMinor !== null ? "avg3m" : "previous",
        changeMinor,
        changePercent,
      };
    }
  }
  return best;
}

export function formatChangePercent(value: number | null): string {
  if (value === null) return "";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded > 0 ? "+" : ""}${rounded.toString().replace(".", ",")}%`;
}
