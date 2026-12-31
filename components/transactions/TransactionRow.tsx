"use client";

import type { ReactNode } from "react";
import { m } from "motion/react";
import { formatIDR, formatSignedIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TransactionDTO } from "@/types/api";
import { CategoryIcon, isTransferLeg } from "./categories";

export interface TransactionRowProps {
  row: TransactionDTO;
  title: string;
  subtitle: string;
  note?: string | null;
  action?: ReactNode;
  onOpen?: () => void;
  openLabel?: string;
  busy?: boolean;
  className?: string;
  highlighted?: boolean;
  transferAmount?: "signed" | "raw";
  /** Subtle mount/exit animation for rows changed in a list (never `layout`). */
  animated?: boolean;
}

export function TransactionRow({
  row,
  title,
  subtitle,
  note = null,
  action,
  onOpen,
  openLabel,
  busy = false,
  className,
  highlighted = false,
  transferAmount = "signed",
  animated = false,
}: TransactionRowProps) {
  const transfer = isTransferLeg(row);
  const isIncome = row.type === "MONEY_IN";
  const signedAmount = formatSignedIDR(isIncome ? row.amountMinor : -row.amountMinor);
  const amount = transfer && transferAmount === "raw" ? formatIDR(row.amountMinor) : signedAmount;
  const compactAmount = amount.length > 13;
  const veryLongAmount = amount.length > 18;
  const amountColor = transfer ? "text-ink" : isIncome ? "text-green" : "text-ink";
  const content = (
    <>
      <CategoryIcon category={row.category} transfer={transfer} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline justify-between gap-2">
          <span className="min-w-0 truncate text-[15px] font-medium text-ink">{title}</span>
          <span
            className={cn(
              "shrink-0 whitespace-nowrap font-bold tabular-nums",
              veryLongAmount
                ? "hidden text-sm sm:block"
                : compactAmount
                  ? "text-[13px] sm:text-[15px]"
                  : "text-[15px]",
              amountColor,
            )}
          >
            {amount}
          </span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-3">
          <span className="min-w-0 truncate">{subtitle}</span>
          {row.source === "GMAIL" ? (
            <span className="shrink-0 rounded-full bg-mint px-1.5 py-0.5 text-[10px] font-semibold leading-none text-green">
              Gmail
            </span>
          ) : null}
          {row.source === "ADJUSTMENT" ? (
            <span className="shrink-0 rounded-full bg-surface-subtle px-1.5 py-0.5 text-[10px] font-semibold leading-none text-ink-2">
              {row.excludeFromBudget ? "Di luar budget" : "Masuk budget"}
            </span>
          ) : null}
        </span>
        {note ? (
          <span className="mt-0.5 block truncate text-[11px] leading-4 text-ink-3">{note}</span>
        ) : null}
        {veryLongAmount ? (
          <span className={cn("mt-1 block text-sm font-bold tabular-nums sm:hidden", amountColor)}>
            {amount}
          </span>
        ) : null}
      </span>
    </>
  );

  const liClassName = cn(
    className,
    highlighted && "-mx-2 rounded-2xl bg-mint/60 px-2 ring-1 ring-success-border",
  );

  const inner = (
    <div className="flex items-center gap-2 py-2">
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          disabled={busy}
          aria-label={openLabel}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 text-left hover:bg-mint"
        >
          {content}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">{content}</div>
      )}
      {action}
    </div>
  );

  if (animated) {
    return (
      <m.li
        data-transaction-id={row.id}
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.985 }}
        transition={{ duration: 0.16, ease: "easeOut" }}
        className={liClassName}
      >
        {inner}
      </m.li>
    );
  }

  return (
    <li data-transaction-id={row.id} className={liClassName}>
      {inner}
    </li>
  );
}
