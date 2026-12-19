"use client";

import { Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { formatDateLabel, todayJakarta } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import type { GoalDTO } from "@/types/api";

/*
  Detail untuk satu target tabungan: progres meter dan tiga aksi berjenjang.
  Pakai MotionSheet yang sama dengan sheet lain, sehingga Escape menutup, Tab
  tertahan di dalam panel, dan fokus kembali ke baris yang membuka sheet.
*/

export interface GoalDetailSheetProps {
  /** `null` merender nada. Sheet dibuka dari baris target yang sudah dimuat. */
  goal: GoalDTO | null;
  onClose: () => void;
  onRecord: (goal: GoalDTO) => void;
  onCorrect: (goal: GoalDTO) => void;
  onDelete: (goal: GoalDTO) => void;
  inert?: boolean;
}

export function GoalDetailSheet({ goal, onClose, onRecord, onCorrect, onDelete, inert }: GoalDetailSheetProps) {
  const isLate = goal !== null && goal.deadline !== null && goal.deadline < todayJakarta();
  const remaining = goal ? Math.max(0, goal.targetAmountMinor - goal.savedAmountMinor) : 0;

  return (
    <MotionSheet
      open={goal !== null}
      onClose={onClose}
      inert={inert}
      ariaLabelledBy="goal-detail-title"
      zIndexClassName="z-[60]"
      panelClassName="max-w-lg p-5 sm:p-6"
    >
      {({ requestClose }) => (goal ? (
        <>
        <div className="flex items-center justify-between gap-3">
          <h2 id="goal-detail-title" className="text-lg font-semibold tracking-tight text-ink">
            {goal.name}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            aria-label="Tutup detail"
            className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {goal.deadline && <p className="mt-1 text-sm text-ink-2">Tenggat {formatDateLabel(goal.deadline)}</p>}
        {isLate && (
          <span data-testid="goal-late-badge" className="mt-1 inline-block rounded-full bg-warning-bg px-2.5 py-0.5 text-[11px] font-semibold text-warning">
            Melewati tenggat {formatDateLabel(goal.deadline as string)}
          </span>
        )}

        <div className="mt-4 rounded-2xl border border-success-border bg-mint p-4">
          <div className="flex items-baseline justify-between gap-8">
            <span className="text-4xl font-bold text-green">{goal.progressPercent}%</span>
            <span className="text-xs text-ink-2">tercapai</span>
          </div>
          <div
            className="mt-2 h-2.5 overflow-hidden rounded-full bg-bar-track"
            role="img"
            aria-label={`${goal.name} ${goal.progressPercent} persen`}
          >
            <div className="h-full rounded-full bg-green transition-all duration-500" style={{ width: `${goal.progressPercent}%` }} />
          </div>
          <p className="mt-2 text-xs text-ink-2">
            <span className="font-bold text-ink">Terkumpul {formatIDR(goal.savedAmountMinor)}</span> dari{" "}
            {formatIDR(goal.targetAmountMinor)}
          </p>
          <p className="mt-1 text-xs text-ink-3">Kurang {formatIDR(remaining)} lagi</p>
        </div>

        <div className="mt-5 flex flex-col gap-2">
          <Button variant="primary" size="sm" className="w-full" onClick={() => onRecord(goal)}>
            Catat progres
          </Button>
          <Button variant="secondary" size="sm" className="w-full" onClick={() => onCorrect(goal)}>
            Koreksi progres
          </Button>
          <button
            type="button"
            onClick={() => onDelete(goal)}
            className="flex w-full min-h-11 items-center justify-center gap-2 rounded-xl border border-transparent bg-transparent px-4 text-sm font-semibold text-danger hover:bg-danger/10"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Hapus target
          </button>
        </div>
        </>
      ) : null)}
    </MotionSheet>
  );
}
