"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { ChevronDown, Repeat } from "lucide-react";
import { AnimatedAmount } from "@/components/ui/AnimatedAmount";
import { categoryLabel } from "@/components/transactions/categories";
import { todayJakarta } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type {
  MonthlyReportDTO,
  ReportBasisSource,
  ReportBreakdownDTO,
  ReportCategorySignalDTO,
  ReportIntelligenceDTO,
} from "@/types/api";
import { BalanceMovementChart } from "./BalanceMovementChart";
import {
  computeInstallmentCapacity,
  formatChangePercent,
  parseExistingDebt,
  pickPriorityCategory,
} from "./installment";

const CHART_COLORS: Record<string, string> = {
  food: "var(--color-chart-1)",
  shopping: "var(--color-chart-2)",
  transport: "var(--color-chart-3)",
  bills: "var(--color-chart-4)",
  other: "var(--color-chart-5)",
  health: "var(--color-chart-6)",
  education: "var(--color-chart-2)",
  entertainment: "var(--color-chart-3)",
  gift_donation: "var(--color-chart-4)",
};

function colorForCategory(name: string): string {
  return CHART_COLORS[name] ?? "var(--color-chart-5)";
}

function formatSignedIDR(amountMinor: number): string {
  if (amountMinor === 0) return formatIDR(0);
  return `${amountMinor > 0 ? "+" : "−"}${formatIDR(Math.abs(amountMinor))}`;
}

function ResponsiveIDR({ amountMinor, signed = false }: { amountMinor: number; signed?: boolean }) {
  const parts = (signed ? formatSignedIDR(amountMinor) : formatIDR(amountMinor)).split(".");
  return parts.map((part, index) => (
    <Fragment key={`${index}-${part}`}>
      {index > 0 ? "." : ""}
      {part}
      {index < parts.length - 1 ? <wbr aria-hidden="true" /> : null}
    </Fragment>
  ));
}

function percentLabel(value: number | null): string {
  if (value === null) return "";
  return `${value.toString().replace(".", ",")}%`;
}

function scopeLabel(scope: MonthlyReportDTO["scope"]): string {
  return scope === "ALL" ? "Semua" : scope === "SHARED" ? "Bersama" : "Pribadi";
}

function deltaCopy(amountMinor: number | null, comparison: string): string {
  if (amountMinor === null) return `Belum ada pembanding ${comparison}.`;
  if (amountMinor === 0) return `Sama dengan ${comparison}.`;
  return `${amountMinor > 0 ? "Naik" : "Turun"} ${formatIDR(Math.abs(amountMinor))} dari ${comparison}.`;
}

function budgetReasonCopy(
  reason: "NOT_SET" | "PERIOD_MISMATCH" | "SCOPE_MISMATCH" | "PERIOD_CLOSED" | null,
): string {
  switch (reason) {
    case "NOT_SET":
      return "Budget yang cocok dengan bulan kalender ini belum tersedia.";
    case "PERIOD_MISMATCH":
      return "Batas harian hanya untuk periode bulan berjalan dengan budget yang sama.";
    case "SCOPE_MISMATCH":
      return "Batas harian hanya untuk seluruh cakupan, bukan pilihan dompet.";
    case "PERIOD_CLOSED":
      return "Periode sudah selesai; batas harian hanya untuk periode berjalan.";
    default:
      return "Batas harian belum tersedia.";
  }
}

function breakdownRows(breakdown: ReportBreakdownDTO): Array<{ name: string; amountMinor: number }> {
  const rows = breakdown.categories.map((category) => ({
    name: categoryLabel(category.name),
    amountMinor: category.amountMinor,
  }));
  if (breakdown.otherCategoryCount > 0 && breakdown.otherAmountMinor > 0) {
    rows.push({ name: `Lainnya (${breakdown.otherCategoryCount})`, amountMinor: breakdown.otherAmountMinor });
  }
  if (breakdown.uncategorizedMinor > 0) {
    rows.push({ name: "Tanpa kategori", amountMinor: breakdown.uncategorizedMinor });
  }
  return rows;
}

function IncomeBreakdownRows({
  rows,
  totalMinor,
}: {
  rows: Array<{ name: string; amountMinor: number }>;
  totalMinor: number;
}) {
  return (
    <>
      {rows.length === 0 ? (
        <p className="mt-1 text-xs text-white/80 print:text-[7pt]">Belum ada pemasukan pada periode ini.</p>
      ) : (
        <ul className="mt-1 space-y-1" aria-label="Pemasukan per kategori">
          {rows.map((row) => (
            <li key={row.name} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate text-white/85">{row.name}</span>
              <span className="shrink-0 font-semibold tabular-nums text-white">{formatIDR(row.amountMinor)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex items-baseline justify-between gap-2 border-t border-white/15 pt-2 text-sm">
        <span className="font-semibold text-white/85">Subtotal</span>
        <span className="font-bold tabular-nums text-white">{formatIDR(totalMinor)}</span>
      </div>
    </>
  );
}

export function ArusKasCard({
  report,
  periodLabel,
  income,
  incomeHref,
}: {
  report: MonthlyReportDTO;
  periodLabel: string;
  income: ReportBreakdownDTO;
  incomeHref: string;
}) {
  const { cashflow } = report.intelligence;
  const incomeRows = breakdownRows(income);
  const expenseDelta =
    cashflow.previous.available && cashflow.previous.expenseMinor !== null
      ? cashflow.expenseMinor - cashflow.previous.expenseMinor
      : null;
  const expenseDeltaPercent =
    expenseDelta !== null && cashflow.previous.expenseMinor
      ? (expenseDelta / cashflow.previous.expenseMinor) * 100
      : null;
  const surplusLabel = cashflow.surplusMinor >= 0 ? "Surplus bersih" : "Defisit bersih";

  return (
    <section
      aria-label={`Arus kas ${periodLabel}`}
      className="relative w-full overflow-hidden rounded-feature surface-hero p-5 text-white shadow-bento sm:p-6 print:break-inside-avoid print:p-3"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/90 print:text-[8pt]">
        Ringkasan {periodLabel} · {scopeLabel(report.scope)} · {report.transactionCount} transaksi
      </p>
      <p className="mt-2 text-xs font-medium text-white/85 print:mt-0.5 print:text-[7pt]">Pengeluaran</p>
      <p className="financial-value mt-0.5 whitespace-nowrap text-[clamp(1.6rem,7vw,2.5rem)] font-bold tracking-tight print:text-2xl">
        <AnimatedAmount amountMinor={cashflow.expenseMinor} />
      </p>
      <p className="mt-1 text-xs text-white/85 print:text-[7pt]">
        {deltaCopy(expenseDelta, "periode sebelumnya")}
        {expenseDeltaPercent !== null && expenseDelta !== 0
          ? ` (${formatChangePercent(expenseDeltaPercent)})`
          : ""}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2 print:mt-2 print:gap-1">
        <div className="min-w-0 rounded-2xl bg-black/15 p-3 print:bg-white/10 print:p-1.5">
          <p className="text-[11px] font-medium text-white/85 print:text-[7pt]">Pemasukan</p>
          <p className="financial-value mt-1 min-w-0 break-words text-base font-bold tabular-nums sm:text-lg print:mt-0.5 print:text-xs">
            <AnimatedAmount amountMinor={cashflow.incomeMinor} />
          </p>
        </div>
        <div className="min-w-0 rounded-2xl bg-black/15 p-3 print:bg-white/10 print:p-1.5">
          <p className="text-[11px] font-medium text-white/85 print:text-[7pt]">Sisa akhir</p>
          <p className="financial-value mt-1 min-w-0 break-words text-base font-bold tabular-nums sm:text-lg print:mt-0.5 print:text-xs">
            <AnimatedAmount amountMinor={report.closingMinor} />
          </p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-1 gap-2 border-t border-white/15 pt-3 sm:grid-cols-3 print:mt-1 print:gap-1 print:pt-1">
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-white/75 print:text-[6pt]">
            {surplusLabel}
          </dt>
          <dd className="financial-value mt-0.5 text-sm font-bold tabular-nums print:text-[8pt]">
            <AnimatedAmount amountMinor={cashflow.surplusMinor} signed />
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-white/75 print:text-[6pt]">
            Rasio tersimpan
          </dt>
          <dd className="financial-value mt-0.5 text-sm font-bold tabular-nums print:text-[8pt]">
            {cashflow.savingsRatio === null ? "Belum tersedia" : percentLabel(cashflow.savingsRatio)}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="text-[10px] font-semibold uppercase tracking-wider text-white/75 print:text-[6pt]">
            Rata-rata keluar/hari
          </dt>
          <dd className="financial-value mt-0.5 text-sm font-bold tabular-nums print:text-[8pt]">
            {cashflow.avgDailyExpenseMinor === null ? (
              "Belum tersedia"
            ) : (
              <AnimatedAmount amountMinor={cashflow.avgDailyExpenseMinor} />
            )}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-white/80 print:mt-1 print:text-[7pt]">
        Transfer antar dompet tidak dihitung sebagai pemasukan atau pengeluaran.
      </p>

      <details className="mt-3 rounded-2xl border border-white/15 bg-black/10 p-3 print:hidden">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-white">
          Rincian pemasukan
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </summary>
        <IncomeBreakdownRows rows={incomeRows} totalMinor={income.totalMinor} />
        <Link
          href={incomeHref}
          className="mt-2 inline-flex min-h-11 w-full items-center justify-center rounded-full border border-white/25 px-4 text-sm font-semibold text-white hover:bg-white/10 sm:w-auto"
        >
          Lihat semua pemasukan
        </Link>
      </details>
      <div className="mt-3 hidden rounded-2xl border border-white/15 bg-black/10 p-3 print:block">
        <p className="text-sm font-semibold text-white print:text-[8pt]">Rincian pemasukan</p>
        <IncomeBreakdownRows rows={incomeRows} totalMinor={income.totalMinor} />
      </div>
    </section>
  );
}

function basisBadgeCopy(basisSource: ReportBasisSource, basisMonths: number): string | null {
  if (basisSource === "history_3m") return "Data 3 bulan lengkap";
  if (basisSource === "history_partial") return `Estimasi · ${basisMonths}/3 bulan`;
  if (basisSource === "current_period") return "Estimasi awal · 1/3 bulan";
  return null;
}

function basisNoteCopy(basisSource: ReportBasisSource, basisMonths: number): string | null {
  if (basisSource === "history_partial") {
    return `Berdasarkan rata-rata ${basisMonths} bulan terakhir (${basisMonths}/3 menuju acuan stabil).`;
  }
  if (basisSource === "current_period") {
    return "Estimasi awal dari periode berjalan (1/3 bulan menuju acuan stabil).";
  }
  return null;
}

function BasisBadge({
  basisSource,
  basisMonths,
}: {
  basisSource: ReportBasisSource;
  basisMonths: number;
}) {
  const label = basisBadgeCopy(basisSource, basisMonths);
  if (!label) return null;
  return (
    <span
      className={cn(
        "rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        basisSource === "history_3m"
          ? "border-success-border bg-success-bg text-green"
          : "border-card-border bg-surface-subtle text-ink-2",
      )}
    >
      {label}
    </span>
  );
}

function BasisNote({
  basisSource,
  basisMonths,
  className,
}: {
  basisSource: ReportBasisSource;
  basisMonths: number;
  className?: string;
}) {
  const note = basisNoteCopy(basisSource, basisMonths);
  if (!note) return null;
  return <p className={cn("mt-1 text-xs text-ink-3", className)}>{note}</p>;
}

export function BatasAmanCard({
  intelligence,
  periodLabel,
  expenseHref,
  categoryHref,
}: {
  intelligence: ReportIntelligenceDTO;
  periodLabel: string;
  expenseHref: string;
  categoryHref: (category: string) => string;
}) {
  const { safety } = intelligence;
  const closed = safety.remainingDays === 0;
  const emergency = safety.emergency;
  const emergencyBar = emergency.coveragePercent === null ? 0 : Math.min(100, emergency.coveragePercent);
  const installmentBasis =
    intelligence.installment.basisSource !== "none" ? intelligence.installment : safety;

  return (
    <section aria-labelledby="safety-title" className="rounded-3xl border border-card-border bg-card p-5 shadow-bento sm:p-6 print:break-inside-avoid print:p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="safety-title" className="text-lg font-semibold text-ink print:text-sm">Batas aman</h2>
          <BasisNote basisSource={safety.basisSource} basisMonths={safety.basisMonths} />
        </div>
        <BasisBadge basisSource={safety.basisSource} basisMonths={safety.basisMonths} />
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-3 print:mt-2 print:gap-3">
        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">Laju belanja</h3>
          <p className="financial-value mt-1 text-2xl font-bold tabular-nums text-ink">
            {safety.budget.available && safety.budget.safeDailyMinor !== null ? (
              <AnimatedAmount amountMinor={safety.budget.safeDailyMinor} />
            ) : (
              "Belum tersedia"
            )}
            {safety.budget.available ? <span className="ml-1 text-sm font-semibold text-ink-2">/hari</span> : null}
          </p>
          {safety.budget.available &&
          safety.budget.amountMinor !== null &&
          safety.budget.spentMinor !== null &&
          safety.budget.remainingMinor !== null ? (
            <p className="mt-1 text-xs text-ink-3">
              Anggaran {formatIDR(safety.budget.amountMinor)}, terpakai {formatIDR(safety.budget.spentMinor)};{" "}
              {safety.budget.remainingMinor < 0
                ? `melebihi anggaran ${formatIDR(Math.abs(safety.budget.remainingMinor))}`
                : `tersisa ${formatIDR(safety.budget.remainingMinor)}`} untuk {safety.remainingDays} hari.
            </p>
          ) : (
            <p className="mt-1 text-xs text-ink-3">{budgetReasonCopy(safety.budget.unavailableReason)}</p>
          )}
          <p className="mt-1 text-xs text-ink-3">
            Rata-rata aktual{" "}
            <strong className="font-semibold text-ink">
              {safety.avgDailyExpenseMinor === null ? "belum tersedia" : `${formatIDR(safety.avgDailyExpenseMinor)}/hari`}
            </strong>
            {closed ? "." : `, ${safety.remainingDays} hari tersisa.`}
          </p>
          {!closed && safety.projectedExpenseMinor !== null ? (
            <p className="mt-1 text-xs text-ink-3">
              Estimasi akhir periode <strong className="font-semibold text-ink">{formatIDR(safety.projectedExpenseMinor)}</strong>.
            </p>
          ) : null}
          {closed ? (
            <p className="mt-1 text-xs text-ink-3">Total periode {formatIDR(intelligence.cashflow.expenseMinor)}.</p>
          ) : null}
          {safety.baselineExpenseMinor !== null && safety.baselineExpenseMinor > 0 ? (
            <p className="mt-1 text-xs text-ink-3">
              {safety.basisSource === "history_3m"
                ? "Acuan 3 bulan"
                : safety.basisSource === "history_partial"
                  ? `Acuan ${safety.basisMonths} bulan`
                  : "Acuan awal"}{" "}
              <strong className="font-semibold text-ink">
                {formatIDR(Math.round(safety.baselineExpenseMinor / Math.max(1, safety.totalDays)))}
              </strong>
              /hari.
            </p>
          ) : null}
        </div>

        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">Ketahanan saldo</h3>
          <p className="financial-value mt-1 text-2xl font-bold tabular-nums text-ink">
            {safety.runwayMonths === null ? "Belum tersedia" : `${safety.runwayMonths.toString().replace(".", ",")} bulan`}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            {safety.runwayMonths === null
              ? "Catat pengeluaran pertama untuk melihat estimasi awal."
              : "Jika pemasukan terhenti, saldo cukup sekitar periode ini."}
          </p>
        </div>

        <div className="min-w-0">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">Dana darurat</h3>
          <p className="financial-value mt-1 text-2xl font-bold tabular-nums text-ink">
            {emergency.available && emergency.coveragePercent !== null
              ? `${emergency.coveragePercent}%`
              : "Belum tersedia"}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-bar-track" aria-hidden="true">
            <div className="h-full rounded-full bg-green" style={{ width: `${emergencyBar}%` }} />
          </div>
          <p className="mt-1 text-xs text-ink-3">Cakupan saldo tercatat, belum disisihkan khusus.</p>
          {emergency.available && emergency.targetMinor !== null ? (
            <>
              <p className="mt-1 text-xs text-ink-3">
                Acuan {emergency.multiplier}× rata-rata pengeluaran{" "}
                {safety.basisSource === "history_3m"
                  ? "3 bulan"
                  : safety.basisSource === "history_partial"
                    ? `${safety.basisMonths} bulan`
                    : "periode berjalan"}
                , {formatIDR(emergency.targetMinor)}.
              </p>
              <p className="mt-1 text-xs font-medium text-ink-2">
                {emergency.gapMinor !== null && emergency.gapMinor > 0
                  ? `Kurang ${formatIDR(emergency.gapMinor)} dari target.`
                  : `Melebihi ${formatIDR(emergency.surplusMinor ?? 0)} dari target.`}
              </p>
            </>
          ) : (
            <p className="mt-1 text-xs text-ink-3">Catat pengeluaran pertama untuk melihat estimasi awal.</p>
          )}
        </div>
      </div>
      <div className="mt-5 border-t border-row-divider pt-5 print:mt-2 print:pt-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">Ruang cicilan</h3>
            <p className="mt-0.5 text-xs text-ink-3">Perkiraan batas cicilan bulanan dari riwayat keuangan.</p>
          </div>
          <BasisBadge basisSource={installmentBasis.basisSource} basisMonths={installmentBasis.basisMonths} />
        </div>
        <InstallmentAnalysis
          intelligence={intelligence}
          periodLabel={periodLabel}
          expenseHref={expenseHref}
          categoryHref={categoryHref}
        />
      </div>
    </section>
  );
}

function CompositionDonut({
  categories,
  totalMinor,
}: {
  categories: ReportCategorySignalDTO[];
  totalMinor: number;
}) {
  const slices = categories.filter((category) => category.amountMinor > 0);
  const circumference = 2 * Math.PI * 35;
  const renderedSlices = slices.reduce(
    (result, slice) => {
      const length = totalMinor > 0 ? (slice.amountMinor / totalMinor) * circumference : 0;
      return {
        offset: result.offset + length,
        rows: [...result.rows, { slice, length, offset: result.offset }],
      };
    },
    { offset: 0, rows: [] as Array<{ slice: ReportCategorySignalDTO; length: number; offset: number }> },
  ).rows;

  return (
    <div className="relative mx-auto aspect-square w-36 shrink-0 sm:mx-0 print:w-24" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r="35" fill="none" stroke="var(--color-bar-track)" strokeWidth="16" />
        {renderedSlices.map(({ slice, length, offset }) => (
          <circle
            key={slice.name || "uncategorized"}
            cx="50"
            cy="50"
            r="35"
            fill="none"
            stroke={colorForCategory(slice.name)}
            strokeWidth="16"
            strokeDasharray={`${length} ${circumference - length}`}
            strokeDashoffset={-offset}
          />
        ))}
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-3">Total keluar</span>
        <span className="financial-value text-xs font-bold text-ink">{formatIDR(totalMinor)}</span>
      </span>
    </div>
  );
}

function CategoryChange({ category }: { category: ReportCategorySignalDTO }) {
  const useAverage = category.changeVsAvgMinor !== null;
  const change = useAverage ? category.changeVsAvgMinor : category.changeMinor;
  const changePercent = useAverage ? category.changeVsAvgPercent : category.changePercent;
  if (change === null) {
    return <span className="text-xs text-ink-3">Belum ada pembanding.</span>;
  }
  if (change === 0) {
    return <span className="text-xs text-ink-3">Sama dengan {useAverage ? "rata-rata 3 bulan" : "periode sebelumnya"}.</span>;
  }
  const up = change > 0;
  const percent = formatChangePercent(changePercent);
  return (
    <span className={cn("text-xs font-medium tabular-nums", up ? "text-warning" : "text-green")}>
      {up ? "▲" : "▼"} {formatSignedIDR(change)}
      {percent ? ` (${percent})` : ""} dari {useAverage ? "rata-rata 3 bulan" : "periode sebelumnya"}
    </span>
  );
}

export function PengeluaranPerhatianCard({
  intelligence,
  periodLabel,
  expenseHref,
  categoryHref,
}: {
  intelligence: ReportIntelligenceDTO;
  periodLabel: string;
  expenseHref: string;
  categoryHref: (category: string) => string;
}) {
  const { expenses } = intelligence;
  const categories = expenses.categories;
  /* Zero-current categories stay in the DTO for comparisons but not the chart. */
  const visibleCategories = categories.filter((category) => category.amountMinor > 0);
  const priority = pickPriorityCategory(categories);
  const priorityLabel = priority ? categoryLabel(priority.category.name) : null;

  return (
    <section aria-labelledby="expenses-title" className="rounded-3xl border border-card-border bg-card p-5 shadow-bento sm:p-6 print:break-inside-avoid print:p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="expenses-title" className="text-lg font-semibold text-ink print:text-sm">Pengeluaran & perhatian</h2>
        <span className="text-xs text-ink-3">{periodLabel}</span>
      </div>

      {expenses.totalMinor === 0 ? (
        <p className="mt-3 text-sm text-ink-3">Belum ada pengeluaran pada periode ini.</p>
      ) : (
        <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-center print:mt-2">
          <CompositionDonut categories={visibleCategories} totalMinor={expenses.totalMinor} />
          <ul className="min-w-0 flex-1 space-y-3" aria-label="Komposisi pengeluaran per kategori">
            {visibleCategories.map((category) => (
              <li key={category.name || "uncategorized"} className="min-w-0">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: colorForCategory(category.name) }}
                    />
                    <span className="truncate text-sm font-semibold text-ink">{categoryLabel(category.name)}</span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-3">{percentLabel(category.sharePercent)}</span>
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatIDR(category.amountMinor)}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-bar-track" aria-hidden="true">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(2, category.sharePercent)}%`, backgroundColor: colorForCategory(category.name) }}
                  />
                </div>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                  <CategoryChange category={category} />
                  <span className="text-xs text-ink-3">{category.count} transaksi</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-5 border-t border-row-divider pt-4 print:mt-2 print:pt-2">
        <h3 className="text-sm font-semibold text-ink">Perlu diperhatikan</h3>
        <ul className="mt-2 space-y-3">
          {priority && priorityLabel ? (
            <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-subtle p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  {priorityLabel} naik {formatSignedIDR(priority.changeMinor)}
                  {formatChangePercent(priority.changePercent) ? ` (${formatChangePercent(priority.changePercent)})` : ""}
                </p>
                <p className="mt-0.5 text-xs text-ink-3">
                  Dibandingkan {priority.basis === "avg3m" ? "rata-rata tiga bulan" : "periode sebelumnya"}.
                </p>
              </div>
              <Link
                href={priority.category.name ? categoryHref(priority.category.name) : expenseHref}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 text-sm font-semibold text-green hover:bg-mint sm:w-auto"
              >
                Tinjau {priority.category.count} transaksi
              </Link>
            </li>
          ) : null}

          {expenses.recurring.length > 0 ? (
            <li className="rounded-2xl bg-surface-subtle p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Repeat className="h-4 w-4 text-ink-2" aria-hidden="true" />
                    {expenses.recurring.length} pola pembayaran rutin · {formatIDR(expenses.recurringTotalMinor)}/bln
                  </p>
                  <p className="mt-0.5 text-xs text-ink-3">Pola histori, bukan konfirmasi tagihan.</p>
                </div>
              </div>
              <details className="mt-2">
                <summary className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-2 text-sm font-semibold text-green hover:bg-mint">
                  Lihat pola
                </summary>
                <ul className="mt-1 space-y-1">
                  {expenses.recurring.map((pattern) => (
                    <li key={pattern.label} className="flex items-center justify-between gap-2 text-xs text-ink-2">
                      <span className="min-w-0 truncate">{pattern.label}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatIDR(pattern.amountMinor)} · {pattern.months} bulan
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ) : null}

          {expenses.other && expenses.other.amountMinor > 0 ? (
            <li className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-subtle p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  Lainnya {percentLabel(expenses.other.sharePercent)} · {formatIDR(expenses.other.amountMinor)}
                </p>
                <p className="mt-0.5 text-xs text-ink-3">{expenses.other.count} transaksi, lihat komposisinya di atas.</p>
              </div>
              <Link
                href={categoryHref("other")}
                className="inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 text-sm font-semibold text-green hover:bg-mint sm:w-auto"
              >
                Lihat transaksi Lainnya
              </Link>
            </li>
          ) : null}

          {!priority && expenses.recurring.length === 0 && !expenses.other ? (
            <li className="text-sm text-ink-3">Belum ada sinyal yang perlu diperhatikan pada periode ini.</li>
          ) : null}
        </ul>
      </div>

      <Link
        href={expenseHref}
        className="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full px-4 text-sm font-semibold text-green hover:bg-mint sm:w-auto print:hidden"
      >
        Lihat semua pengeluaran
      </Link>
    </section>
  );
}

function InstallmentAnalysis({
  intelligence,
  periodLabel,
  expenseHref,
  categoryHref,
}: {
  intelligence: ReportIntelligenceDTO;
  periodLabel: string;
  expenseHref: string;
  categoryHref: (category: string) => string;
}) {
  const [debtRaw, setDebtRaw] = useState("");
  const existingDebt = parseExistingDebt(debtRaw);
  const capacity = intelligence.installment.available
    ? computeInstallmentCapacity(intelligence.installment, existingDebt)
    : null;
  const priority = pickPriorityCategory(intelligence.expenses.categories);
  const priorityLabel = priority ? categoryLabel(priority.category.name) : null;
  const recurring = intelligence.expenses.recurring;
  const { cashflow } = intelligence;
  const displayBasis =
    intelligence.installment.basisSource !== "none" ? intelligence.installment : intelligence.safety;

  const headline = cashflow.surplusMinor >= 0
    ? `Surplus ${formatIDR(cashflow.surplusMinor)}.`
    : `Defisit ${formatIDR(Math.abs(cashflow.surplusMinor))}.`;
  const paceCopy = intelligence.safety.remainingDays > 0 && cashflow.avgDailyExpenseMinor !== null
    ? ` Jaga belanja sekitar ${formatIDR(cashflow.avgDailyExpenseMinor)}/hari.`
    : "";

  return (
    <div className="mt-3">
      <p className="text-[15px] font-semibold text-ink">
        {headline}
        {paceCopy}
      </p>

      {capacity ? (
        <div className="mt-4 space-y-4">
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-2xl bg-surface-subtle p-3">
              <p className="text-xs font-semibold text-ink-2">Batas aman (disarankan)</p>
              <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1">
                <span className="financial-value min-w-0 text-lg font-bold tabular-nums text-green sm:text-xl">
                  <ResponsiveIDR amountMinor={capacity.safeMaxMinor} />
                </span>
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-ink-2">/bln</span>
              </div>
              <p className="mt-1 text-xs text-ink-3">
                {capacity.limitingFactor === "income"
                  ? "Dibatasi plafon 30% penghasilan setelah cicilan aktif."
                  : "Dibatasi 50% surplus terendah tiga bulan agar ruang tabungan terjaga."}
              </p>
            </div>
            <div className="min-w-0 rounded-2xl bg-surface-subtle p-3">
              <p className="text-xs font-semibold text-ink-2">Batas toleransi</p>
              <div className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-1">
                <span className="financial-value min-w-0 text-lg font-bold tabular-nums text-ink sm:text-xl">
                  <ResponsiveIDR amountMinor={capacity.toleranceMaxMinor} />
                </span>
                <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-ink-2">/bln</span>
              </div>
              <p className="mt-1 text-xs text-ink-3">Batas atas perencanaan, bukan angka yang disarankan.</p>
            </div>
          </div>

          {capacity.safeMaxMinor === 0 ? (
            <p className="text-sm font-semibold text-warning">
              Cicilan aktif sudah mencapai batas aman. Tunda cicilan baru terlebih dahulu.
            </p>
          ) : (
            <p className="text-sm text-ink-2">
              Uji ketahanan (+10% pengeluaran): arus kas masih {capacity.stressLeftoverMinor >= 0 ? "surplus" : "defisit"}{" "}
              <strong className={cn("max-w-full break-words font-semibold tabular-nums", capacity.stressLeftoverMinor >= 0 ? "text-green" : "text-warning")}>
                <ResponsiveIDR amountMinor={capacity.stressLeftoverMinor} signed />
                <wbr aria-hidden="true" />/bln
              </strong>.
            </p>
          )}
        </div>
      ) : (
        <div className="mt-4 rounded-2xl bg-surface-subtle p-3">
          <p className="text-sm font-semibold text-ink">
            {intelligence.safety.basisSource === "none"
              ? "Belum ada estimasi awal."
              : "Pemasukan belum tercatat untuk estimasi cicilan."}
          </p>
          <p className="mt-1 text-xs text-ink-3">
            {intelligence.safety.basisSource === "none"
              ? "Catat transaksi pertama untuk melihat estimasi awal."
              : "Catat pemasukan agar estimasi awal ruang cicilan bisa dihitung."}
          </p>
        </div>
      )}

      <div className="mt-4">
        <label htmlFor="existing-debt-input" className="text-sm font-semibold text-ink">
          Cicilan aktif saat ini (opsional, Rp/bulan)
        </label>
        <input
          id="existing-debt-input"
          type="text"
          inputMode="numeric"
          value={debtRaw}
          onChange={(event) => setDebtRaw(event.target.value)}
          aria-describedby="existing-debt-help"
          placeholder="0"
          className="mt-1 min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm text-ink placeholder:text-placeholder focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
        />
        <div className="mt-2 flex flex-wrap gap-2">
          {[0, 1_000_000, 2_000_000, 3_500_000].map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={existingDebt === preset}
              onClick={() => setDebtRaw(preset === 0 ? "" : String(preset))}
              className={cn(
                "min-h-11 rounded-full px-3.5 text-xs font-semibold transition-colors",
                existingDebt === preset
                  ? "bg-brand-green text-white"
                  : "border border-card-border bg-card text-ink-2 hover:bg-surface-subtle",
              )}
            >
              {preset === 0 ? "Rp 0" : preset === 3_500_000 ? "Rp 3,5 jt" : `Rp ${preset / 1_000_000} jt`}
            </button>
          ))}
        </div>
        <p id="existing-debt-help" className="mt-1 text-xs text-ink-3">
          Isi total cicilan berjalan untuk melihat sisa batas aman. Nilai tidak disimpan.
        </p>
      </div>

      <details className="mt-3 rounded-2xl border border-card-border p-3">
        <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-ink">
          Cara hitung & riwayat 3 bulan
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </summary>
        <div className="mt-2 space-y-2 text-xs text-ink-2">
          <BasisNote
            basisSource={displayBasis.basisSource}
            basisMonths={displayBasis.basisMonths}
            className="mt-0"
          />
          <p>
            Batas aman memakai nilai terendah dari 30% rata-rata pemasukan setelah cicilan aktif dan 50% surplus
            terendah {intelligence.installment.basisSource === "history_3m" ? "tiga bulan" : "riwayat tersedia"}.
            Batas toleransi memakai 35% dan 60%.
          </p>
          <p>Uji ketahanan mengurangi surplus dengan kenaikan pengeluaran 10% dan batas aman.</p>
          <p>Estimasi perencanaan pribadi, bukan persetujuan kredit.</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[20rem] border-collapse text-left">
              <caption className="sr-only">Riwayat tiga bulan sebelum {periodLabel}</caption>
              <thead>
                <tr className="text-[11px] uppercase tracking-wide text-ink-3">
                  <th scope="col" className="py-1 pr-2 font-semibold">Bulan</th>
                  <th scope="col" className="py-1 pr-2 text-right font-semibold">Masuk</th>
                  <th scope="col" className="py-1 pr-2 text-right font-semibold">Keluar</th>
                  <th scope="col" className="py-1 text-right font-semibold">Surplus</th>
                </tr>
              </thead>
              <tbody>
                {intelligence.history.map((month) => (
                  <tr key={month.month} className="border-t border-row-divider">
                    <td className="py-1.5 pr-2">{month.hasData ? monthLabel(month.month) : "Belum ada data"}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{month.hasData ? formatIDR(month.incomeMinor) : "-"}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums">{month.hasData ? formatIDR(month.expenseMinor) : "-"}</td>
                    <td className="py-1.5 text-right font-semibold tabular-nums text-green">
                      {month.hasData ? formatSignedIDR(month.surplusMinor) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-row-divider pt-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">Tindakan disarankan</h3>
          <p className="mt-0.5 text-xs text-ink-3">
            {priority && priorityLabel
              ? `Periksa kenaikan ${priorityLabel} dari ${priority.basis === "avg3m" ? "rata-rata tiga bulan" : "periode sebelumnya"}.`
              : recurring.length > 0
                ? "Pastikan pembayaran berulang masih diperlukan."
                : "Belum ada lonjakan kategori yang perlu ditindaklanjuti."}
          </p>
        </div>
        <Link
          href={priority && priority.category.name ? categoryHref(priority.category.name) : expenseHref}
          className="inline-flex min-h-11 w-full items-center justify-center rounded-full border border-card-border px-4 text-sm font-semibold text-green hover:bg-mint sm:w-auto"
        >
          {priority && priorityLabel ? `Tinjau ${priority.category.count} transaksi ${priorityLabel}` : "Lihat semua pengeluaran"}
        </Link>
      </div>
    </div>
  );
}

const detailDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Jakarta",
});

function monthLabel(month: string): string {
  const [year, value] = month.split("-").map(Number);
  if (!year || !value) return month;
  return new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "Asia/Jakarta" })
    .format(new Date(Date.UTC(year, value - 1, 1, 12)));
}

export function SaldoPergerakanCard({
  report,
  periodLabel,
  isCurrentMonth,
  scopeLabel: scope,
  hasWalletSelection,
  chartKey,
}: {
  report: MonthlyReportDTO;
  periodLabel: string;
  isCurrentMonth: boolean;
  scopeLabel: "semua" | "bersama" | "pribadi";
  hasWalletSelection: boolean;
  chartKey: string;
}) {
  const hasNewWallet = report.newWalletOpeningMinor !== 0;
  const hasTransferIn = report.transferInMinor !== 0;
  const hasTransferOut = report.transferOutMinor !== 0;
  const hasTransfer = hasTransferIn || hasTransferOut;
  const today = todayJakarta();
  const dailyRows = isCurrentMonth
    ? report.dailyBalances.filter((point) => point.date <= today)
    : report.dailyBalances;

  return (
    <section aria-labelledby="balance-title" className="print:break-inside-avoid">
      <div className="rounded-3xl border border-card-border bg-card p-5 shadow-bento sm:p-6 print:p-3">
        <h2 id="balance-title" className="text-lg font-semibold text-ink print:text-sm">Saldo & pergerakan</h2>

        <div className="mt-4 grid gap-5 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:items-start md:gap-6 print:mt-2 print:grid-cols-1 print:gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-ink print:text-[9pt]">Jejak saldo</h3>
            <dl className="mt-3 divide-y divide-row-divider border-t border-row-divider print:mt-1">
              <TraceRow label="Saldo awal" value={report.openingMinor} />
              {hasNewWallet ? <TraceRow label="Saldo awal dompet baru" value={report.newWalletOpeningMinor} sign="+" /> : null}
              <TraceRow label="Masuk" value={report.moneyInMinor} sign="+" />
              {hasTransferIn ? <TraceRow label="Transfer masuk (antar dompet)" value={report.transferInMinor} sign="+" /> : null}
              <TraceRow label="Keluar" value={report.moneyOutMinor} sign="−" />
              {hasTransferOut ? <TraceRow label="Transfer keluar (antar dompet)" value={report.transferOutMinor} sign="−" /> : null}
              <div className="flex items-center justify-between gap-3 border-t-2 border-card-border bg-surface-subtle px-3 py-3 print:px-2 print:py-1.5">
                <dt className="text-sm font-bold text-ink">Saldo akhir</dt>
                <dd className="whitespace-nowrap text-xl font-bold tabular-nums text-ink print:text-base">
                  <AnimatedAmount amountMinor={report.closingMinor} />
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-ink-3">Saldo akhir adalah hasil penambahan dan pengurangan di atas.</p>
            {hasTransfer ? (
              <p className="mt-1 text-xs text-ink-3">
                {hasWalletSelection
                  ? "Transfer antar-dompet yang seluruh sisinya ada di pilihan saling meniadakan. Jika dompet pasangan tidak dipilih, nilainya dihitung sebagai masuk atau keluar sesuai sisi dompet yang dipilih."
                  : report.scope === "ALL"
                    ? "Transfer antar-dompet yang kedua sisinya dapat diakses saling meniadakan. Transfer dengan sisi pasangan di luar akses hanya menampilkan sisi yang dapat diakses."
                    : `Transfer antar-dompet dalam cakupan ${report.scope === "SHARED" ? "Bersama" : "Pribadi"} saling meniadakan. Transfer dengan sisi pasangan di cakupan lain dihitung pada sisi ${report.scope === "SHARED" ? "Bersama" : "Pribadi"} yang terlihat.`}
              </p>
            ) : null}
          </div>

          <div className="min-w-0 border-t border-row-divider pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0 print:border-l-0 print:border-t print:pl-0 print:pt-3">
            <h3 className="text-sm font-semibold text-ink print:text-[9pt]">Saldo harian</h3>
            <BalanceMovementChart
              key={chartKey}
              embedded
              data={report.dailyBalances}
              monthLabel={periodLabel}
              isCurrentMonth={isCurrentMonth}
              scopeLabel={scope}
            />
          </div>
        </div>

        <details className="mt-5 border-t border-row-divider pt-4 print:mt-2 print:pt-2">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-sm font-semibold text-ink">
            Rincian saldo harian
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </summary>
          {dailyRows.length === 0 ? (
            <p className="mt-2 text-sm text-ink-3">Belum ada hari pada periode ini.</p>
          ) : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[18rem] border-collapse text-left text-sm">
                <caption className="sr-only">Saldo akhir setiap hari pada {periodLabel}</caption>
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-ink-3">
                    <th scope="col" className="py-1 pr-2 font-semibold">Tanggal</th>
                    <th scope="col" className="py-1 text-right font-semibold">Saldo akhir</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyRows.map((point) => (
                    <tr key={point.date} className="border-t border-row-divider">
                      <td className="py-1.5 pr-2 text-ink-2">{formatDetailDate(point.date)}</td>
                      <td className="py-1.5 text-right font-semibold tabular-nums text-ink">{formatIDR(point.closingMinor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </details>
      </div>
    </section>
  );
}

function formatDetailDate(date: string): string {
  const value = new Date(`${date}T12:00:00+07:00`);
  return Number.isNaN(value.getTime()) ? date : detailDateFormatter.format(value);
}

function TraceRow({
  label,
  value,
  sign = "",
}: {
  label: string;
  value: number;
  sign?: "+" | "−" | "";
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 print:px-2 print:py-1">
      <dt className="min-w-0 text-sm text-ink-2 print:text-[8pt]">{label}</dt>
      <dd className="whitespace-nowrap text-base font-semibold tabular-nums text-ink print:text-[9pt]">
        {sign ? `${sign} ` : ""}
        {formatIDR(value)}
      </dd>
    </div>
  );
}
