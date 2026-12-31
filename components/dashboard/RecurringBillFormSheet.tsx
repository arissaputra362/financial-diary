"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { ConfirmActionDialog } from "@/components/ui/ConfirmActionDialog";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { WalletPickerSheet } from "@/components/wallets/WalletPickerSheet";
import { apiRequest } from "@/lib/api-client";
import { isValidMoneyAmount } from "@/lib/money-input";
import type { RecurringBillDTO, WalletDTO } from "@/types/api";
import { CategoryIcon, CATEGORY_LABELS } from "@/components/transactions/categories";

const BILL_CATEGORIES = [
  "bills",
  "food",
  "transport",
  "shopping",
  "health",
  "education",
  "entertainment",
  "gift_donation",
  "other",
] as const;

export function RecurringBillFormSheet({
  open,
  mode,
  scope,
  bill,
  onClose,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  mode: "create" | "edit";
  scope: "SHARING" | "PERSONAL";
  bill: RecurringBillDTO | null;
  onClose: () => void;
  onSaved: (bill: RecurringBillDTO) => void;
  onDeleted: (id: string) => void;
}) {
  const [name, setName] = useState(mode === "edit" && bill ? bill.name : "");
  const [amountDigits, setAmountDigits] = useState(
    mode === "edit" && bill ? String(bill.amountMinor) : "",
  );
  const [dueDay, setDueDay] = useState(mode === "edit" && bill ? String(bill.dueDay) : "1");
  const [category, setCategory] = useState(mode === "edit" && bill ? bill.category : "bills");
  const [wallet, setWallet] = useState<Pick<WalletDTO, "id" | "name" | "scope"> | null>(
    mode === "edit" && bill?.wallet
      ? { id: bill.wallet.id, name: bill.wallet.name, scope: bill.wallet.scope }
      : null,
  );
  const [note, setNote] = useState(mode === "edit" && bill ? bill.note ?? "" : "");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const amountMinor = amountDigits ? Number(amountDigits) : 0;
  const parsedDay = Number(dueDay);
  const scopeLabel = scope === "SHARING" ? "Bersama" : "Pribadi";

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError("Nama tagihan wajib diisi.");
      return;
    }
    if (!isValidMoneyAmount(amountMinor)) {
      setError("Jumlah harus lebih dari 0.");
      return;
    }
    if (!Number.isInteger(parsedDay) || parsedDay < 1 || parsedDay > 28) {
      setError("Tanggal jatuh tempo antara 1 dan 28.");
      return;
    }
    if (!wallet) {
      setError("Pilih dompet.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        ...(mode === "create" ? { scope: scope === "SHARING" ? "SHARED" : "PERSONAL" } : {}),
        name: name.trim(),
        amountMinor,
        dueDay: parsedDay,
        category,
        walletId: wallet.id,
        note: note.trim() || null,
      };
      const response = await apiRequest<{ bill: RecurringBillDTO }>(
        mode === "create" ? "/api/bills" : `/api/bills/${bill?.id}`,
        {
          method: mode === "create" ? "POST" : "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!response.ok || !response.data?.bill) {
        setError(
          response.data?.error?.fieldErrors?.walletId?.[0] ??
            response.data?.error?.fieldErrors?.name?.[0] ??
            response.data?.error?.fieldErrors?.dueDay?.[0] ??
            response.data?.error?.message ??
            "Tagihan belum bisa disimpan.",
        );
        return;
      }
      onSaved(response.data.bill);
      onClose();
    } catch {
      setError("Tagihan belum bisa disimpan. Periksa koneksimu.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!bill) return;
    setDeleting(true);
    setError(null);
    try {
      const response = await apiRequest(`/api/bills/${bill.id}`, { method: "DELETE" });
      if (!response.ok) {
        setError(response.data?.error?.message ?? "Tagihan belum bisa dihapus.");
        setConfirmDelete(false);
        return;
      }
      setConfirmDelete(false);
      onDeleted(bill.id);
      onClose();
    } catch {
      setError("Tagihan belum bisa dihapus. Periksa koneksimu.");
      setConfirmDelete(false);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={mode === "create" ? `Tambah tagihan ${scopeLabel.toLowerCase()}` : "Ubah tagihan rutin"}
        description="Tagihan rutin disisihkan otomatis dari batas belanja harian sampai ditandai lunas."
        busy={busy}
      >
        <form onSubmit={save} noValidate className="space-y-3">
          {error ? (
            <p role="alert" className="rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger">{error}</p>
          ) : null}
          <div>
            <label htmlFor="bill-name" className="block text-xs font-semibold text-ink">Nama tagihan</label>
            <input
              id="bill-name"
              value={name}
              maxLength={80}
              onChange={(event) => setName(event.target.value)}
              placeholder="Contoh: Wi-Fi Biznet"
              className="mt-1 min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="bill-amount" className="block text-xs font-semibold text-ink">Jumlah</label>
              <div className="mt-1 flex min-h-11 items-center gap-1.5 rounded-xl border border-input-border bg-card px-3">
                <span className="text-sm font-semibold text-ink-2">Rp</span>
                <MoneyInput
                  id="bill-amount"
                  value={amountDigits}
                  onValueChange={setAmountDigits}
                  placeholder="0"
                  className="min-h-11 w-full min-w-0 bg-transparent text-sm font-semibold tabular-nums text-ink outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="bill-due-day" className="block text-xs font-semibold text-ink">Jatuh tempo (1-28)</label>
              <input
                id="bill-due-day"
                type="number"
                inputMode="numeric"
                min={1}
                max={28}
                value={dueDay}
                onChange={(event) => setDueDay(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm tabular-nums text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
              />
            </div>
          </div>
          <fieldset>
            <legend className="text-xs font-semibold text-ink">Kategori</legend>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {BILL_CATEGORIES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={category === value}
                  onClick={() => setCategory(value)}
                  className={
                    category === value
                      ? "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-brand-green bg-mint px-3 text-xs font-semibold text-green"
                      : "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-card-border bg-card px-3 text-xs font-medium text-ink-2"
                  }
                >
                  <CategoryIcon category={value} size="sm" />
                  {CATEGORY_LABELS[value]}
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <span className="block text-xs font-semibold text-ink">Dompet {scopeLabel.toLowerCase()}</span>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              aria-haspopup="dialog"
              className="mt-1 flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-input-border bg-card px-3 text-left text-sm text-ink"
            >
              <span className="truncate">{wallet ? wallet.name : "Pilih dompet"}</span>
              <span className="shrink-0 text-xs font-semibold text-green">{wallet ? "Ganti" : "Pilih"}</span>
            </button>
          </div>
          <div>
            <label htmlFor="bill-note" className="block text-xs font-semibold text-ink">Catatan (opsional)</label>
            <textarea
              id="bill-note"
              value={note}
              maxLength={500}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
              className="mt-1 w-full rounded-xl border border-input-border bg-card px-3 py-2 text-sm text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
            />
          </div>
          <div className="flex flex-col gap-2 pt-1 sm:flex-row-reverse">
            <Button type="submit" isLoading={busy} className="sm:flex-1">
              {mode === "create" ? "Simpan tagihan" : "Simpan perubahan"}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
              Batal
            </Button>
          </div>
          {mode === "edit" && bill ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirmDelete(true)}
              className="w-full text-danger hover:bg-danger-bg"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Hapus tagihan
            </Button>
          ) : null}
        </form>
      </Sheet>

      <WalletPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(selected) => setWallet({ id: selected.id, name: selected.name, scope: selected.scope })}
        onCreate={() => setPickerOpen(false)}
        selectedWalletId={wallet?.id ?? null}
        allowedScope={scope}
        title={`Pilih dompet ${scopeLabel.toLowerCase()}`}
        zIndexClassName="z-[100]"
      />

      <ConfirmActionDialog
        open={confirmDelete}
        title="Hapus tagihan rutin?"
        description={`${bill?.name ?? "Tagihan"} akan dihapus dari daftar. Transaksi yang sudah tercatat tetap tersimpan.`}
        confirmLabel="Hapus tagihan"
        busy={deleting}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
    </>
  );
}
