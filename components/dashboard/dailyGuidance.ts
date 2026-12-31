import type { BudgetDailyGuidanceDTO, DailyGuidanceStatus } from "@/types/api";

export type DailyGuidanceTone = "safe" | "warning" | "danger" | "neutral";

export function dailyGuidanceStatusMeta(status: DailyGuidanceStatus): {
  label: string;
  tone: DailyGuidanceTone;
} {
  switch (status) {
    case "over_monthly":
      return { label: "Lewat budget", tone: "danger" };
    case "over_daily":
      return { label: "Hari ini lewat", tone: "warning" };
    case "warning":
      return { label: "Mendekati batas", tone: "warning" };
    case "safe":
      return { label: "Aman", tone: "safe" };
    default:
      return { label: "Belum diatur", tone: "neutral" };
  }
}

export const DAILY_TONE_CLASS: Record<DailyGuidanceTone, string> = {
  safe: "bg-mint text-green",
  warning: "bg-warning-bg text-warning",
  danger: "bg-danger-bg text-danger",
  neutral: "bg-surface-subtle text-ink-2",
};

export const DAILY_BAR_CLASS: Record<DailyGuidanceTone, string> = {
  safe: "bg-green",
  warning: "bg-warning",
  danger: "bg-danger",
  neutral: "bg-ink-3",
};

export function dailyGuidanceScopeLabel(scope: BudgetDailyGuidanceDTO["scope"]): string {
  return scope === "SHARED" ? "Bersama" : "Pribadi";
}

/** Default tab: prefer the scope that already has a budget, Bersama first. */
export function defaultDailyGuidanceScope(
  shared: BudgetDailyGuidanceDTO,
  personal: BudgetDailyGuidanceDTO,
): "SHARED" | "PERSONAL" {
  if (shared.isSet) return "SHARED";
  if (personal.isSet) return "PERSONAL";
  return "SHARED";
}
