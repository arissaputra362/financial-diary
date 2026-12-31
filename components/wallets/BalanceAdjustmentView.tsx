"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, RefreshCw, Wallet as WalletIcon, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { UndoToast } from "@/components/transactions/UndoToast";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Skeleton } from "@/components/ui/Skeleton";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { todayJakarta, yesterdayJakarta } from "@/lib/dates";
import { formatIDR, formatSignedIDR } from "@/lib/format";
import { formatMoneyInputValue } from "@/lib/money-input";
import { cn } from "@/lib/utils";
import type { DashboardDTO, TransactionDTO, WalletDTO } from "@/types/api";
import { AdjustmentConfirmSheet } from "./AdjustmentConfirmSheet";
import {
  buildAdjustmentChanges,
  diffForWallet,
  netByScope,
  parseActualBalance,
} from "./adjustmentMath";
import { MultiWalletPickerSheet } from "./MultiWalletPickerSheet";
import { WalletMark } from "./scope";
import { useWallets } from "./useWallets";
import { readRecentWalletIdsFromStorage } from "./wallet-picker-filter";

type DateChoice = "today" | "yesterday" | "custom";

interface CreateAdjustmentResponse {
  batchId: string;
  adjustedCount: number;
  transactions: TransactionDTO[];
}

interface UndoToastState {
  batchId: string;
  count: number;
  includeInBudget: boolean;
}

export function BalanceAdjustmentView({ initialWalletId }: { initialWalletId?: string }) {
  const router = useRouter();
  const { wallets, loading, error, reload } = useWallets("active");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({});
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  const [dateChoice, setDateChoice] = useState<DateChoice>("today");
  const [customDate, setCustomDate] = useState(todayJakarta());
  const [globalNote, setGlobalNote] = useState("Penyesuaian saldo");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [includeInBudget, setIncludeInBudget] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toast, setToast] = useState<UndoToastState | null>(null);
  const [overview, setOverview] = useState<DashboardDTO | null>(null);
  const initializedRef = useRef(false);

  const loadOverview = useCallback(() => {
    apiRequest<DashboardDTO>("/api/dashboard")
      .then((response) => {
        if (response.ok && response.data) setOverview(response.data);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (initializedRef.current || loading || error) return;
    const frame = window.requestAnimationFrame(() => {
      initializedRef.current = true;
      if (initialWalletId && wallets.some((wallet) => wallet.id === initialWalletId)) {
        setSelectedIds([initialWalletId]);
        return;
      }
      const activeIds = new Set(wallets.map((wallet) => wallet.id));
      const recents = readRecentWalletIdsFromStorage().filter((id) => activeIds.has(id));
      if (recents.length > 0) setSelectedIds(recents.slice(0, 3));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [loading, error, wallets, initialWalletId]);

  const selectedWallets = useMemo(
    () => wallets.filter((wallet) => selectedIds.includes(wallet.id)),
    [wallets, selectedIds],
  );
  const personalWallets = selectedWallets.filter((wallet) => wallet.scope === "PERSONAL");
  const sharedWallets = selectedWallets.filter((wallet) => wallet.scope === "SHARING");
  const changes = useMemo(
    () => buildAdjustmentChanges(wallets, selectedIds, drafts, customNotes, globalNote),
    [wallets, selectedIds, drafts, customNotes, globalNote],
  );
  const nets = useMemo(() => netByScope(changes), [changes]);
  const occurredAt =
    dateChoice === "today"
      ? todayJakarta()
      : dateChoice === "yesterday"
        ? yesterdayJakarta()
        : customDate || todayJakarta();
  const today = todayJakarta();

  const applySelection = (ids: string[]) => {
    setSelectedIds(ids);
    const allowed = new Set(ids);
    setDrafts((current) =>
      Object.fromEntries(Object.entries(current).filter(([walletId]) => allowed.has(walletId))),
    );
    setCustomNotes((current) =>
      Object.fromEntries(Object.entries(current).filter(([walletId]) => allowed.has(walletId))),
    );
  };

  const resetDrafts = () => {
    setDrafts({});
    setCustomNotes({});
    setOpenNotes({});
  };

  const handleConfirm = async () => {
    if (changes.length === 0 || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const response = await apiRequest<CreateAdjustmentResponse>("/api/wallets/adjustments", {
        method: "POST",
        headers: { "content-type": "application/json", ...idempotencyHeaders() },
        body: JSON.stringify({
          occurredAt,
          note: globalNote.trim() || "Penyesuaian saldo",
          includeInBudget,
          items: changes.map((change) => ({
            walletId: change.wallet.id,
            actualBalanceMinor: change.newBalance,
            ...(customNotes[change.wallet.id]?.trim()
              ? { note: customNotes[change.wallet.id]!.trim() }
              : {}),
          })),
        }),
      });
      if (!response.ok || !response.data?.batchId) {
        const firstFieldError = Object.values(response.data?.error?.fieldErrors ?? {}).flat()[0];
        setSaveError(
          firstFieldError ?? response.data?.error?.message ?? "Penyesuaian saldo belum bisa disimpan.",
        );
        return;
      }
      const result = response.data;
      setConfirmOpen(false);
      setDrafts({});
      setCustomNotes({});
      setOpenNotes({});
      setToast({
        batchId: result.batchId,
        count: result.adjustedCount,
        includeInBudget,
      });
      setNotice(
        `${result.adjustedCount} dompet diperbarui (${includeInBudget ? "masuk budget" : "di luar budget"}).`,
      );
      reload();
      loadOverview();
    } catch {
      setSaveError("Penyesuaian saldo belum bisa disimpan. Periksa koneksimu lalu coba lagi.");
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    if (!toast) return;
    const current = toast;
    setToast(null);
    try {
      const response = await apiRequest<{ batchId: string; undoneCount: number }>(
        `/api/wallets/adjustments/${current.batchId}/undo`,
        { method: "POST" },
      );
      if (!response.ok) {
        setNotice("Penyesuaian belum bisa diurungkan. Coba lagi.");
        return;
      }
      setNotice(`${response.data?.undoneCount ?? current.count} penyesuaian diurungkan.`);
      reload();
      loadOverview();
    } catch {
      setNotice("Penyesuaian belum bisa diurungkan. Periksa koneksimu lalu coba lagi.");
    }
  };

  const datePills: ReadonlyArray<readonly [DateChoice, string]> = [
    ["today", "Hari ini"],
    ["yesterday", "Kemarin"],
    ["custom", "Pilih tanggal"],
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-4 pb-28 sm:space-y-5">
      <Link
        href="/wallet"
        className="inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-sm font-semibold text-green hover:bg-mint"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Kembali
      </Link>

      <PageHeader
        title="Sesuaikan saldo"
        description="Pilih dompet yang ingin diperbarui lalu isi saldo aktualnya. Selisih otomatis dibuatkan transaksi penyesuaian."
      />

      {notice ? (
        <p role="status" aria-live="polite" className="rounded-xl bg-mint px-4 py-3 text-sm font-medium text-green">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Memuat dompet">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-36 w-full" />
          <Skeleton className="h-44 w-full" />
        </div>
      ) : error ? (
        <Card variant="danger" className="text-center">
          <p className="text-[15px] font-medium text-danger">{error}</p>
          <p className="mt-1 text-sm text-ink-2">Periksa koneksimu lalu coba lagi.</p>
          <Button className="mt-4" onClick={reload}>
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Coba lagi
          </Button>
        </Card>
      ) : wallets.length === 0 ? (
        <EmptyState
          title="Belum ada dompet aktif."
          description="Buat minimal satu dompet sebelum menyesuaikan saldo."
          action={<Button onClick={() => router.push("/wallet")}>Kelola dompet</Button>}
        />
      ) : (
        <>
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-ink-2">
              Dompet yang disesuaikan <span className="text-danger" aria-hidden="true">*</span>
            </p>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              aria-haspopup="dialog"
              className="mt-1.5 flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border border-input-border bg-card px-4 text-left transition-colors hover:bg-surface-subtle"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2.5">
                <WalletIcon className="h-4 w-4 shrink-0 text-green" aria-hidden="true" />
                {selectedWallets.length > 0 ? (
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-ink">
                      {selectedWallets.length} dari {wallets.length} dompet dipilih
                    </span>
                    <span className="block truncate text-xs text-ink-3">
                      {selectedWallets.map((wallet) => wallet.name).join(", ")}
                    </span>
                  </span>
                ) : (
                  <span className="text-sm text-ink-2">Pilih satu atau beberapa dompet</span>
                )}
              </span>
              <span className="shrink-0 text-xs font-semibold text-green">
                {selectedWallets.length > 0 ? "Ubah" : "Pilih"}
              </span>
            </button>
          </div>

          <Card className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-ink-2">
                Tanggal penyesuaian <span className="text-danger" aria-hidden="true">*</span>
              </p>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Tanggal penyesuaian">
                {datePills.map(([value, label]) => {
                  const active = dateChoice === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDateChoice(value)}
                      className={cn(
                        "min-h-11 rounded-full border px-4 text-sm font-semibold transition-colors",
                        active
                          ? "border-brand-green bg-brand-green text-white"
                          : "border-card-border bg-card text-ink-2 hover:bg-surface-subtle",
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              {dateChoice === "custom" ? (
                <label className="mt-3 block text-xs font-semibold text-ink-2">
                  Tanggal
                  <input
                    type="date"
                    value={customDate}
                    max={today}
                    onChange={(event) => setCustomDate(event.target.value)}
                    className="mt-1 min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm text-ink accent-green focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
                  />
                </label>
              ) : null}
            </div>
            <Input
              id="adjust-global-note"
              label="Catatan umum"
              value={globalNote}
              onChange={(event) => setGlobalNote(event.target.value)}
              placeholder="Penyesuaian saldo"
              maxLength={300}
              className="[&_input]:rounded-xl"
            />
          </Card>

          {selectedWallets.length === 0 ? (
            <Card className="text-center">
              <p className="text-[15px] font-semibold text-ink">Belum ada dompet yang dipilih.</p>
              <p className="mt-1 text-sm text-ink-2">
                Pilih satu atau beberapa dompet untuk menyamakan saldonya.
              </p>
              <Button className="mt-4" onClick={() => setPickerOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                Pilih dompet ({wallets.length})
              </Button>
            </Card>
          ) : (
            <>
              <AdjustmentGroup
                title={`Dompet Pribadi (${personalWallets.length})`}
                wallets={personalWallets}
                drafts={drafts}
                customNotes={customNotes}
                openNotes={openNotes}
                onDraftChange={(walletId, value) =>
                  setDrafts((current) => ({ ...current, [walletId]: value }))
                }
                onClearDraft={(walletId) =>
                  setDrafts((current) => {
                    const next = { ...current };
                    delete next[walletId];
                    return next;
                  })
                }
                onToggleNote={(walletId) =>
                  setOpenNotes((current) => ({ ...current, [walletId]: !current[walletId] }))
                }
                onNoteChange={(walletId, value) =>
                  setCustomNotes((current) => ({ ...current, [walletId]: value }))
                }
                onRemove={(walletId) =>
                  applySelection(selectedIds.filter((id) => id !== walletId))
                }
              />
              <AdjustmentGroup
                title={`Dompet Bersama (${sharedWallets.length})`}
                wallets={sharedWallets}
                drafts={drafts}
                customNotes={customNotes}
                openNotes={openNotes}
                onDraftChange={(walletId, value) =>
                  setDrafts((current) => ({ ...current, [walletId]: value }))
                }
                onClearDraft={(walletId) =>
                  setDrafts((current) => {
                    const next = { ...current };
                    delete next[walletId];
                    return next;
                  })
                }
                onToggleNote={(walletId) =>
                  setOpenNotes((current) => ({ ...current, [walletId]: !current[walletId] }))
                }
                onNoteChange={(walletId, value) =>
                  setCustomNotes((current) => ({ ...current, [walletId]: value }))
                }
                onRemove={(walletId) =>
                  applySelection(selectedIds.filter((id) => id !== walletId))
                }
              />
            </>
          )}

          <Card className="p-4 sm:p-5">
            <p className="text-[15px] font-semibold text-ink">
              {changes.length > 0
                ? `${changes.length} dompet siap disesuaikan`
                : "Masukkan saldo aktual pada dompet di atas"}
            </p>
            <p className="mt-1 text-sm text-ink-2">
              {changes.length > 0 ? (
                <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                  {changes.some((change) => change.wallet.scope === "PERSONAL") ? (
                    <span>
                      Pribadi:{" "}
                      <strong className={nets.personalNet >= 0 ? "text-green" : "text-expense"}>
                        {formatSignedIDR(nets.personalNet)}
                      </strong>
                    </span>
                  ) : null}
                  {changes.some((change) => change.wallet.scope === "SHARING") ? (
                    <span>
                      Bersama:{" "}
                      <strong className={nets.sharedNet >= 0 ? "text-green" : "text-expense"}>
                        {formatSignedIDR(nets.sharedNet)}
                      </strong>
                    </span>
                  ) : null}
                </span>
              ) : (
                "Dompet yang belum diubah tidak akan dibuatkan transaksi."
              )}
            </p>
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" size="lg" className="w-full sm:w-auto" onClick={resetDrafts} disabled={changes.length === 0}>
                Reset
              </Button>
              <Button
                size="lg"
                className="w-full sm:min-w-56"
                onClick={() => {
                  setIncludeInBudget(false);
                  setSaveError(null);
                  setConfirmOpen(true);
                }}
                disabled={changes.length === 0}
              >
                Tinjau &amp; simpan ({changes.length})
              </Button>
            </div>
          </Card>
        </>
      )}

      <MultiWalletPickerSheet
        key={pickerOpen ? "picker-open" : "picker-closed"}
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        wallets={wallets}
        loading={loading}
        error={error}
        onReload={reload}
        selectedIds={selectedIds}
        onApply={applySelection}
      />

      <AdjustmentConfirmSheet
        open={confirmOpen}
        changes={changes}
        occurredAt={occurredAt}
        sharedBudget={overview?.monthlyBudget ?? null}
        personalBudget={overview?.personalMonthlyBudget ?? null}
        includeInBudget={includeInBudget}
        onIncludeChange={setIncludeInBudget}
        saving={saving}
        error={saveError}
        onClose={() => {
          if (!saving) {
            setConfirmOpen(false);
            setSaveError(null);
          }
        }}
        onConfirm={() => void handleConfirm()}
      />

      {toast ? (
        <UndoToast
          message={`${toast.count} dompet diperbarui (${toast.includeInBudget ? "masuk budget" : "di luar budget"}).`}
          undoLabel="Urungkan"
          onUndo={() => void handleUndo()}
          onExpire={() => setToast(null)}
          onDismiss={() => setToast(null)}
        />
      ) : null}
    </div>
  );
}

function AdjustmentGroup({
  title,
  wallets,
  drafts,
  customNotes,
  openNotes,
  onDraftChange,
  onClearDraft,
  onToggleNote,
  onNoteChange,
  onRemove,
}: {
  title: string;
  wallets: WalletDTO[];
  drafts: Record<string, string>;
  customNotes: Record<string, string>;
  openNotes: Record<string, boolean>;
  onDraftChange: (walletId: string, value: string) => void;
  onClearDraft: (walletId: string) => void;
  onToggleNote: (walletId: string) => void;
  onNoteChange: (walletId: string, value: string) => void;
  onRemove: (walletId: string) => void;
}) {
  if (wallets.length === 0) return null;
  return (
    <section>
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-ink-3">{title}</h2>
      <div className="mt-2 space-y-3">
        {wallets.map((wallet) => {
          const raw = drafts[wallet.id] ?? "";
          const diff = diffForWallet(wallet, raw);
          const actual = parseActualBalance(raw);
          const hasDiff = actual !== null && diff !== null && diff !== 0;
          const noteOpen = Boolean(openNotes[wallet.id]);
          const noteValue = customNotes[wallet.id] ?? "";
          return (
            <Card key={wallet.id} className="p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <WalletMark />
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-ink">{wallet.name}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      Saldo di aplikasi:{" "}
                      <strong className="tabular-nums text-ink-2">{formatIDR(wallet.balanceMinor)}</strong>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRemove(wallet.id)}
                  aria-label={`Keluarkan ${wallet.name}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-surface-subtle"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <div>
                  <label htmlFor={`adjust-actual-${wallet.id}`} className="block text-xs font-medium text-ink-2">
                    Saldo aktual sekarang
                  </label>
                  <div
                    className={cn(
                      "mt-1.5 flex items-center gap-2 rounded-2xl border bg-card px-4 py-3",
                      diff !== null && diff > 0
                        ? "border-green"
                        : diff !== null && diff < 0
                          ? "border-danger"
                          : "border-input-border",
                    )}
                  >
                    <span className="text-lg font-semibold text-ink-2">Rp</span>
                    <MoneyInput
                      id={`adjust-actual-${wallet.id}`}
                      value={raw}
                      onValueChange={(value) => onDraftChange(wallet.id, value)}
                      placeholder={formatMoneyInputValue(String(wallet.balanceMinor))}
                      className="w-full min-w-0 bg-card text-left text-xl font-bold tabular-nums text-ink outline-none placeholder:text-placeholder/60"
                    />
                    {raw !== "" ? (
                      <button
                        type="button"
                        onClick={() => onClearDraft(wallet.id)}
                        aria-label={`Reset ${wallet.name}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-subtle"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="sm:text-right">
                  {hasDiff && diff !== null ? (
                    <>
                      <span
                        className={cn(
                          "inline-block rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                          diff > 0 ? "bg-mint text-green" : "bg-expense-soft text-expense",
                        )}
                      >
                        {formatSignedIDR(diff)}
                      </span>
                      <span className={cn("mt-1 block text-[11px] font-semibold", diff > 0 ? "text-green" : "text-expense")}>
                        {diff > 0 ? "Uang masuk" : "Uang keluar"}
                      </span>
                    </>
                  ) : (
                    <span className="inline-block rounded-full bg-surface-subtle px-2.5 py-1 text-xs font-semibold text-ink-2">
                      Saldo sesuai
                    </span>
                  )}
                </div>
              </div>

              {hasDiff ? (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => onToggleNote(wallet.id)}
                    aria-expanded={noteOpen}
                    className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-green hover:underline"
                  >
                    {noteOpen
                      ? "Tutup catatan khusus"
                      : noteValue.trim()
                        ? `Catatan: "${noteValue.trim()}" (Ubah)`
                        : "+ Catatan khusus dompet ini"}
                  </button>
                  {noteOpen ? (
                    <label className="mt-1 block">
                      <span className="sr-only">Catatan khusus {wallet.name}</span>
                      <input
                        type="text"
                        value={noteValue}
                        maxLength={300}
                        onChange={(event) => onNoteChange(wallet.id, event.target.value)}
                        placeholder={`Alasan penyesuaian ${wallet.name} (opsional)`}
                        className="min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm text-ink placeholder:text-placeholder focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
                      />
                    </label>
                  ) : null}
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>
    </section>
  );
}
