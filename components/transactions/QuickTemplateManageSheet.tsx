"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Button } from "@/components/ui/Button";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { WalletPickerSheet } from "@/components/wallets/WalletPickerSheet";
import { apiRequest } from "@/lib/api-client";
import { formatIDR } from "@/lib/format";
import { isValidMoneyAmount } from "@/lib/money-input";
import type { QuickTemplateDTO, TransactionType, WalletDTO, WalletScope } from "@/types/api";
import { categoriesForType, CategoryIcon, CATEGORY_LABELS, categoryLabel } from "./categories";

const TYPE_OPTIONS = [
  { value: "MONEY_OUT" as const, label: "Uang keluar" },
  { value: "MONEY_IN" as const, label: "Uang masuk" },
];

export function QuickTemplateManageSheet({
  open,
  onClose,
  templates,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  templates: QuickTemplateDTO[];
  onChanged: (templates: QuickTemplateDTO[]) => void;
}) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState<TransactionType>("MONEY_OUT");
  const [amountDigits, setAmountDigits] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [wallet, setWallet] = useState<Pick<WalletDTO, "id" | "name" | "scope"> | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const count = templates.length;
  const atLimit = count >= 6;
  const amountMinor = amountDigits ? Number(amountDigits) : 0;
  const categories = categoriesForType(type);

  const close = () => {
    setError(null);
    setAdding(false);
    onClose();
  };

  const refresh = async () => {
    const response = await apiRequest<{ templates: QuickTemplateDTO[] }>("/api/templates");
    if (response.ok && response.data) onChanged(response.data.templates);
  };

  const remove = async (template: QuickTemplateDTO) => {
    setDeletingId(template.id);
    setError(null);
    try {
      const response = await apiRequest(`/api/templates/${template.id}`, { method: "DELETE" });
      if (!response.ok) {
        setError(response.data?.error?.message ?? "Tombol belum bisa dihapus.");
        return;
      }
      onChanged(templates.filter((item) => item.id !== template.id));
    } catch {
      setError("Tombol belum bisa dihapus. Periksa koneksimu.");
    } finally {
      setDeletingId(null);
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!label.trim()) {
      setError("Nama tombol wajib diisi.");
      return;
    }
    if (!isValidMoneyAmount(amountMinor)) {
      setError("Jumlah harus lebih dari 0.");
      return;
    }
    if (!category) {
      setError("Pilih kategori yang sesuai.");
      return;
    }
    if (!wallet) {
      setError("Pilih dompet.");
      return;
    }
    setBusy(true);
    try {
      const response = await apiRequest<{ template: QuickTemplateDTO }>("/api/templates", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          label: label.trim(),
          type,
          amountMinor,
          category,
          walletId: wallet.id,
        }),
      });
      if (!response.ok || !response.data?.template) {
        setError(
          response.data?.error?.fieldErrors?.label?.[0] ??
            response.data?.error?.message ??
            "Tombol belum bisa disimpan.",
        );
        return;
      }
      await refresh();
      setLabel("");
      setAmountDigits("");
      setCategory(null);
      setWallet(null);
      setAdding(false);
    } catch {
      setError("Tombol belum bisa disimpan. Periksa koneksimu.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        open={open}
        onClose={close}
        title="Atur Catat 1-ketuk"
        description="Simpan pengeluaran atau pemasukan yang sering dipakai, maksimal 6 tombol."
        footer={(requestClose) => (
          <Button variant="secondary" className="w-full" onClick={requestClose}>
            Selesai
          </Button>
        )}
      >
        {error ? (
          <p role="alert" className="mb-3 rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger">{error}</p>
        ) : null}

        {templates.length === 0 ? (
          <p className="rounded-2xl bg-surface-subtle px-4 py-4 text-sm text-ink-2">
            Belum ada tombol favorit. Tambahkan satu supaya bisa mencatat dalam sekali ketuk.
          </p>
        ) : (
          <ul>
            {templates.map((template) => (
              <li key={template.id} className="flex items-center justify-between gap-3 border-b border-row-divider py-2.5 last:border-b-0">
                <span className="flex min-w-0 items-center gap-2.5">
                  <CategoryIcon category={template.category} size="sm" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ink">{template.label}</span>
                    <span className="block truncate text-xs text-ink-3">
                      {formatIDR(template.amountMinor)} · {categoryLabel(template.category)}
                      {template.wallet ? ` · ${template.wallet.name}` : ""}
                    </span>
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void remove(template)}
                  disabled={deletingId === template.id}
                  aria-label={`Hapus tombol ${template.label}`}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-danger-border bg-danger-bg text-danger transition-colors hover:bg-danger-bg/70 disabled:opacity-60"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        {!atLimit ? (
          adding ? (
            <form onSubmit={create} noValidate className="mt-4 space-y-3 rounded-2xl border border-card-border bg-surface-subtle p-4">
              <div>
                <label htmlFor="qt-label" className="block text-xs font-semibold text-ink">Nama tombol</label>
                <input
                  id="qt-label"
                  value={label}
                  maxLength={60}
                  onChange={(event) => setLabel(event.target.value)}
                  placeholder="Contoh: Kopi susu"
                  className="mt-1 min-h-11 w-full rounded-xl border border-input-border bg-card px-3 text-sm text-ink focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
                />
              </div>
              <SegmentedControl
                label="Jenis transaksi favorit"
                value={type}
                options={TYPE_OPTIONS}
                size="sm"
                className="w-full"
                onChange={(next: TransactionType) => {
                  setType(next);
                  setCategory(null);
                }}
              />
              <div>
                <label htmlFor="qt-amount" className="block text-xs font-semibold text-ink">Jumlah</label>
                <div className="mt-1 flex items-center gap-2 rounded-xl border border-input-border bg-card px-3">
                  <span className="text-sm font-semibold text-ink-2">Rp</span>
                  <MoneyInput
                    id="qt-amount"
                    value={amountDigits}
                    onValueChange={setAmountDigits}
                    placeholder="0"
                    className="min-h-11 w-full min-w-0 bg-transparent text-base font-semibold tabular-nums text-ink outline-none"
                  />
                </div>
              </div>
              <fieldset>
                <legend className="text-xs font-semibold text-ink">Kategori</legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {categories.map((value) => (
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
              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                aria-haspopup="dialog"
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-input-border bg-card px-3 text-left text-sm text-ink"
              >
                <span className="truncate">{wallet ? wallet.name : "Pilih dompet"}</span>
                <span className="shrink-0 text-xs font-semibold text-green">{wallet ? "Ganti" : "Pilih"}</span>
              </button>
              <div className="flex flex-col gap-2 sm:flex-row-reverse">
                <Button type="submit" isLoading={busy} className="sm:flex-1">Simpan tombol</Button>
                <Button type="button" variant="secondary" onClick={() => setAdding(false)} disabled={busy}>
                  Batal
                </Button>
              </div>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-success-border bg-card px-4 text-sm font-semibold text-green hover:bg-surface-subtle"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah tombol favorit
            </button>
          )
        ) : (
          <p className="mt-3 rounded-xl bg-surface-subtle px-3 py-2 text-xs text-ink-2">
            Sudah ada 6 tombol. Hapus salah satu untuk menambah yang baru.
          </p>
        )}
      </Sheet>

      <WalletPickerSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(selected) => setWallet({ id: selected.id, name: selected.name, scope: selected.scope as WalletScope })}
        onCreate={() => setPickerOpen(false)}
        selectedWalletId={wallet?.id ?? null}
        title="Pilih dompet favorit"
        zIndexClassName="z-[100]"
      />
    </>
  );
}
