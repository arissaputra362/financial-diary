"use client";

import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { formatDateLabel } from "@/lib/dates";
import { formatIDR, formatSignedIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { MonthlyBudgetDTO } from "@/types/api";
import type { AdjustmentChange } from "./adjustmentMath";

export interface AdjustmentConfirmSheetProps {
  open: boolean;
  changes: AdjustmentChange[];
  occurredAt: string;
  sharedBudget: MonthlyBudgetDTO | null;
  personalBudget: MonthlyBudgetDTO | null;
  includeInBudget: boolean;
  onIncludeChange: (value: boolean) => void;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}

function budgetLine(label: string, budget: MonthlyBudgetDTO | null, outflow: number): string {
  if (!budget || !budget.isSet || budget.remainingMinor === null) {
    return `${label}: budget belum diatur`;
  }
  const after = budget.remainingMinor - outflow;
  const afterLabel = after < 0 ? `Lewat ${formatIDR(Math.abs(after))}` : formatIDR(after);
  return `${label}: ${formatIDR(budget.remainingMinor)} → ${afterLabel}`;
}

export function AdjustmentConfirmSheet({
  open,
  changes,
  occurredAt,
  sharedBudget,
  personalBudget,
  includeInBudget,
  onIncludeChange,
  saving,
  error,
  onClose,
  onConfirm,
}: AdjustmentConfirmSheetProps) {
  const outPersonal = changes
    .filter((change) => change.diff < 0 && change.wallet.scope === "PERSONAL")
    .reduce((sum, change) => sum + Math.abs(change.diff), 0);
  const outShared = changes
    .filter((change) => change.diff < 0 && change.wallet.scope === "SHARING")
    .reduce((sum, change) => sum + Math.abs(change.diff), 0);
  const hasMoneyOut = outPersonal > 0 || outShared > 0;
  const impactLines: string[] = [];
  if (outPersonal > 0) impactLines.push(budgetLine("Budget Pribadi", personalBudget, outPersonal));
  if (outShared > 0) impactLines.push(budgetLine("Budget Bersama", sharedBudget, outShared));

  return (
    <MotionSheet
      open={open}
      onClose={saving ? () => undefined : onClose}
      busy={saving}
      ariaLabelledBy="adjustment-confirm-title"
      zIndexClassName="z-[80]"
      panelClassName="max-w-lg p-5 sm:p-6"
    >
      {({ requestClose }) => (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="adjustment-confirm-title" className="text-lg font-semibold tracking-tight text-ink">
                Tinjau penyesuaian saldo
              </h2>
              <p className="mt-1 text-xs text-ink-3">
                {changes.length} transaksi otomatis akan dibuat pada {formatDateLabel(occurredAt)}.
              </p>
            </div>
            <button
              type="button"
              onClick={requestClose}
              disabled={saving}
              aria-label="Tutup"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle disabled:cursor-not-allowed"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-4 divide-y divide-row-divider rounded-2xl border border-card-border bg-card">
            {changes.map((change) => (
              <div key={change.wallet.id} className="flex items-start justify-between gap-3 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-ink">{change.wallet.name}</p>
                  <p className="mt-0.5 text-xs tabular-nums text-ink-2">
                    {formatIDR(change.oldBalance)} → {formatIDR(change.newBalance)}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-3">Catatan: {change.note}</p>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className={cn(
                      "inline-block rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums",
                      change.diff > 0 ? "bg-mint text-green" : "bg-expense-soft text-expense",
                    )}
                  >
                    {formatSignedIDR(change.diff)}
                  </span>
                  <p className="mt-1 text-[11px] text-ink-3">
                    {change.diff > 0 ? "Uang masuk" : "Uang keluar"}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {hasMoneyOut ? (
            <div className="mt-4">
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-ink-2">
                Dampak ke budget bulan ini
              </p>
              <div className="space-y-2" role="group" aria-label="Dampak ke budget bulan ini">
                <button
                  type="button"
                  aria-pressed={!includeInBudget}
                  onClick={() => onIncludeChange(false)}
                  className={cn(
                    "flex min-h-12 w-full items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                    !includeInBudget
                      ? "border-green bg-mint ring-1 ring-green"
                      : "border-card-border bg-card hover:bg-surface-subtle",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">
                      Hanya rapikan saldo (Disarankan)
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-ink-2">
                      Sisa budget bulan ini tetap utuh. Cocok bila selisih berasal dari transaksi lama.
                    </span>
                  </span>
                  {!includeInBudget ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-green" aria-hidden="true" />
                  ) : null}
                </button>
                <button
                  type="button"
                  aria-pressed={includeInBudget}
                  onClick={() => onIncludeChange(true)}
                  className={cn(
                    "flex min-h-12 w-full items-start justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                    includeInBudget
                      ? "border-green bg-mint ring-1 ring-green"
                      : "border-card-border bg-card hover:bg-surface-subtle",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-ink">Kurangi budget bulan ini</span>
                    <span className="mt-1 block text-xs leading-relaxed tabular-nums text-ink-2">
                      {impactLines.join(" · ")}
                    </span>
                  </span>
                  {includeInBudget ? (
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-green" aria-hidden="true" />
                  ) : null}
                </button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="mt-4 rounded-xl bg-danger-bg px-4 py-3 text-sm text-danger">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex flex-col-reverse gap-2 border-t border-row-divider pt-4 sm:flex-row sm:justify-end">
            <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={requestClose} disabled={saving}>
              Batal
            </Button>
            <Button
              size="lg"
              className="w-full sm:flex-1"
              onClick={onConfirm}
              isLoading={saving}
              loadingLabel="Menyimpan"
              disabled={changes.length === 0}
            >
              Simpan ({changes.length})
            </Button>
          </div>
        </>
      )}
    </MotionSheet>
  );
}
