import { describe, expect, it } from "vitest";
import type { ReportCategorySignalDTO } from "@/types/api";
import {
  computeInstallmentCapacity,
  parseExistingDebt,
  pickPriorityCategory,
} from "./installment";

const installment = {
  avgIncomeMinor: 10_000_000,
  avgExpenseMinor: 5_000_000,
  minSurplusMinor: 4_000_000,
};

function category(overrides: Partial<ReportCategorySignalDTO>): ReportCategorySignalDTO {
  return {
    name: "food",
    amountMinor: 1_000_000,
    count: 3,
    sharePercent: 10,
    previousMinor: null,
    changeMinor: null,
    changePercent: null,
    avg3mMinor: null,
    changeVsAvgMinor: null,
    changeVsAvgPercent: null,
    ...overrides,
  };
}

describe("computeInstallmentCapacity", () => {
  it("takes the lower of the income and cashflow caps as the safe value", () => {
    const capacity = computeInstallmentCapacity(installment, 0);
    expect(capacity).toMatchObject({
      safeMaxMinor: 2_000_000,
      toleranceMaxMinor: 2_400_000,
      limitingFactor: "cashflow",
      stressLeftoverMinor: 1_500_000,
    });
  });

  it("subtracts an active installment from both income caps", () => {
    const capacity = computeInstallmentCapacity(installment, 1_000_000);
    expect(capacity?.safeMaxMinor).toBe(2_000_000);
    expect(capacity?.toleranceMaxMinor).toBe(2_400_000);
    expect(capacity?.limitingFactor).toBe("income");
    expect(capacity?.existingDebtMinor).toBe(1_000_000);
  });

  it("never returns a negative capacity", () => {
    const capacity = computeInstallmentCapacity(installment, 9_000_000);
    expect(capacity?.safeMaxMinor).toBe(0);
    expect(capacity?.toleranceMaxMinor).toBe(0);
  });

  it("returns null when the three-month history is unavailable", () => {
    expect(computeInstallmentCapacity({
      avgIncomeMinor: null,
      avgExpenseMinor: null,
      minSurplusMinor: null,
    }, 0)).toBeNull();
  });
});

describe("parseExistingDebt", () => {
  it("keeps digits only and treats an empty field as zero", () => {
    expect(parseExistingDebt("Rp 1.250.000")).toBe(1_250_000);
    expect(parseExistingDebt("")).toBe(0);
    expect(parseExistingDebt("abc")).toBe(0);
  });
});

describe("pickPriorityCategory", () => {
  it("chooses the largest absolute increase without a percentage cutoff", () => {
    const result = pickPriorityCategory([
      category({ name: "food", changeVsAvgMinor: 50_000, changeVsAvgPercent: 2 }),
      category({ name: "other", changeVsAvgMinor: 500_000, changeVsAvgPercent: 80 }),
      category({ name: "bills", changeVsAvgMinor: -200_000, changeVsAvgPercent: -10 }),
    ]);
    expect(result?.category.name).toBe("other");
    expect(result?.basis).toBe("avg3m");
  });

  it("falls back to the previous-period basis and ignores uncategorized rows", () => {
    const result = pickPriorityCategory([
      category({ name: "", changeMinor: 900_000, changePercent: 50 }),
      category({ name: "food", changeMinor: 100_000, changePercent: 10 }),
    ]);
    expect(result?.category.name).toBe("food");
    expect(result?.basis).toBe("previous");
  });

  it("returns null when no category increased", () => {
    expect(pickPriorityCategory([
      category({ name: "food", changeVsAvgMinor: -1 }),
      category({ name: "bills", changeMinor: 0 }),
    ])).toBeNull();
  });
});
