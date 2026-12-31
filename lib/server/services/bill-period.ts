import { addDaysToDateOnly, dateOnlyFromDate, type BudgetCycle } from "./period";
import type { BudgetCycleSettingsRecord } from "../repositories/ledger";

const DEFAULT_CYCLE: BudgetCycle = { mode: "CALENDAR_MONTH", day: null };

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Resolves the cycle that owns `today`, honoring a reached pending change. */
export function resolveActiveBudgetCycle(
  settings: BudgetCycleSettingsRecord | null,
  today: string,
): BudgetCycle {
  if (!settings) return DEFAULT_CYCLE;
  if (
    settings.pendingMode &&
    settings.pendingEffectiveFrom &&
    dateOnlyFromDate(settings.pendingEffectiveFrom) <= today
  ) {
    return {
      mode: settings.pendingMode,
      day: settings.pendingMode === "FIXED_DAY" ? settings.pendingDay : null,
    };
  }
  return {
    mode: settings.mode,
    day: settings.mode === "FIXED_DAY" ? settings.day : null,
  };
}

/** The date in `[periodStart, periodEnd]` whose day-of-month is `dueDay`, or null. */
export function dueDateInPeriod(
  periodStartDateOnly: string,
  periodEndDateOnly: string,
  dueDay: number,
): string | null {
  const [startYear, startMonth] = periodStartDateOnly.split("-").map(Number);
  if (!startYear || !startMonth) return null;
  for (let offset = 0; offset <= 1; offset += 1) {
    const cursor = new Date(Date.UTC(startYear, startMonth - 1 + offset, 1));
    const candidate = `${cursor.getUTCFullYear()}-${pad(cursor.getUTCMonth() + 1)}-${pad(dueDay)}`;
    if (candidate >= periodStartDateOnly && candidate <= periodEndDateOnly) return candidate;
  }
  return null;
}

export { addDaysToDateOnly };
