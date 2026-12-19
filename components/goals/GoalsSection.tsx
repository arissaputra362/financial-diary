"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { ChevronRight, Plus, RefreshCw, Target, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { Button } from "@/components/ui/Button";
import { ConfirmActionDialog } from "@/components/ui/ConfirmActionDialog";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { FinnyMascot } from "@/components/brand/FinnyMascot";
import { GoalDetailSheet } from "./GoalDetailSheet";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { isValidMoneyAmount } from "@/lib/money-input";
import { Skeleton } from "@/components/ui/Skeleton";
import { UndoToast } from "@/components/transactions/UndoToast";
import { formatDateLabel, todayJakarta } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import type { GoalDTO, GoalListDTO } from "@/types/api";

/*
  Goals section on /budget (AC-F4-1..AC-F4-4). The server owns every number:
  progressPercent arrives capped, saved amounts change only through the
  delta endpoint, and trashing is a soft delete with a 5-second undo toast
  (separate restore call, AGENTS.md §5).
*/

type TrashListDTO = { rows: GoalDTO[]; nextCursor: string | null };

type AdjustTarget = { id: string; name: string; direction: "add" | "subtract" };

export function GoalsSection() {
  const router = useRouter();
  const [goals, setGoals] = useState<GoalDTO[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const [adjust, setAdjust] = useState<AdjustTarget | null>(null);
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  const [showTrash, setShowTrash] = useState(false);
  const [trash, setTrash] = useState<GoalDTO[] | null>(null);
  const [trashLoading, setTrashLoading] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const [undo, setUndo] = useState<{ id: string; name: string } | null>(null);
  const [goalToTrash, setGoalToTrash] = useState<GoalDTO | null>(null);
  const [trashingId, setTrashingId] = useState<string | null>(null);
  const [detailGoal, setDetailGoal] = useState<GoalDTO | null>(null);

  const reload = useCallback(async () => {
    try {
      const response = await apiRequest<GoalListDTO>("/api/goals");
      if (response.status === 401) {
        router.push("/login");
        return;
      }
      if (!response.ok || !response.data) {
        setLoadError(true);
        return;
      }
      setGoals(response.data.rows);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        await reload();
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [reloadToken, reload]);

  const loadTrash = async () => {
    setTrashLoading(true);
    const response = await apiRequest<TrashListDTO>("/api/goals/trash");
    if (response.ok && response.data) setTrash(response.data.rows);
    setTrashLoading(false);
  };

  const toggleTrash = () => {
    const next = !showTrash;
    setShowTrash(next);
    if (next) void loadTrash();
  };

  const parsedTarget = target ? Number(target) : 0;
  const nameValid = name.trim().length > 0 && name.trim().length <= 80;
  const targetValid = isValidMoneyAmount(parsedTarget);

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!nameValid) {
      setFormError("Nama target tidak boleh kosong dan maksimal 80 karakter.");
      return;
    }
    if (!targetValid) {
      setFormError("Target harus lebih dari 0.");
      return;
    }
    setCreating(true);
    const response = await apiRequest<GoalDTO>("/api/goals", {
      method: "POST",
      headers: { "content-type": "application/json", ...idempotencyHeaders() },
      body: JSON.stringify({
        name: name.trim(),
        targetAmountMinor: parsedTarget,
        ...(deadline ? { deadline } : {}),
      }),
    });
    setCreating(false);
    if (response.status === 401) {
      router.push("/login");
      return;
    }
    if (response.status === 201 && response.data) {
      setGoals((rows) => [...(rows ?? []), response.data as GoalDTO]);
      setName("");
      setTarget("");
      setDeadline("");
      setShowCreate(false);
      return;
    }
    const fieldMessage = response.data?.error?.fieldErrors;
    setFormError(
      fieldMessage?.targetAmountMinor?.[0] ??
        fieldMessage?.name?.[0] ??
        response.data?.error?.message ??
        "Target belum bisa dibuat. Coba lagi.",
    );
  };

  const startAdjust = (goal: GoalDTO, direction: "add" | "subtract") => {
    setAdjust({ id: goal.id, name: goal.name, direction });
    setAdjustAmount("");
    setAdjustError(null);
  };

  const submitAdjust = async () => {
    if (!adjust) return;
    const amount = adjustAmount ? Number(adjustAmount) : 0;
    if (!isValidMoneyAmount(amount)) {
      setAdjustError("Masukkan jumlah dalam rupiah, lebih dari 0.");
      return;
    }
    const delta = adjust.direction === "add" ? amount : -amount;
    setAdjusting(true);
    const response = await apiRequest<GoalDTO>(`/api/goals/${adjust.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ savedDelta: delta }),
    });
    setAdjusting(false);
    if (response.status === 401) {
      router.push("/login");
      return;
    }
    if (response.ok && response.data) {
      const updated = response.data as GoalDTO;
      setGoals((rows) => rows?.map((row) => (row.id === adjust.id ? updated : row)) ?? rows);
      setDetailGoal((current) => (current?.id === adjust.id ? updated : current));
      setAdjust(null);
      return;
    }
    setAdjustError(
      response.data?.error?.fieldErrors?.savedDelta?.[0] ??
        response.data?.error?.message ??
        "Jumlah belum bisa disimpan. Coba lagi.",
    );
  };

  const handleTrash = async () => {
    const goal = goalToTrash;
    if (!goal) return;
    setTrashingId(goal.id);
    const response = await apiRequest<GoalDTO>(`/api/goals/${goal.id}/trash`, { method: "POST" });
    setTrashingId(null);
    if (response.status === 401) {
      router.push("/login");
      return;
    }
    if (response.ok) {
      setGoals((rows) => rows?.filter((row) => row.id !== goal.id) ?? rows);
      setTrash((rows) => rows?.filter((row) => row.id !== goal.id) ?? rows);
      setUndo({ id: goal.id, name: goal.name });
    }
    setGoalToTrash(null);
    setDetailGoal(null);
  };

  const undoTrash = async () => {
    if (!undo) return;
    const response = await apiRequest<GoalDTO>(`/api/goals/${undo.id}/restore`, { method: "POST" });
    if (response.ok && response.data) {
      setGoals((rows) => [...(rows ?? []), response.data as GoalDTO]);
      setTrash((rows) => rows?.filter((row) => row.id !== undo.id) ?? rows);
    }
    setUndo(null);
  };

  const handleRestore = async (goal: GoalDTO) => {
    setRestoringId(goal.id);
    const response = await apiRequest<GoalDTO>(`/api/goals/${goal.id}/restore`, { method: "POST" });
    setRestoringId(null);
    if (response.ok && response.data) {
      setTrash((rows) => rows?.filter((row) => row.id !== goal.id) ?? rows);
      setGoals((rows) => [...(rows ?? []), response.data as GoalDTO]);
    }
  };

  if (loading) {
    return (
      <section aria-labelledby="goals-title" className="rounded-3xl border border-card-border bg-card p-6 shadow-bento">
        <h2 id="goals-title" className="text-lg font-semibold text-ink">
          Target tabungan
        </h2>
        <p role="status" className="mt-2 text-sm text-ink-2">
          Memuat target tabungan
        </p>
        <Skeleton className="mt-4 h-40 w-full" />
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-labelledby="goals-title" className="rounded-3xl border border-danger-border bg-danger-bg p-6 text-center">
        <p className="text-[15px] font-semibold text-danger">Target tabungan belum bisa dimuat.</p>
        <p className="mt-1 text-sm text-ink-2">Periksa koneksimu lalu coba lagi.</p>
        <button
          type="button"
          onClick={() => setReloadToken((token) => token + 1)}
          className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-green px-5 text-sm font-semibold text-white hover:bg-brand-green-hover"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Muat ulang target
        </button>
      </section>
    );
  }

  const today = todayJakarta();

  return (
    <section
      id="goals"
      aria-labelledby="goals-title"
      data-testid="goals-section"
      className="rounded-3xl border border-success-border bg-mint p-6 shadow-bento"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 id="goals-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
          <Target className="h-5 w-5 text-green" aria-hidden="true" />
          Daftar target
        </h2>
        <div className="flex shrink-0 items-center gap-2">
          {goals?.some((goal) => goal.progressPercent >= 100) ? (
            <FinnyMascot
              angle="front"
              mood="celebrate"
              label="Ada target tabungan yang sudah tercapai"
              className="h-11 w-11"
            />
          ) : null}
          <span className="shrink-0 rounded-full bg-card/75 px-3 py-1 text-xs font-semibold text-ink-2">
            {goals?.length ?? 0} aktif
          </span>
        </div>
      </div>
      <p className="mt-1 text-sm text-ink-2">
        Mencatat progres di sini tidak memindahkan uang.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowCreate((value) => !value)}
          aria-expanded={showCreate}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-success-border bg-card px-4 text-sm font-semibold text-green hover:bg-card/70"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showCreate ? "Tutup formulir" : "Buat target baru"}
        </button>
      </div>

      {goals && goals.length > 0 ? (
        <ul className="mt-5 space-y-2.5">
          <AnimatePresence initial={false}>
          {goals.map((goal) => {
            const isLate = goal.deadline !== null && goal.deadline < today;
            const rowLabel = `Detail ${goal.name}. Progres ${goal.progressPercent} persen. Buka detail.${isLate ? ` Melewati tenggat ${formatDateLabel(goal.deadline as string)}.` : ""}`;
            return (
              <m.li
                key={goal.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="rounded-2xl border border-card-border bg-card/75"
              >
                <button
                  type="button"
                  data-testid="goal-item"
                  aria-label={rowLabel}
                  onClick={() => setDetailGoal(goal)}
                  className="flex w-full flex-col gap-2 rounded-2xl border-0 bg-transparent p-4 text-left"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p
                        style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}
                        className="min-w-0 text-sm font-bold leading-snug text-ink"
                      >
                        {goal.name}
                      </p>
                      {isLate ? (
                        <span
                          data-testid="goal-late-badge"
                          className="mt-1 inline-block rounded-full bg-warning-bg px-2.5 py-0.5 text-[11px] font-semibold text-warning"
                        >
                          Melewati tenggat {formatDateLabel(goal.deadline as string)}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="shrink-0 text-sm font-bold tabular-nums text-green">{goal.progressPercent}%</span>
                      <ChevronRight className="h-4 w-4 text-ink-3" aria-hidden="true" />
                    </div>
                  </div>
                  <div
                    className="mt-2 h-2.5 overflow-hidden rounded-full bg-bar-track"
                    role="img"
                    aria-label={`${goal.name} ${goal.progressPercent} persen`}
                  >
                    <div className="h-full rounded-full bg-green transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ width: `${goal.progressPercent}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs font-semibold text-ink-2">
                    <span className="whitespace-nowrap tabular-nums">
                      Terkumpul {formatIDR(goal.savedAmountMinor)}
                    </span>
                    <span className="font-normal tabular-nums text-ink-2">
                      dari {formatIDR(goal.targetAmountMinor)}
                      {goal.deadline ? ` · ${formatDateLabel(goal.deadline)}` : ""}
                      {` · kurang ${formatIDR(Math.max(0, goal.targetAmountMinor - goal.savedAmountMinor))} lagi`}
                    </span>
                  </div>
                </button>
              </m.li>
            );
          })}
          </AnimatePresence>
        </ul>
      ) : (
        <div className="mt-4 rounded-2xl bg-card/70 px-4 py-4">
          <div className="flex items-center gap-3">
            <FinnyMascot
              angle="peeking"
              mood="cheerful"
              interactive
              label="Sapa Finny"
              className="h-14 w-16 shrink-0"
            />
            <div>
              <p className="text-lg font-bold text-ink">Belum ada target tabungan</p>
              <p className="mt-1 text-sm text-ink-2">
                Tentukan target pertamamu lewat tombol Buat target baru, misal dana darurat atau liburan keluarga.
              </p>
            </div>
          </div>
        </div>
      )}

      {showCreate ? (
        <form className="mt-6 space-y-3 rounded-2xl bg-card/75 p-4" onSubmit={handleCreate} noValidate>
          <h3 className="text-sm font-bold text-ink">Isi target baru</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold text-ink-2" htmlFor="goal-name">
              Nama target <span className="text-danger" aria-hidden="true">*</span>
              <input
                id="goal-name"
                name="goal-name"
                type="text"
                maxLength={80}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Contoh: Dana darurat"
                className="mt-1 w-full rounded-2xl border border-input-border bg-card px-3 py-2 text-sm text-ink placeholder:text-placeholder focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
              />
            </label>
            <label className="block text-xs font-semibold text-ink-2" htmlFor="goal-target">
              Nominal target (rupiah) <span className="text-danger" aria-hidden="true">*</span>
              <MoneyInput
                id="goal-target"
                name="goal-target"
                value={target}
                onValueChange={setTarget}
                placeholder="Contoh: 3000000"
                className="mt-1 w-full rounded-2xl border border-input-border bg-card px-3 py-2 text-sm tabular-nums text-ink placeholder:text-placeholder focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
              />
            </label>
            <label className="block text-xs font-semibold text-ink-2" htmlFor="goal-deadline">
              Batas waktu (opsional)
              <input
                id="goal-deadline"
                name="goal-deadline"
                type="date"
                value={deadline}
                onChange={(event) => setDeadline(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-2xl border border-input-border bg-card px-3 text-sm text-ink accent-green focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
              />
            </label>
          </div>
          {formError ? (
            <p role="alert" className="text-xs text-danger">
              {formError}
            </p>
          ) : (
            <p className="text-xs text-placeholder">Batas waktu yang sudah lewat tetap boleh. Targetnya tampil dengan tanda terlambat.</p>
          )}
          <Button
            type="submit"
            size="sm"
            isLoading={creating}
            loadingLabel="Menyimpan target"
          >
            Simpan target
          </Button>
        </form>
      ) : null}

      <div className="mt-6">
        <button
          type="button"
          onClick={toggleTrash}
          aria-expanded={showTrash}
          className="inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold text-ink-2 hover:bg-card/70"
          data-testid="goals-trash-toggle"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          {showTrash ? "Tutup daftar terhapus" : "Target terhapus"}
        </button>
        {showTrash ? (
          trashLoading || !trash ? (
            <Skeleton className="mt-3 h-16 w-full" />
          ) : trash.length === 0 ? (
            <p className="mt-3 text-sm text-ink-2">Tidak ada target di daftar terhapus.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              <AnimatePresence initial={false}>
              {trash.map((goal) => (
                <m.li
                  key={goal.id}
                  data-testid="goals-trash-item"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.985 }}
                  transition={{ duration: 0.16, ease: "easeOut" }}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-card/75 px-4 py-3"
                >
                  <span className="min-w-0 break-words text-sm font-semibold text-ink">{goal.name}</span>
                  <button
                    type="button"
                    onClick={() => void handleRestore(goal)}
                    disabled={restoringId === goal.id}
                    className="inline-flex min-h-11 rounded-full border border-success-border bg-card px-4 text-sm font-semibold text-green hover:bg-surface-subtle disabled:cursor-not-allowed disabled:bg-chip-slate disabled:text-ink-2"
                  >
                    {restoringId === goal.id ? "Memulihkan" : "Pulihkan"}
                  </button>
                </m.li>
              ))}
              </AnimatePresence>
            </ul>
          )
        ) : null}
      </div>

      {undo ? (
        <UndoToast
          message={`Target "${undo.name}" dihapus sementara.`}
          onUndo={() => void undoTrash()}
          onExpire={() => setUndo(null)}
          onDismiss={() => setUndo(null)}
        />
      ) : null}

      <GoalDetailSheet
        goal={detailGoal}
        onClose={() => setDetailGoal(null)}
        onRecord={(goal) => startAdjust(goal, "add")}
        onCorrect={(goal) => startAdjust(goal, "subtract")}
        onDelete={(goal) => setGoalToTrash(goal)}
        inert={goalToTrash !== null || adjust !== null}
      />

      <ConfirmActionDialog
        open={goalToTrash !== null}
        title="Hapus target tabungan?"
        description={goalToTrash ? `“${goalToTrash.name}” akan dipindahkan ke daftar terhapus. Kamu bisa memulihkannya nanti.` : ""}
        confirmLabel="Hapus target"
        busy={trashingId !== null}
        onCancel={() => setGoalToTrash(null)}
        onConfirm={() => void handleTrash()}
      />

      <MotionSheet
        open={adjust !== null}
        onClose={() => setAdjust(null)}
        dirty={adjustAmount.trim().length > 0}
        busy={adjusting}
        ariaLabelledBy="goal-adjust-title"
        zIndexClassName="z-[80]"
        panelClassName="max-w-lg p-5 sm:p-6"
        panelDataTestId="adjust-dialog"
      >
        {({ requestClose }) => (adjust ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <h3 id="goal-adjust-title" className="text-lg font-semibold tracking-tight text-ink">
                {adjust.direction === "add" ? "Catat progres" : "Koreksi progres"}
              </h3>
              <button
                type="button"
                onClick={requestClose}
                aria-label="Tutup"
                className="flex h-11 w-11 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 text-sm font-semibold text-ink-2">{adjust.name}</p>
            <label className="mt-5 block text-xs font-semibold text-ink-2" htmlFor="goal-adjust-amount">
              Jumlah progres (rupiah)
              <MoneyInput
                id="goal-adjust-amount"
                value={adjustAmount}
                onValueChange={setAdjustAmount}
                className="mt-1 w-full rounded-2xl border border-input-border bg-card px-3 py-3 text-lg tabular-nums text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
              />
            </label>
            {adjustError ? (
              <p role="alert" className="mt-2 text-xs text-danger">
                {adjustError}
              </p>
            ) : (
              <p className="mt-2 text-xs text-placeholder">
                Ini hanya memperbarui progres target, bukan saldo dompet atau transaksi.
                Progres target tidak boleh minus.
              </p>
            )}
            <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <Button type="button" variant="secondary" onClick={requestClose} disabled={adjusting}>
                Batal
              </Button>
              <Button type="button" onClick={() => void submitAdjust()} isLoading={adjusting} loadingLabel="Menyimpan">
                Simpan progres
              </Button>
            </div>
          </>
        ) : null)}
      </MotionSheet>
    </section>
  );
}
