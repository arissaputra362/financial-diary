"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { ScopePill } from "@/components/wallets/scope";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { todayJakarta } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import { isValidMoneyAmount } from "@/lib/money-input";
import { cn } from "@/lib/utils";
import type {
  GmailSyncItemDTO,
  TransactionDTO,
  TransactionType,
  WalletDTO,
} from "@/types/api";
import { categoriesForType, CATEGORY_LABELS } from "./categories";

const INT32_MAX = 2_147_483_647;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const PHYSICAL_WALLET_PATTERN = /\b(?:tunai|cash|dompet\s+fisik|uang\s+fisik|kas)\b/i;

function institutionLabel(item: GmailSyncItemDTO): string | null {
  const detected = item.detectedInstitutionKey;
  if (detected) {
    return detected.length <= 4 ? detected.toUpperCase() : detected.replace(/\b\w/g, (char) => char.toUpperCase());
  }
  return item.extracted?.sourceInstitution?.trim() || null;
}

function routingHint(item: GmailSyncItemDTO): string | null {
  switch (item.routingReason) {
    case "AMBIGUOUS_MULTIPLE_WALLETS":
      return item.candidateWalletIds.length > 1
        ? `Cocok dengan ${item.candidateWalletIds.length} dompet ${institutionLabel(item) ?? "yang sama"}, pilih satu:`
        : null;
    case "UNMATCHED":
      return "Belum ada dompet yang cocok otomatis. Pilih dompet tujuan:";
    case "FALLBACK":
      return "Dompet dipilih dari dompet cadangan. Periksa lagi sebelum menyimpan.";
    default:
      return item.extracted?.confidence !== undefined && item.extracted.confidence < 0.85
        ? "Keyakinan baca email masih rendah. Periksa nominal, tanggal, dan dompet."
        : null;
  }
}

export function GmailConfirmSheet({
  item,
  wallets,
  walletsLoading,
  onClose,
  onConfirmed,
  onSkipped,
}: {
  item: GmailSyncItemDTO;
  wallets: WalletDTO[];
  walletsLoading: boolean;
  onClose: () => void;
  onConfirmed: (message: string) => void;
  onSkipped: (message: string) => void;
}) {
  const extracted = item.extracted;
  const isCashWithdrawal = Boolean(extracted?.isCashWithdrawal);
  const slipDirection: "MONEY_IN" | "MONEY_OUT" = extracted?.type ?? "MONEY_OUT";
  const initialType: TransactionType = isCashWithdrawal ? "TRANSFER" : slipDirection;
  const initialCategory =
    extracted?.category && categoriesForType(slipDirection).includes(extracted.category)
      ? extracted.category
      : "other";
  const resolvedWalletExists =
    item.resolvedWalletId !== null &&
    wallets.some((wallet) => wallet.id === item.resolvedWalletId);
  const initialWalletId = resolvedWalletExists ? (item.resolvedWalletId ?? "") : "";
  const physicalWalletMatches = wallets.filter(
    (wallet) =>
      wallet.archivedAt === null &&
      wallet.id !== initialWalletId &&
      PHYSICAL_WALLET_PATTERN.test(wallet.name),
  );
  const initialPhysicalWalletId =
    isCashWithdrawal && physicalWalletMatches.length === 1 ? physicalWalletMatches[0]!.id : "";
  const defaultFromWalletId = isCashWithdrawal
    ? initialWalletId
    : slipDirection === "MONEY_OUT"
      ? initialWalletId
      : "";
  const defaultToWalletId = isCashWithdrawal
    ? initialPhysicalWalletId
    : slipDirection === "MONEY_IN"
      ? initialWalletId
      : "";

  const [type, setType] = useState<TransactionType>(initialType);
  const [amountDigits, setAmountDigits] = useState(
    extracted?.amountMinor !== null &&
      extracted?.amountMinor !== undefined &&
      extracted.currencyCode === "IDR"
      ? String(extracted.amountMinor)
      : "",
  );
  const [category, setCategory] = useState(initialCategory);
  const [occurredAt, setOccurredAt] = useState(extracted?.occurredAt ?? todayJakarta());
  const [merchant, setMerchant] = useState(extracted?.merchant ?? "");
  const [walletIdOverride, setWalletIdOverride] = useState<string | null>(null);
  const [fromWalletIdOverride, setFromWalletIdOverride] = useState<string | null>(null);
  const [toWalletIdOverride, setToWalletIdOverride] = useState<string | null>(null);
  const walletId = walletIdOverride ?? initialWalletId;
  const fromWalletId = fromWalletIdOverride ?? defaultFromWalletId;
  const toWalletId = toWalletIdOverride ?? defaultToWalletId;
  const [rememberRule, setRememberRule] = useState(
    Boolean(item.detectedInstitutionKey || extracted?.sourceInstitution),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const amountMinor = amountDigits ? Number(amountDigits) : 0;
  const categories = type === "TRANSFER" ? [] : categoriesForType(type);
  const walletOptions = wallets
    .filter((wallet) => wallet.archivedAt === null)
    .map((wallet) => ({
      value: wallet.id,
      label: `${wallet.name} (${wallet.scope === "SHARING" ? "Bersama" : "Pribadi"})`,
    }));
  const quickWallets = item.candidateWalletIds
    .map((id) => wallets.find((wallet) => wallet.id === id && wallet.archivedAt === null))
    .filter((wallet): wallet is WalletDTO => Boolean(wallet));
  const bank = institutionLabel(item);
  const account = item.detectedAccountLast4 ?? extracted?.accountLast4 ?? null;
  const nonIdr = extracted?.currencyCode && extracted.currencyCode !== "IDR";
  const hint = routingHint(item);

  const changeType = (next: TransactionType) => {
    setType(next);
    if (next === "TRANSFER") {
      if (slipDirection === "MONEY_IN" && !isCashWithdrawal) {
        if (!toWalletId && walletId) setToWalletIdOverride(walletId);
      } else if (!fromWalletId && walletId) {
        setFromWalletIdOverride(walletId);
      }
    } else {
      const directionWallet = isCashWithdrawal
        ? fromWalletId
        : slipDirection === "MONEY_IN"
          ? toWalletId
          : fromWalletId;
      const candidate = walletId || directionWallet || fromWalletId || toWalletId;
      if (candidate) setWalletIdOverride(candidate);
      setCategory((current) => (categoriesForType(next).includes(current) ? current : "other"));
    }
    setFieldErrors((current) => {
      const nextErrors = { ...current };
      delete nextErrors.type;
      delete nextErrors.category;
      delete nextErrors.walletId;
      delete nextErrors.fromWalletId;
      delete nextErrors.toWalletId;
      return nextErrors;
    });
  };

  const validate = (): Record<string, string[]> => {
    const errors: Record<string, string[]> = {};
    if (!isValidMoneyAmount(amountMinor)) {
      errors.amountMinor = ["Jumlah harus lebih dari 0."];
    } else if (amountMinor > INT32_MAX) {
      errors.amountMinor = ["Jumlah terlalu besar."];
    }
    if (type === "TRANSFER") {
      if (!fromWalletId) {
        errors.fromWalletId = ["Pilih dompet asal."];
      }
      if (!toWalletId) {
        errors.toWalletId = ["Pilih dompet tujuan."];
      } else if (fromWalletId && fromWalletId === toWalletId) {
        errors.toWalletId = ["Dompet asal dan tujuan harus berbeda."];
      }
    } else {
      if (!categories.includes(category)) {
        errors.category = ["Pilih kategori yang sesuai."];
      }
      if (!walletId) {
        errors.walletId = ["Pilih dompet tujuan."];
      }
    }
    if (!DATE_ONLY.test(occurredAt)) {
      errors.occurredAt = ["Tanggal tidak valid."];
    } else if (occurredAt > todayJakarta()) {
      errors.occurredAt = ["Tanggal tidak boleh di masa depan."];
    }
    if (merchant.trim().length > 120) {
      errors.merchant = ["Nama toko maksimal 120 karakter."];
    }
    setFieldErrors(errors);
    return errors;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const errors = validate();
    if (Object.keys(errors).length > 0) return;
    setSubmitting(true);
    try {
      const response = await apiRequest<{
        transaction: TransactionDTO;
        transactions?: TransactionDTO[];
        item: GmailSyncItemDTO;
        createdRule?: unknown;
      }>(`/api/integrations/gmail/items/${item.id}/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...idempotencyHeaders(),
        },
        body: JSON.stringify(
          type === "TRANSFER"
            ? {
                type,
                amountMinor,
                occurredAt,
                merchant: merchant.trim() || undefined,
                fromWalletId,
                toWalletId,
              }
            : {
                type,
                amountMinor,
                category,
                occurredAt,
                merchant: merchant.trim() || undefined,
                walletId,
                rememberWalletRule: rememberRule,
              },
        ),
      });
      if (response.status === 401) {
        setFormError("Sesi berakhir. Masuk lagi untuk menyimpan.");
        return;
      }
      if (!response.ok) {
        setFieldErrors(response.data?.error?.fieldErrors ?? {});
        setFormError(response.data?.error?.message ?? "Transaksi belum bisa disimpan. Coba lagi.");
        return;
      }
      onConfirmed(
        type === "TRANSFER"
          ? response.data?.transactions?.length === 2
            ? "Transfer tersimpan sebagai dua catatan berpasangan."
            : "Transfer tersimpan."
          : response.data?.createdRule
            ? "Transaksi tersimpan dan aturan dompet diingat."
            : "Transaksi tersimpan.",
      );
    } catch {
      setFormError("Koneksi bermasalah. Transaksi belum bisa disimpan.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    setFormError(null);
    setSkipping(true);
    try {
      const response = await apiRequest(`/api/integrations/gmail/items/${item.id}/skip`, {
        method: "POST",
      });
      if (!response.ok) {
        setFormError(response.data?.error?.message ?? "Slip Gmail belum bisa diabaikan.");
        return;
      }
      onSkipped("Slip Gmail diabaikan.");
    } catch {
      setFormError("Koneksi bermasalah. Slip belum bisa diabaikan.");
    } finally {
      setSkipping(false);
    }
  };

  const busy = submitting || skipping;
  const quickWalletSelectedId =
    type === "TRANSFER"
      ? slipDirection === "MONEY_IN"
        ? toWalletId
        : fromWalletId
      : walletId;
  const selectQuickWallet = (id: string) => {
    if (type === "TRANSFER") {
      if (slipDirection === "MONEY_IN" && !isCashWithdrawal) {
        setToWalletIdOverride(id);
        if (fromWalletId === id) setFromWalletIdOverride("");
      } else {
        setFromWalletIdOverride(id);
        if (toWalletId === id) setToWalletIdOverride("");
      }
    } else {
      setWalletIdOverride(id);
    }
    setFieldErrors((current) => {
      const nextErrors = { ...current };
      delete nextErrors.walletId;
      delete nextErrors.fromWalletId;
      delete nextErrors.toWalletId;
      return nextErrors;
    });
  };
  const quickWalletPicker =
    quickWallets.length > 0 ? (
      <div>
        <p className="text-sm font-medium text-ink-2">
          {hint ?? "Pilih salah satu dompet yang cocok:"}
        </p>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {quickWallets.map((wallet) => {
            const selected = quickWalletSelectedId === wallet.id;
            return (
              <button
                key={wallet.id}
                type="button"
                aria-pressed={selected}
                onClick={() => selectQuickWallet(wallet.id)}
                className={cn(
                  "flex min-h-14 items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-left transition-colors",
                  selected
                    ? "border-brand-green bg-mint text-green"
                    : "border-input-border bg-card text-ink hover:bg-surface-subtle",
                )}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{wallet.name}</span>
                  <span className="mt-0.5 block text-[11px] text-ink-2">
                    {wallet.scope === "SHARING" ? "Dompet keluarga" : "Dompet pribadi"}
                  </span>
                </span>
                <ScopePill scope={wallet.scope} />
              </button>
            );
          })}
        </div>
      </div>
    ) : hint ? (
      <p className="rounded-2xl bg-surface-subtle px-3.5 py-3 text-xs text-ink-2">{hint}</p>
    ) : null;

  return (
    <Sheet
      open
      title="Konfirmasi Slip Gmail"
      description={`Dari ${item.sender}${account ? ` · Rekening *${account}` : ""}`}
      onClose={busy ? () => undefined : onClose}
    >
      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
        {item.status === "DUPLICATE" ? (
          <div className="flex items-start gap-2 rounded-2xl border border-warning-border bg-warning-bg px-3.5 py-3 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>Slip ini mirip transaksi yang sudah ada. Periksa lagi sebelum menyimpan.</p>
          </div>
        ) : null}

        {nonIdr ? (
          <div className="flex items-start gap-2 rounded-2xl border border-warning-border bg-warning-bg px-3.5 py-3 text-xs text-warning">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>
              Email memakai {extracted?.currencyCode}. Isi nominal Rupiah akhir yang benar sebelum
              menyimpan.
            </p>
          </div>
        ) : null}

        <div>
          <p className="text-sm font-medium text-ink-2">Jenis transaksi</p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Jenis transaksi">
            {(
              [
                ["MONEY_OUT", "Uang keluar"],
                ["MONEY_IN", "Uang masuk"],
                ["TRANSFER", "Transfer"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={type === value}
                onClick={() => changeType(value)}
                className={cn(
                  "min-h-11 rounded-2xl border px-2 text-xs font-semibold transition-colors sm:px-3 sm:text-sm",
                  type === value
                    ? "border-brand-green bg-mint text-green"
                    : "border-input-border bg-card text-ink-2 hover:bg-surface-subtle",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          {isCashWithdrawal ? (
            <p className="mt-2 rounded-2xl bg-surface-subtle px-3.5 py-3 text-xs text-ink-2">
              Slip tarik tunai diarahkan ke <strong className="text-ink">Transfer</strong> dari
              dompet bank ke dompet fisik/tunai. Kamu tetap bisa mengubahnya ke{" "}
              <strong className="text-ink">Uang keluar</strong> jika ingin dicatat sebagai
              pengeluaran.
            </p>
          ) : type === "TRANSFER" ? (
            <p className="mt-2 text-xs text-ink-3">
              Pindah saldo antar dompet sendiri dicatat sebagai dua leg berpasangan tanpa mengubah
              total pemasukan atau pengeluaran.
            </p>
          ) : null}
          {fieldErrors.type?.[0] ? (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {fieldErrors.type[0]}
            </p>
          ) : null}
        </div>

        <Field id="gmail-amount" label="Nominal (IDR)" required error={fieldErrors.amountMinor?.[0]}>
          <div className="flex items-center gap-2 rounded-2xl border border-input-border bg-card px-4 py-3 focus-within:border-green focus-within:ring-4 focus-within:ring-green/15">
            <span className="text-lg font-semibold text-ink-2">Rp</span>
            <MoneyInput
              id="gmail-amount"
              value={amountDigits}
              onValueChange={setAmountDigits}
              placeholder="0"
              aria-invalid={fieldErrors.amountMinor ? true : undefined}
              className="w-full min-w-0 bg-transparent text-xl font-bold tabular-nums text-ink outline-none placeholder:text-placeholder/60"
            />
          </div>
          {amountDigits && isValidMoneyAmount(amountMinor) ? (
            <p className="text-xs text-ink-3">Terbaca: {formatIDR(amountMinor)}</p>
          ) : null}
        </Field>

        <div className={cn("grid gap-4", type !== "TRANSFER" && "sm:grid-cols-2")}>
          <Input
            id="gmail-merchant"
            label={type === "TRANSFER" ? "Keterangan transfer (opsional)" : "Nama toko"}
            value={merchant}
            maxLength={120}
            error={fieldErrors.merchant?.[0]}
            placeholder={type === "TRANSFER" ? "Contoh: Top up dompet" : "Contoh: Kopi Kenangan"}
            onChange={(event) => setMerchant(event.target.value)}
          />
          {type !== "TRANSFER" ? (
            <Select
              id="gmail-category"
              label="Kategori"
              value={category}
              error={fieldErrors.category?.[0]}
              options={categories.map((value) => ({
                value,
                label: CATEGORY_LABELS[value] ?? value,
              }))}
              onChange={(event) => setCategory(event.target.value)}
            />
          ) : null}
        </div>

        <div>
          <label
            htmlFor="gmail-occurred-at"
            className="text-sm font-medium tracking-normal text-ink-2"
          >
            Tanggal
          </label>
          <input
            id="gmail-occurred-at"
            type="date"
            value={occurredAt}
            max={todayJakarta()}
            onChange={(event) => setOccurredAt(event.target.value)}
            aria-invalid={fieldErrors.occurredAt ? true : undefined}
            className="mt-1.5 min-h-11 w-full rounded-2xl border border-input-border bg-card px-3 text-sm text-ink accent-green focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
          />
          {fieldErrors.occurredAt?.[0] ? (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {fieldErrors.occurredAt[0]}
            </p>
          ) : null}
        </div>

        {walletsLoading && wallets.length === 0 ? (
          <p className="text-sm text-ink-2" aria-live="polite">
            Memuat daftar dompet...
          </p>
        ) : type === "TRANSFER" ? (
          <>
            {quickWalletPicker}
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                id="gmail-from-wallet"
                label="Dompet asal"
                value={fromWalletId}
                onChange={(event) => {
                  setFromWalletIdOverride(event.target.value);
                  setFieldErrors((current) => {
                    const nextErrors = { ...current };
                    delete nextErrors.fromWalletId;
                    delete nextErrors.toWalletId;
                    return nextErrors;
                  });
                }}
                placeholder="Pilih dompet asal"
                error={fieldErrors.fromWalletId?.[0]}
                options={walletOptions}
              />
              <Select
                id="gmail-to-wallet"
                label="Dompet tujuan"
                value={toWalletId}
                onChange={(event) => {
                  setToWalletIdOverride(event.target.value);
                  setFieldErrors((current) => {
                    const nextErrors = { ...current };
                    delete nextErrors.toWalletId;
                    return nextErrors;
                  });
                }}
                placeholder="Pilih dompet tujuan"
                error={fieldErrors.toWalletId?.[0]}
                options={walletOptions}
              />
            </div>
          </>
        ) : (
          <>
            {quickWalletPicker}
            <Select
              id="gmail-wallet"
              label="Dompet tujuan"
              value={walletId}
              onChange={(event) => {
                setWalletIdOverride(event.target.value);
                setFieldErrors((current) => {
                  const nextErrors = { ...current };
                  delete nextErrors.walletId;
                  return nextErrors;
                });
              }}
              placeholder="Pilih dompet"
              error={fieldErrors.walletId?.[0]}
              options={walletOptions}
            />
          </>
        )}

        {type !== "TRANSFER" ? (
          <label className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-2xl border border-card-border bg-surface-subtle px-3.5 py-3 text-xs text-ink-2">
            <input
              type="checkbox"
              checked={rememberRule}
              onChange={(event) => setRememberRule(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-green"
            />
            <span>
              <strong className="text-ink">Ingat pilihan ini:</strong> Transaksi{" "}
              {bank ?? "dari pengirim ini"}
              {account ? ` (*${account})` : ""} berikutnya langsung masuk ke dompet yang dipilih.
            </span>
          </label>
        ) : null}

        {formError ? (
          <p role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm text-danger">
            {formError}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void handleSkip()}
            isLoading={skipping}
            loadingLabel="Mengabaikan"
            disabled={submitting}
          >
            Abaikan
          </Button>
          <Button
            type="submit"
            isLoading={submitting}
            loadingLabel="Menyimpan"
            disabled={skipping || (walletsLoading && wallets.length === 0)}
          >
            Simpan Transaksi
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
