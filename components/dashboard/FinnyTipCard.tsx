"use client";

import { useState } from "react";
import Link from "next/link";
import { Calculator, ChevronRight, Sprout } from "lucide-react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BudgetDailyGuidanceDTO, MonthlyBudgetDTO } from "@/types/api";
import { DailyGuidanceSheet } from "./DailyGuidanceSheet";
import {
  DAILY_BAR_CLASS,
  DAILY_TONE_CLASS,
  dailyGuidanceScopeLabel,
  dailyGuidanceStatusMeta,
  defaultDailyGuidanceScope,
} from "./dailyGuidance";

const SCOPE_OPTIONS = [
  { value: "SHARED" as const, label: "Bersama" },
  { value: "PERSONAL" as const, label: "Pribadi" },
];

function remainingCopy(guidance: BudgetDailyGuidanceDTO): string {
  if (!guidance.isSet) return "Belum diatur";
  if (guidance.status === "over_monthly") return formatIDR(0);
  if (guidance.status === "over_daily") {
    return `Lewat ${formatIDR(Math.abs(guidance.todayRemainingMinor ?? 0))}`;
  }
  return formatIDR(guidance.todayRemainingMinor ?? 0);
}

/**
 * Safe-to-spend card. Shared and personal guidance are separate tabs and never
 * summed (A-44); the server computes every number.
 */
export function FinnyTipCard({
  sharedBudget,
  personalBudget,
}: {
  sharedBudget: MonthlyBudgetDTO;
  personalBudget: MonthlyBudgetDTO;
}) {
  const sharedGuidance = sharedBudget.dailyGuidance;
  const personalGuidance = personalBudget.dailyGuidance;
  const [scope, setScope] = useState<"SHARED" | "PERSONAL">(() =>
    defaultDailyGuidanceScope(sharedGuidance, personalGuidance),
  );
  const [sheetOpen, setSheetOpen] = useState(false);

  const guidance = scope === "SHARED" ? sharedGuidance : personalGuidance;
  const otherGuidance = scope === "SHARED" ? personalGuidance : sharedGuidance;
  const status = dailyGuidanceStatusMeta(guidance.status);
  const bothUnset = !sharedGuidance.isSet && !personalGuidance.isSet;
  const figureTone =
    status.tone === "danger"
      ? "text-danger"
      : status.tone === "warning"
        ? "text-warning"
        : "text-ink";
  const caption = !guidance.isSet
    ? `Atur budget ${dailyGuidanceScopeLabel(guidance.scope).toLowerCase()} untuk melihat batas harian.`
    : guidance.status === "over_daily"
      ? `Sudah lewat ${formatIDR(Math.abs(guidance.todayRemainingMinor ?? 0))} dari batas hari ini.${
          guidance.tomorrowEstimateMinor !== null
            ? ` Besok otomatis jadi ${formatIDR(guidance.tomorrowEstimateMinor)}.`
            : ""
        }`
      : guidance.status === "over_monthly"
        ? `Budget periode ini lewat ${formatIDR(Math.abs(guidance.remainingMinor ?? 0))}.`
        : `Dari batas ${formatIDR(guidance.dailyStartLimitMinor ?? 0)} per hari.`;

  return (
    <section
      aria-labelledby="daily-guidance-title"
      className="relative flex h-full flex-col overflow-hidden rounded-feature border border-success-border bg-mint p-4 shadow-bento sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-green">
            <Sprout className="h-3.5 w-3.5" aria-hidden="true" />
            Hari ini
          </p>
          <h2 id="daily-guidance-title" className="mt-1 text-base font-semibold leading-snug text-ink">
            Batas belanja hari ini
          </h2>
        </div>
      </div>

      <SegmentedControl
        label="Cakupan batas belanja"
        value={scope}
        options={SCOPE_OPTIONS}
        onChange={setScope}
        size="sm"
        className="mt-3 w-full"
      />

      <div className="mt-3 rounded-2xl border border-card-border bg-card p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-2">
            Sisa aman {dailyGuidanceScopeLabel(guidance.scope).toLowerCase()}
          </p>
          <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-bold", DAILY_TONE_CLASS[status.tone])}>
            {status.label}
          </span>
        </div>
        <p className={cn("mt-1.5 text-[28px] font-extrabold leading-tight tabular-nums", figureTone)}>
          {remainingCopy(guidance)}
        </p>
        <p className="mt-1 text-xs text-ink-2">{caption}</p>

        {guidance.isSet ? (
          <>
            <div
              role="img"
              aria-label={`${guidance.todayPercent} persen batas harian terpakai`}
              className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-bar-track"
            >
              <div
                className={cn("h-full rounded-full transition-[width] duration-300", DAILY_BAR_CLASS[status.tone])}
                style={{ width: `${guidance.todayPercent}%` }}
              />
            </div>
            {guidance.reservedBillsMinor > 0 ? (
              <p className="mt-2.5 rounded-xl bg-surface-subtle px-2.5 py-1.5 text-[11.5px] text-ink-2">
                Tagihan rutin disisihkan {formatIDR(guidance.reservedBillsMinor)} ({guidance.reservedBillsCount} tagihan).
              </p>
            ) : null}
            <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-row-divider pt-2.5 text-xs text-ink-2">
              <span>Sisa {guidance.remainingDays} hari periode</span>
              {guidance.tomorrowEstimateMinor !== null ? (
                <span className="tabular-nums">Besok ± {formatIDR(guidance.tomorrowEstimateMinor)}</span>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <button
        type="button"
        onClick={() => setScope(scope === "SHARED" ? "PERSONAL" : "SHARED")}
        className="mt-3 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-success-border bg-card/60 px-3 py-2 text-left text-xs font-semibold text-ink transition-colors hover:bg-card"
      >
        <span className="min-w-0">
          <span className="block text-ink-3">
            Cakupan {dailyGuidanceScopeLabel(otherGuidance.scope).toLowerCase()}
          </span>
          <span className="block truncate tabular-nums">{remainingCopy(otherGuidance)}</span>
        </span>
        <span className="shrink-0 text-green">Intip</span>
      </button>

      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-1.5 text-sm font-semibold text-green hover:text-green-hover"
        >
          <Calculator className="h-4 w-4" aria-hidden="true" />
          Cara hitung
        </button>
        <Link
          href="/budget"
          className="inline-flex min-h-11 items-center gap-1 rounded-xl px-1.5 text-sm font-semibold text-ink-2 hover:text-ink"
        >
          {bothUnset ? "Atur budget" : "Lihat budget"}
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <DailyGuidanceSheet open={sheetOpen} onClose={() => setSheetOpen(false)} guidance={guidance} />
    </section>
  );
}
