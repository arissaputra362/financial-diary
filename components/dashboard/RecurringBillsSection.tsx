"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { UndoToast } from "@/components/transactions/UndoToast";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { formatIDR } from "@/lib/format";
import type { RecurringBillDTO } from "@/types/api";
import { RecurringBillFormSheet } from "./RecurringBillFormSheet";

export function RecurringBillsSection({
  scope,
  canManage,
  onChanged,
}: {
  scope: "SHARED" | "PERSONAL";
  canManage: boolean;
  onChanged?: () => void;
}) {
  const walletScope = scope === "SHARED" ? "SHARING" : "PERSONAL";
  const [bills, setBills] = useState<RecurringBillDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editBill, setEditBill] = useState<RecurringBillDTO | null>(null);
  const [undoTarget, setUndoTarget] = useState<RecurringBillDTO | null>(null);

  const load = useCallback(async () => {
    try {
      const query = scope === "SHARED" ? "shared" : "personal";
      const response = await apiRequest<{ bills: RecurringBillDTO[] }>(`/api/bills?scope=${query}`);
      if (!response.ok || !response.data) {
        setError(response.data?.error?.message ?? "Tagihan rutin belum bisa dimuat.");
        return;
      }
      setBills(response.data.bills);
      setError(null);
    } catch {
      setError("Tagihan rutin belum bisa dimuat. Periksa koneksimu.");
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const pay = async (bill: RecurringBillDTO) => {
    setBusyId(bill.id);
    setError(null);
    try {
      const response = await apiRequest<{ bill: RecurringBillDTO }>(`/api/bills/${bill.id}/pay`, {
        method: "POST",
        headers: idempotencyHeaders(),
      });
      if (!response.ok || !response.data?.bill) {
        setError(response.data?.error?.message ?? "Tagihan belum bisa ditandai lunas.");
        return;
      }
      const updated = response.data.bill;
      setBills((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      setUndoTarget(updated);
      onChanged?.();
    } catch {
      setError("Tagihan belum bisa ditandai lunas. Periksa koneksimu.");
    } finally {
      setBusyId(null);
    }
  };

  const undoPay = async (selected?: RecurringBillDTO) => {
    const target = selected ?? undoTarget;
    if (!target) return;
    setUndoTarget(null);
    setBusyId(target.id);
    try {
      const response = await apiRequest<{ bill: RecurringBillDTO }>(`/api/bills/${target.id}/undo-pay`, {
        method: "POST",
      });
      if (!response.ok || !response.data?.bill) {
        setError(response.data?.error?.message ?? "Pembayaran belum bisa dibatalkan.");
        return;
      }
      const updated = response.data.bill;
      setBills((current) => current.map((item) => (item.id === updated.id ? updated : item)));
      onChanged?.();
    } catch {
      setError("Pembayaran belum bisa dibatalkan. Periksa koneksimu.");
    } finally {
      setBusyId(null);
    }
  };

  const openCreate = () => {
    setEditBill(null);
    setFormOpen(true);
  };

  const openEdit = (bill: RecurringBillDTO) => {
    setEditBill(bill);
    setFormOpen(true);
  };

  return (
    <section
      aria-labelledby="recurring-bills-title"
      className="rounded-feature border border-card-border bg-card p-5 shadow-bento sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="recurring-bills-title" className="flex items-center gap-2 text-lg font-semibold text-ink">
            <CalendarClock className="h-5 w-5 text-green" aria-hidden="true" />
            Tagihan rutin
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Tagihan {scope === "SHARED" ? "bersama" : "pribadi"} yang belum lunas disisihkan dari batas belanja harian.
          </p>
        </div>
        {canManage ? (
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tambah
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="mt-3 rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger">{error}</p>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-ink-3">Memuat tagihan rutin...</p>
      ) : bills.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-surface-subtle px-4 py-4 text-sm text-ink-2">
          Belum ada tagihan rutin {scope === "SHARED" ? "bersama" : "pribadi"}.
        </p>
      ) : (
        <ul className="mt-2">
          {bills.map((bill) => (
            <li
              key={bill.id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-row-divider py-3 last:border-b-0"
            >
              <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-subtle text-green"
                >
                  <CalendarClock className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink">{bill.name}</p>
                  <p className="truncate text-xs text-ink-3">
                    {formatIDR(bill.amountMinor)} · Tanggal {bill.dueDay}
                    {bill.wallet ? ` · ${bill.wallet.name}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {bill.paidThisPeriod ? (
                  <>
                    <span className="rounded-full bg-mint px-2.5 py-1 text-xs font-semibold text-green">
                      Lunas
                    </span>
                    <button
                      type="button"
                      onClick={() => void undoPay(bill)}
                      disabled={busyId === bill.id}
                      className="inline-flex min-h-11 items-center rounded-xl px-3 text-xs font-semibold text-ink-2 hover:bg-surface-subtle disabled:opacity-60"
                    >
                      Batalkan
                    </button>
                  </>
                ) : (
                  <Button
                    size="sm"
                    isLoading={busyId === bill.id}
                    loadingLabel="Menyimpan"
                    onClick={() => void pay(bill)}
                  >
                    Sudah bayar
                  </Button>
                )}
                {canManage ? (
                  <button
                    type="button"
                    onClick={() => openEdit(bill)}
                    aria-label={`Ubah tagihan ${bill.name}`}
                    className="flex h-11 w-11 items-center justify-center rounded-xl border border-card-border text-ink-2 hover:bg-surface-subtle"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {formOpen ? (
        <RecurringBillFormSheet
          key={editBill?.id ?? "new"}
          open={formOpen}
          mode={editBill ? "edit" : "create"}
          scope={walletScope}
          bill={editBill}
          onClose={() => setFormOpen(false)}
        onSaved={(saved) => {
          setBills((current) => {
            const exists = current.some((item) => item.id === saved.id);
            return exists ? current.map((item) => (item.id === saved.id ? saved : item)) : [...current, saved];
          });
          void load();
          onChanged?.();
        }}
          onDeleted={(id) => {
            setBills((current) => current.filter((item) => item.id !== id));
            onChanged?.();
          }}
        />
      ) : null}

      {undoTarget ? (
        <UndoToast
          message={`${undoTarget.name} ditandai lunas`}
          undoLabel="Batalkan"
          onUndo={() => void undoPay()}
          onExpire={() => setUndoTarget(null)}
          onDismiss={() => setUndoTarget(null)}
        />
      ) : null}
    </section>
  );
}
