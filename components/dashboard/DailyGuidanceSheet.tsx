"use client";

import { Calculator } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { formatIDR } from "@/lib/format";
import type { BudgetDailyGuidanceDTO } from "@/types/api";
import { dailyGuidanceScopeLabel, dailyGuidanceStatusMeta } from "./dailyGuidance";

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <li className="flex items-center justify-between gap-4 border-b border-row-divider py-3 text-sm last:border-b-0">
      <span className="text-ink-2">{label}</span>
      <span className={strong ? "shrink-0 text-right font-bold tabular-nums text-ink" : "shrink-0 text-right font-semibold tabular-nums text-ink"}>
        {value}
      </span>
    </li>
  );
}

export function DailyGuidanceSheet({
  open,
  onClose,
  guidance,
}: {
  open: boolean;
  onClose: () => void;
  guidance: BudgetDailyGuidanceDTO;
}) {
  const scopeLabel = dailyGuidanceScopeLabel(guidance.scope);
  const status = dailyGuidanceStatusMeta(guidance.status);
  const spentBeforeToday = Math.max(0, guidance.spentMinor - guidance.spentTodayMinor);
  const todayRemainingMinor = guidance.todayRemainingMinor ?? 0;
  const todayRemainingText =
    todayRemainingMinor < 0
      ? `Lewat ${formatIDR(Math.abs(todayRemainingMinor))}`
      : formatIDR(todayRemainingMinor);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Cara hitung batas belanja hari ini"
      description={`Perhitungan cakupan ${scopeLabel}. Angka diperbarui otomatis dari transaksimu.`}
    >
      {guidance.isSet ? (
        <>
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-surface-subtle px-4 py-3">
            <p className="text-sm font-semibold text-ink">Status hari ini</p>
            <span className="rounded-full bg-card px-3 py-1 text-xs font-semibold text-ink-2">
              {status.label}
            </span>
          </div>
          <ul className="mt-4 rounded-2xl bg-surface-subtle px-4 py-1">
            <Row label="Budget periode ini" value={formatIDR(guidance.budgetMinor ?? 0)} />
            <Row
              label="Terpakai sebelum hari ini"
              value={formatIDR(spentBeforeToday)}
            />
            <Row
              label="Tagihan rutin belum lunas disisihkan"
              value={formatIDR(guidance.reservedBillsMinor)}
            />
            <Row
              label={`Dibagi ${guidance.remainingDays} sisa hari`}
              value={`Batas ${formatIDR(guidance.dailyStartLimitMinor ?? 0)} per hari`}
            />
            <Row
              label="Sudah dipakai hari ini"
              value={formatIDR(guidance.spentTodayMinor)}
            />
            <Row
              label="Sisa aman hari ini"
              value={todayRemainingText}
              strong
            />
          </ul>
          <p className="mt-4 rounded-2xl bg-mint px-4 py-3 text-sm leading-relaxed text-ink">
            Angka ini hanya panduan, bukan larangan. Kalau hari ini lewat sedikit, besok
            batasnya menyesuaikan dengan sisa budgetmu.
          </p>
        </>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl bg-mint px-4 py-4 text-sm leading-relaxed text-ink">
          <Calculator className="mt-0.5 h-5 w-5 shrink-0 text-green" aria-hidden="true" />
          <p>
            Budget {scopeLabel.toLowerCase()} belum diatur untuk periode ini. Atur dulu di
            halaman Budget supaya batas belanja harian bisa dihitung.
          </p>
        </div>
      )}
    </Sheet>
  );
}
