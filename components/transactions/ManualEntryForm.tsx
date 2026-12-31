"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  CircleDollarSign,
  Wallet as WalletIcon,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Input } from "@/components/ui/Input";
import { MoneyInput } from "@/components/ui/MoneyInput";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TextArea } from "@/components/ui/TextArea";
import { ScopePill } from "@/components/wallets/scope";
import { WalletFormSheet } from "@/components/wallets/WalletFormSheet";
import { WalletPickerSheet } from "@/components/wallets/WalletPickerSheet";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { todayJakarta, toJakartaDateOnly, yesterdayJakarta } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import { isValidMoneyAmount } from "@/lib/money-input";
import { cn } from "@/lib/utils";
import type { TransactionDTO, TransactionType, WalletDTO, WalletRefDTO } from "@/types/api";
import { categoriesForType, CategoryIcon, CATEGORY_LABELS, isTransferLeg } from "./categories";
import { resolveFirstErrorFocusSelector } from "./manual-entry-focus";

const INT32_MAX = 2_147_483_647;
const LAST_USED_WALLET_KEY = "financial-diary:last-used-wallet-id";
const LAST_USED_CATEGORY_KEY = "financial-diary:last-used-category";

const readStoredValue = (key: string): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeStoredValue = (key: string, value: string): void => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* Local preference write must not affect saved transaction success. */
  }
};

export interface ManualEntryFormProps {
  onCreated?: (rows: TransactionDTO[]) => void;
  initialRow?: TransactionDTO;
  initialType?: TransactionType;
  onUpdated?: (rows: TransactionDTO[]) => void;
  onCancel: () => void;
  onSwitchToScan?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  /** Parent-known active favorite count; falls back to a local fetch when absent. */
  templateCount?: number | null;
  onFavoriteSaved?: () => void;
}

/**
 * Money in / money out / transfer form (design 03 §2). Transfer asks for the
 * amount once; the server creates both legs. All copy is plain Indonesian and
 * errors render per field.
 */
export function ManualEntryForm({ onCreated, initialRow, initialType = "MONEY_OUT", onUpdated, onCancel, onSwitchToScan, onDirtyChange, onBusyChange, templateCount, onFavoriteSaved }: ManualEntryFormProps) {
  const initialRowId = initialRow?.id;
  const isEditing = Boolean(initialRowId);
  const formRef = useRef<HTMLFormElement>(null);
  const formErrorRef = useRef<HTMLParagraphElement>(null);
  const initialDate = initialRow ? toJakartaDateOnly(new Date(initialRow.occurredAt)) : todayJakarta();
  const initialIsTransfer = initialRow ? isTransferLeg(initialRow) : false;
  const initialTypeValue: TransactionType = initialRow
    ? initialIsTransfer
      ? "TRANSFER"
      : initialRow.type
    : initialType;
  const initialFromWallet: WalletDTO | WalletRefDTO | null =
    initialRow && initialIsTransfer
      ? initialRow.type === "MONEY_OUT"
        ? initialRow.wallet
        : (initialRow.transferCounterpartWallet ?? null)
      : null;
  const initialToWallet: WalletDTO | WalletRefDTO | null =
    initialRow && initialIsTransfer
      ? initialRow.type === "MONEY_IN"
        ? initialRow.wallet
        : (initialRow.transferCounterpartWallet ?? null)
      : null;
  const [lastUsedWalletId, setLastUsedWalletId] = useState<string | null>(null);
  const [lastUsedCategory, setLastUsedCategory] = useState<string | null>(null);
  const [type, setType] = useState<TransactionType>(initialTypeValue);
  const [amountDigits, setAmountDigits] = useState(initialRow ? String(initialRow.amountMinor) : "");
  const [category, setCategory] = useState<string | null>(initialRow?.category ?? null);
  const [dateChoice, setDateChoice] = useState<"today" | "yesterday" | "custom">(() =>
    initialDate === todayJakarta() ? "today" : initialDate === yesterdayJakarta() ? "yesterday" : "custom",
  );
  const [customDate, setCustomDate] = useState(initialDate);
  const [merchant, setMerchant] = useState(initialRow?.merchant ?? "");
  const [note, setNote] = useState(initialRow?.note ?? "");
  const [wallet, setWallet] = useState<WalletDTO | WalletRefDTO | null>(
    initialRow && !initialIsTransfer ? initialRow.wallet : null,
  );
  const [fromWallet, setFromWallet] = useState<WalletDTO | WalletRefDTO | null>(initialFromWallet);
  const [toWallet, setToWallet] = useState<WalletDTO | WalletRefDTO | null>(initialToWallet);
  const [pickerTarget, setPickerTarget] = useState<"wallet" | "from" | "to" | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  /*
    C-32: creating a wallet from inside the picker closes the picker first, so
    the create sheet remembers which field the new wallet belongs to. Clearing
    it never reopens the picker.
  */
  const [createTarget, setCreateTarget] = useState<"wallet" | "from" | "to" | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(Boolean(initialRow));
  const [saveAsTemplate, setSaveAsTemplate] = useState(false);
  const [loadedTemplateCount, setLoadedTemplateCount] = useState<number | null>(null);

  // Read local preferences after hydration so server and first client render match.
  useEffect(() => {
    if (initialRowId || initialType === "TRANSFER") return;
    const frame = window.requestAnimationFrame(() => {
      const savedWalletId = readStoredValue(LAST_USED_WALLET_KEY);
      const savedCategory = readStoredValue(LAST_USED_CATEGORY_KEY);
      setLastUsedWalletId(savedWalletId);
      if (savedCategory && categoriesForType(initialType).includes(savedCategory)) {
        setLastUsedCategory(savedCategory);
        setCategory((current) => current ?? savedCategory);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [initialRowId, initialType]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLInputElement>("#amount")?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [initialRowId]);

  useEffect(() => {
    if (initialRowId || templateCount !== undefined) return;
    let active = true;
    apiRequest<{ templates: unknown[] }>("/api/templates")
      .then((response) => {
        if (active && response.ok) setLoadedTemplateCount(response.data?.templates?.length ?? 0);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialRowId, templateCount]);

  useEffect(() => {
    if (initialRowId || type === "TRANSFER" || !lastUsedWalletId) return;

    let active = true;
    void apiRequest<{ wallets: WalletDTO[] }>("/api/wallets?view=active")
      .then((response) => {
        if (!active || !response.ok) return;
        const matched = (response.data?.wallets ?? []).find((item) => item.id === lastUsedWalletId);
        if (!matched) return;
        setWallet((current) => current ?? matched);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [initialRowId, lastUsedWalletId, type]);

  const isDirty =
    type !== initialTypeValue ||
    amountDigits !== (initialRow ? String(initialRow.amountMinor) : "") ||
    category !== (initialRow?.category ?? null) ||
    merchant !== (initialRow?.merchant ?? "") ||
    note !== (initialRow?.note ?? "") ||
    dateChoice !== (initialDate === todayJakarta() ? "today" : initialDate === yesterdayJakarta() ? "yesterday" : "custom") ||
    customDate !== initialDate ||
    (wallet?.id ?? null) !==
      (initialRow
        ? initialIsTransfer
          ? null
          : (initialRow.wallet?.id ?? null)
        : lastUsedWalletId) ||
    (fromWallet?.id ?? null) !== (initialFromWallet?.id ?? null) ||
    (toWallet?.id ?? null) !== (initialToWallet?.id ?? null);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    onBusyChange?.(submitting);
  }, [submitting, onBusyChange]);

  const occurredAt = dateChoice === "today" ? todayJakarta() : dateChoice === "yesterday" ? yesterdayJakarta() : customDate;
  const amountMinor = amountDigits ? Number(amountDigits) : 0;
  const categories = categoriesForType(type);
  const showWalletLastUsed = !isEditing && type !== "TRANSFER" && Boolean(wallet?.id && lastUsedWalletId && wallet.id === lastUsedWalletId);
  const showCategoryLastUsed = !isEditing && type !== "TRANSFER" && Boolean(category && lastUsedCategory && category === lastUsedCategory);
  const detailsExpanded = isEditing || detailsOpen || Boolean(fieldErrors.merchant?.[0] || fieldErrors.note?.[0]);

  /** Writes a wallet into the field the picker (or create sheet) was opened for. */
  const bindWallet = (target: "wallet" | "from" | "to" | null, selected: WalletDTO) => {
    if (target === "from") setFromWallet(selected);
    else if (target === "to") setToWallet(selected);
    else setWallet(selected);
  };

  /** A bound wallet clears its own server-side validation message. */
  const clearWalletFieldErrors = () => {
    setFieldErrors((current) => {
      const next = { ...current };
      delete next.walletId;
      delete next.fromWalletId;
      delete next.toWalletId;
      return next;
    });
  };

  const changeType = (next: TransactionType) => {
    if (isEditing) {
      if (type === "MONEY_OUT" && next === "TRANSFER" && !fromWallet && wallet) setFromWallet(wallet);
      if (type === "MONEY_IN" && next === "TRANSFER" && !toWallet && wallet) setToWallet(wallet);
      if (type === "TRANSFER" && next !== "TRANSFER" && !wallet) {
        const preferred =
          next === "MONEY_IN" ? (toWallet ?? fromWallet) : (fromWallet ?? toWallet);
        if (preferred) setWallet(preferred);
      }
    }
    setType(next);
    if (!isEditing && next !== "TRANSFER") {
      setCategory((current) => {
        if (current && categoriesForType(next).includes(current)) return current;
        return lastUsedCategory && categoriesForType(next).includes(lastUsedCategory) ? lastUsedCategory : null;
      });
    } else if (next !== "TRANSFER" && category && !categoriesForType(next).includes(category)) {
      setCategory(null);
    }
    setFieldErrors({});
    setFormError(null);
  };

  const focusFirstError = (errors: Record<string, string[] | undefined>, hasFormError = false) => {
    const selector = resolveFirstErrorFocusSelector(errors, { type, dateChoice });
    // Wait one frame so conditional fields (e.g. detailsExpanded) mount and unhide before focusing.
    window.requestAnimationFrame(() => {
      if (selector) {
        formRef.current?.querySelector<HTMLElement>(selector)?.focus();
      } else if (hasFormError) {
        formErrorRef.current?.focus();
      }
    });
  };

  const validate = (): Record<string, string[]> => {
    const errors: Record<string, string[]> = {};
    if (!isValidMoneyAmount(amountMinor)) {
      errors.amountMinor = ["Jumlah harus lebih dari 0."];
    } else if (amountMinor > INT32_MAX) {
      errors.amountMinor = ["Jumlah terlalu besar."];
    }
    if (type !== "TRANSFER" && !category) {
      errors.category = ["Pilih kategori yang sesuai."];
    }
    if (type === "TRANSFER") {
      if (!fromWallet) errors.fromWalletId = ["Pilih dompet asal."];
      if (!toWallet) errors.toWalletId = ["Pilih dompet tujuan."];
      else if (fromWallet && fromWallet.id === toWallet.id) {
        errors.toWalletId = ["Dompet asal dan tujuan harus berbeda."];
      }
    } else if (!wallet) {
      errors.walletId = ["Pilih dompet."];
    }
    if (occurredAt > todayJakarta()) {
      errors.occurredAt = ["Tanggal tidak boleh di masa depan."];
    }
    if (merchant.length > 120) {
      errors.merchant = ["Nama toko maksimal 120 karakter."];
    }
    if (note.length > 500) {
      errors.note = ["Catatan maksimal 500 karakter."];
    }
    setFieldErrors(errors);
    return errors;
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const validationErrors = validate();
    if (Object.keys(validationErrors).length > 0) {
      focusFirstError(validationErrors);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        type,
        amountMinor,
        occurredAt,
        merchant: merchant.trim() || undefined,
        note: note.trim() || undefined,
        ...(type === "TRANSFER"
          ? { fromWalletId: fromWallet?.id, toWalletId: toWallet?.id }
          : { category, walletId: wallet?.id }),
      };
      const response = await apiRequest<{ transactions: TransactionDTO[] }>(
        initialRow ? `/api/transactions/${initialRow.id}` : "/api/transactions",
        {
          method: initialRow ? "PATCH" : "POST",
          headers: {
            "content-type": "application/json",
            ...(!initialRow ? idempotencyHeaders() : {}),
          },
          body: JSON.stringify(payload),
        },
      );

      if (response.status === 401) {
        setFormError("Sesi berakhir. Masuk lagi untuk menyimpan.");
        focusFirstError({}, true);
        return;
      }
      if (!response.ok) {
        const serverErrors = response.data?.error?.fieldErrors ?? {};
        const firstFieldError = Object.values(serverErrors).flat()[0];
        setFieldErrors(serverErrors);
        setFormError(firstFieldError ?? response.data?.error?.message ?? "Transaksi belum tersimpan. Coba lagi.");
        focusFirstError(serverErrors, true);
        return;
      }
      if (!initialRow && type !== "TRANSFER" && wallet?.id && category) {
        writeStoredValue(LAST_USED_WALLET_KEY, wallet.id);
        writeStoredValue(LAST_USED_CATEGORY_KEY, category);
      }
      if (!initialRow && saveAsTemplate && type === "MONEY_OUT" && wallet?.id && category) {
        try {
          await apiRequest("/api/templates", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              label: (merchant.trim() || CATEGORY_LABELS[category] || "Pengeluaran").slice(0, 60),
              type: "MONEY_OUT",
              amountMinor,
              category,
              walletId: wallet.id,
              note: note.trim() || null,
            }),
          });
          onFavoriteSaved?.();
        } catch {
          /* The saved transaction stays valid even if the favorite was not stored. */
        }
      }
      const savedRows = response.data?.transactions ?? [];
      if (initialRow) {
        if (savedRows.length === 0) {
          setFormError("Perubahan belum dapat ditampilkan. Muat ulang transaksi.");
          focusFirstError({}, true);
          return;
        }
        onUpdated?.(savedRows);
      } else {
        onCreated?.(savedRows);
      }
    } catch {
      setFormError("Transaksi belum tersimpan. Periksa koneksimu lalu coba lagi.");
      focusFirstError({}, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-5 overflow-x-hidden">
      <fieldset>
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-2">
          Jenis transaksi <span className="text-danger" aria-hidden="true">*</span>
        </legend>
        <SegmentedControl
          label="Jenis transaksi"
          value={type}
          options={[
            { value: "MONEY_OUT", label: "Uang keluar (-)" },
            { value: "MONEY_IN", label: "Uang masuk (+)" },
            { value: "TRANSFER", label: "Transfer" },
          ]}
          onChange={changeType}
          size="sm"
          className="mt-2 w-full"
        />
      </fieldset>

      <Field
        id="amount"
        label="Jumlah"
        required
        error={fieldErrors.amountMinor?.[0]}
        helperText={type === "TRANSFER" ? "Masukkan sekali saja, kedua sisi dibuat otomatis." : undefined}
      >
        <div className="flex items-center gap-2 rounded-2xl border border-input-border bg-card px-4 py-3 focus-within:border-green focus-within:ring-4 focus-within:ring-green/15">
          <span className="text-lg font-semibold text-ink-2">Rp</span>
          <MoneyInput
            id="amount"
            value={amountDigits}
            onValueChange={setAmountDigits}
            placeholder="0"
            aria-invalid={fieldErrors.amountMinor ? true : undefined}
            className="w-full min-w-0 bg-transparent text-2xl font-bold tabular-nums text-ink outline-none placeholder:text-placeholder/60"
          />
        </div>
        {amountDigits ? (
          <p className="text-xs text-ink-3">Terbaca: {formatIDR(amountMinor)}</p>
        ) : null}
      </Field>

      {type === "TRANSFER" ? (
        <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
          <WalletField
            buttonId="from-wallet-picker"
            label="Dari dompet"
            wallet={fromWallet}
            error={fieldErrors.fromWalletId?.[0]}
            onPick={() => setPickerTarget("from")}
          />
          <WalletField
            buttonId="to-wallet-picker"
            label="Ke dompet"
            wallet={toWallet}
            error={fieldErrors.toWalletId?.[0]}
            onPick={() => setPickerTarget("to")}
          />
        </div>
      ) : (
        <WalletField
          buttonId="wallet-picker"
          label={type === "MONEY_IN" ? "Ke dompet" : "Dari dompet"}
          wallet={wallet}
          error={fieldErrors.walletId?.[0]}
          hint={showWalletLastUsed ? "Terakhir dipakai" : undefined}
          isLastUsed={showWalletLastUsed}
          onPick={() => setPickerTarget("wallet")}
        />
      )}

      {type !== "TRANSFER" ? (
        <fieldset data-field="category">
          <legend className="sr-only">Kategori</legend>
          <div className="flex items-center justify-between gap-2">
            <span aria-hidden="true" className="text-xs font-medium uppercase tracking-wider text-ink-2">
              Kategori <span className="text-danger">*</span>
            </span>
            {showCategoryLastUsed ? (
              <span className="rounded-full bg-mint px-2 py-0.5 text-[11px] font-semibold text-green">
                Terakhir dipakai
              </span>
            ) : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {categories.map((value) => {
              const selected = category === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={selected}
                  aria-label={CATEGORY_LABELS[value]}
                  onClick={() => setCategory(value)}
                  className={cn(
                    "flex min-h-11 max-w-full items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-all",
                    selected
                      ? "border-brand-green bg-mint text-green"
                      : "border-card-border bg-card text-ink-2 hover:bg-surface-subtle",
                  )}
                >
                  <CategoryIcon category={value} size="sm" />
                  {CATEGORY_LABELS[value]}
                </button>
              );
            })}
          </div>
          {fieldErrors.category?.[0] ? (
            <p role="alert" className="mt-1.5 text-xs text-danger">
              {fieldErrors.category[0]}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <fieldset data-field="occurredAt">
        <legend className="text-xs font-medium uppercase tracking-wider text-ink-2">
          Tanggal <span className="text-danger" aria-hidden="true">*</span>
        </legend>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {(
            [
              ["today", "Hari ini"],
              ["yesterday", "Kemarin"],
              ["custom", "Pilih tanggal"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={dateChoice === value}
              onClick={() => setDateChoice(value)}
              className={cn(
                "min-h-11 rounded-full px-4 text-sm font-semibold transition-colors",
                dateChoice === value
                  ? "bg-brand-green text-white"
                  : "border border-card-border bg-card text-ink-2 hover:bg-surface-subtle",
              )}
            >
              {label}
            </button>
          ))}
          {dateChoice === "custom" ? (
            <input
              id="occurred-at-date"
              type="date"
              aria-label="Tanggal transaksi"
              value={customDate}
              max={todayJakarta()}
              onChange={(event) => setCustomDate(event.target.value)}
              className="min-h-11 rounded-2xl border border-input-border bg-card px-3 text-sm text-ink accent-green focus:border-green focus:outline-none focus:ring-4 focus:ring-green/15"
            />
          ) : null}
        </div>
        {fieldErrors.occurredAt?.[0] ? (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            {fieldErrors.occurredAt[0]}
          </p>
        ) : null}
      </fieldset>

      {isEditing ? (
        <>
          <Input
            id="merchant"
            label="Nama toko (opsional)"
            value={merchant}
            maxLength={120}
            error={fieldErrors.merchant?.[0]}
            placeholder="mis. Pasar Segar"
            onChange={(event) => setMerchant(event.target.value)}
          />

          <TextArea
            id="note"
            label="Catatan (opsional)"
            value={note}
            maxLength={500}
            error={fieldErrors.note?.[0]}
            placeholder='mis. "Belanja mingguan di pasar"'
            onChange={(event) => setNote(event.target.value)}
          />
        </>
      ) : (
        <>
          <div className="h-px bg-card-border" />
          <button
            id="transaction-details-toggle"
            type="button"
            aria-expanded={detailsExpanded}
            aria-controls="transaction-details-body"
            onClick={() => setDetailsOpen((current) => !current)}
            className="flex min-h-11 w-full items-center justify-between rounded-xl px-1 text-left text-sm font-semibold text-ink-2"
          >
            <span>
              Toko dan catatan <span className="text-ink-3">· Opsional</span>
            </span>
            {detailsExpanded ? (
              <ChevronUp className="h-4 w-4 text-ink-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-ink-3" aria-hidden="true" />
            )}
          </button>
          <div id="transaction-details-body" className={cn("grid gap-4", detailsExpanded ? "grid" : "hidden", "sm:grid-cols-2")}>
            <Input
              id="merchant"
              label="Nama toko (opsional)"
              value={merchant}
              maxLength={120}
              error={fieldErrors.merchant?.[0]}
              placeholder="Contoh: Pasar Segar"
              onChange={(event) => setMerchant(event.target.value)}
            />
            <TextArea
              id="note"
              label="Catatan (opsional)"
              value={note}
              maxLength={500}
              error={fieldErrors.note?.[0]}
              placeholder="Tambahkan catatan"
              rows={2}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </>
      )}

      {!initialRow && type === "MONEY_OUT" && (templateCount ?? loadedTemplateCount ?? 0) < 6 ? (
        <label className="flex min-h-11 items-center gap-2.5 text-sm font-semibold text-ink">
          <input
            type="checkbox"
            checked={saveAsTemplate}
            onChange={(event) => setSaveAsTemplate(event.target.checked)}
            className="h-[18px] w-[18px] accent-brand-green"
          />
          Simpan juga sebagai tombol Catat 1-ketuk
        </label>
      ) : null}

      {formError ? (
        <p ref={formErrorRef} tabIndex={-1} role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm text-danger">
          {formError}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row-reverse">
        <Button type="submit" size="lg" isLoading={submitting} loadingLabel={initialRow ? "Menyimpan perubahan" : "Menyimpan"} className="sm:flex-1">
          {initialRow ? "Simpan perubahan" : "Simpan transaksi"}
        </Button>
        <Button type="button" variant="secondary" size="lg" onClick={onCancel} disabled={submitting}>
          Batal
        </Button>
      </div>

      {!initialRow ? (
        <p className="flex items-center justify-center gap-1.5 text-xs text-ink-3">
          <CircleDollarSign className="h-3.5 w-3.5" aria-hidden="true" />
          Ada struk?{" "}
          <button type="button" onClick={() => onSwitchToScan?.()} className="font-semibold text-green underline">
            Scan struk
          </button>
        </p>
      ) : null}
      </form>

      <WalletPickerSheet
        key={pickerKey}
        open={pickerTarget !== null}
        selectedWalletId={
          pickerTarget === "from"
            ? (fromWallet?.id ?? null)
            : pickerTarget === "to"
              ? (toWallet?.id ?? null)
              : (wallet?.id ?? null)
        }
        onClose={() => setPickerTarget(null)}
        onSelect={(selected) => {
          bindWallet(pickerTarget, selected);
          clearWalletFieldErrors();
        }}
        onCreate={() => {
          /*
            C-32: the picker closes first, then the create sheet opens on top of
            it. `pickerKey` remounts the picker so its list is refetched (and the
            new wallet appears) the next time it opens.
          */
          setCreateTarget(pickerTarget);
          setPickerTarget(null);
          setPickerKey((key) => key + 1);
          setFormOpen(true);
        }}
      />

      <WalletFormSheet
        key={formOpen ? "open" : "closed"}
        open={formOpen}
        mode="create"
        onClose={() => {
          /* Cancelling leaves the field value exactly as it was. */
          setFormOpen(false);
          setCreateTarget(null);
        }}
        onSaved={(created) => {
          /* C-32: auto-select into the field the picker was opened for. */
          bindWallet(createTarget, created);
          clearWalletFieldErrors();
          setFormOpen(false);
          setCreateTarget(null);
        }}
      />
    </>
  );
}

function WalletField({
  buttonId,
  label,
  wallet,
  error,
  hint,
  isLastUsed = false,
  onPick,
}: {
  buttonId?: string;
  label: string;
  wallet: Pick<WalletDTO, "id" | "name" | "scope"> | null;
  error?: string;
  hint?: string;
  isLastUsed?: boolean;
  onPick: () => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium uppercase tracking-wider text-ink-2">
          {label} <span className="text-danger" aria-hidden="true">*</span>
        </p>
        {hint ? <span className="text-[11px] font-semibold text-ink-3">{hint}</span> : null}
      </div>
      <button
        id={buttonId}
        type="button"
        onClick={onPick}
        aria-haspopup="dialog"
        className={cn(
          "mt-1.5 flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl border bg-card px-4 text-left",
          error ? "border-danger" : "border-input-border",
        )}
      >
        {wallet ? (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <ScopePill scope={wallet.scope} className="shrink-0" />
            <span className="min-w-0 truncate text-[15px] font-semibold text-ink">
              {wallet.name}
            </span>
            {isLastUsed ? (
              <span className="shrink-0 rounded-full bg-mint px-1.5 py-0.5 text-[10px] font-semibold text-green">
                Terakhir
              </span>
            ) : null}
          </span>
        ) : (
          <span className="flex items-center gap-2 text-ink-2">
            <WalletIcon className="h-4 w-4" aria-hidden="true" />
            <span className="text-sm">Pilih dompet</span>
          </span>
        )}
        <span aria-hidden="true" className="shrink-0 text-xs font-semibold text-green">
          {wallet ? "Ganti" : "Pilih"}
        </span>
      </button>
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
