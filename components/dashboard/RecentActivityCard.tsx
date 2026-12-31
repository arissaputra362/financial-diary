import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { FinnyMascot } from "@/components/brand/FinnyMascot";
import { formatDateLabel } from "@/lib/dates";
import type { TransactionDTO } from "@/types/api";
import { categoryLabel, isTransferLeg } from "@/components/transactions/categories";
import { truncateActivityText } from "@/components/transactions/activityDisplay";
import { TransactionRow } from "@/components/transactions/TransactionRow";

export interface RecentActivityCardProps {
  initialRows: TransactionDTO[];
}

/** Five-row preview used by Beranda and Wallet. Full filtering lives on Activity. */
export function RecentActivityCard({ initialRows }: RecentActivityCardProps) {
  const visibleRows = initialRows.slice(0, 5);

  return (
    <section
      aria-labelledby="activity-title"
      className="flex h-full flex-col rounded-feature border border-card-border bg-card p-4 shadow-bento sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="activity-title" className="text-base font-semibold text-ink">
          Terakhir transaksi
        </h2>
        <Link
          href="/transactions"
          className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-xl px-1 text-xs font-semibold text-green hover:text-green-hover"
        >
          Lihat semua
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <div className="mt-4">
        {visibleRows.length === 0 ? (
          <div className="flex flex-col items-center rounded-2xl bg-surface-subtle p-6 text-center">
            <FinnyMascot
              angle="peeking"
              mood="cheerful"
              interactive
              label="Sapa Finny"
              className="mb-1 h-14 w-16"
            />
            <p className="text-[15px] font-semibold text-ink">Belum ada aktivitas</p>
            <p className="mt-1 text-sm text-ink-2">
              Transaksi yang kamu catat akan muncul di sini.
            </p>
            <Link
              href="/transactions?add=1"
              className="mt-3 inline-flex min-h-11 items-center rounded-full bg-brand-green px-4 text-sm font-semibold text-white hover:bg-brand-green-hover"
            >
              Tambah transaksi
            </Link>
          </div>
        ) : (
          <ul className="divide-y divide-row-divider">
            {visibleRows.map((row) => (
              <TransactionRow
                key={row.id}
                row={row}
                title={rowTitle(row)}
                subtitle={rowSubtitle(row)}
                note={rowNote(row)}
                transferAmount="raw"
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function rowTitle(row: TransactionDTO): string {
  if (isTransferLeg(row)) return "Transfer antar dompet";
  if (row.source === "ADJUSTMENT") {
    return row.wallet ? `Penyesuaian · ${row.wallet.name}` : "Penyesuaian saldo";
  }
  return row.merchant ?? (row.note ? truncateActivityText(row.note) : categoryLabel(row.category));
}

function rowSubtitle(row: TransactionDTO): string {
  const date = formatDateLabel(row.occurredAt);
  if (row.source === "ADJUSTMENT") return row.wallet ? date : `Penyesuaian · ${date}`;
  const sourceLabel =
    row.source === "OCR"
      ? "Hasil scan"
      : row.source === "IMPORT"
        ? "Impor mutasi"
        : row.source === "GMAIL"
          ? "Dari Gmail"
          : "Manual";
  return `${sourceLabel} · ${date}`;
}

function rowNote(row: TransactionDTO): string | null {
  const trimmed = row.note?.trim();
  if (!trimmed) return null;
  if (row.source === "ADJUSTMENT") {
    return trimmed === "Penyesuaian saldo" ? null : truncateActivityText(trimmed);
  }
  return row.merchant ? truncateActivityText(trimmed) : null;
}
