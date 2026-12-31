"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { apiRequest, idempotencyHeaders } from "@/lib/api-client";
import { formatDateLabel } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { UpcomingBillDTO, WalletScope } from "@/types/api";

function dueLabel(bill: UpcomingBillDTO): string {
  if (bill.daysUntilDue === null || !bill.dueDate) return `Tanggal ${bill.dueDay}`;
  if (bill.daysUntilDue < 0) return `Terlambat ${Math.abs(bill.daysUntilDue)} hari`;
  if (bill.daysUntilDue === 0) return "Jatuh tempo hari ini";
  if (bill.daysUntilDue === 1) return "Jatuh tempo besok";
  return `Jatuh tempo ${formatDateLabel(bill.dueDate)}`;
}

function scopeLabel(scope: WalletScope): string {
  return scope === "SHARING" ? "Bersama" : "Pribadi";
}

export function UpcomingBillsCard({
  bills,
  onPaid,
  onChanged,
}: {
  bills: UpcomingBillDTO[];
  /** Called right after a successful pay so the parent can own the undo toast. */
  onPaid: (bill: UpcomingBillDTO) => void;
  onChanged?: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (bills.length === 0) return null;

  const pay = async (bill: UpcomingBillDTO) => {
    setBusyId(bill.id);
    setError(null);
    try {
      const response = await apiRequest<{ bill: unknown }>(`/api/bills/${bill.id}/pay`, {
        method: "POST",
        headers: idempotencyHeaders(),
      });
      if (!response.ok) {
        setError(response.data?.error?.message ?? "Tagihan belum bisa ditandai lunas.");
        return;
      }
      onPaid(bill);
      onChanged?.();
    } catch {
      setError("Tagihan belum bisa ditandai lunas. Periksa koneksimu.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section
      aria-labelledby="upcoming-bills-title"
      className="rounded-feature border border-card-border bg-card p-4 shadow-bento sm:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="upcoming-bills-title" className="flex items-center gap-2 text-[13px] font-bold text-ink sm:text-sm">
          <CalendarClock className="h-4 w-4 text-green" aria-hidden="true" />
          Tagihan jatuh tempo dekat
        </h2>
        <Link href="/budget" className="inline-flex min-h-11 items-center rounded-xl px-2 text-xs font-semibold text-green hover:text-green-hover">
          Semua
        </Link>
      </div>
      <p className="mt-0.5 text-[11.5px] text-ink-3">Tandai lunas sekali klik, otomatis disisihkan dari batas harian.</p>
      {error ? (
        <p role="alert" className="mt-2 rounded-xl bg-danger-bg px-3 py-2 text-xs text-danger">{error}</p>
      ) : null}
      <ul className="mt-1">
        {bills.map((bill) => (
          <li key={bill.id} className="flex flex-wrap items-center justify-between gap-2.5 border-b border-row-divider py-2.5 last:border-b-0 last:pb-0">
            <div className="flex min-w-0 flex-1 basis-40 items-center gap-2.5">
              <span
                aria-hidden="true"
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
                  bill.scope === "SHARING" ? "bg-mint text-green" : "bg-surface-subtle text-ink-2",
                )}
              >
                <CalendarClock className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[13.5px] font-bold text-ink">{bill.name}</p>
                <p className="truncate text-xs text-ink-3">
                  {dueLabel(bill)} · {formatIDR(bill.amountMinor)}
                  {bill.wallet ? ` · ${bill.wallet.name}` : ""} · {scopeLabel(bill.scope)}
                </p>
              </div>
            </div>
            <Button
              size="sm"
              isLoading={busyId === bill.id}
              loadingLabel="Menyimpan"
              onClick={() => void pay(bill)}
              className="shrink-0"
            >
              Sudah bayar
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
