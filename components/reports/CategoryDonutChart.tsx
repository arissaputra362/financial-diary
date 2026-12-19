"use client";

import { useState } from "react";
import { formatIDR } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReportBreakdownDTO } from "@/types/api";
import { categoryLabel } from "../transactions/categories";

const SLICE_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
  "var(--color-chart-6)",
] as const;
const RADIUS = 35;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

type Slice = { name: string; amountMinor: number; color: string };

function getSlices(breakdown: ReportBreakdownDTO): Slice[] {
  const slices = breakdown.categories.map((category, index) => ({
    name: categoryLabel(category.name),
    amountMinor: category.amountMinor,
    color: SLICE_COLORS[index % SLICE_COLORS.length] ?? SLICE_COLORS[0],
  }));

  if (breakdown.otherCategoryCount > 0 && breakdown.otherAmountMinor > 0) {
    slices.push({
      name: `Lainnya (${breakdown.otherCategoryCount})`,
      amountMinor: breakdown.otherAmountMinor,
      color: SLICE_COLORS[slices.length % SLICE_COLORS.length] ?? SLICE_COLORS[0],
    });
  }
  if (breakdown.uncategorizedMinor > 0) {
    slices.push({
      name: "Tanpa kategori",
      amountMinor: breakdown.uncategorizedMinor,
      color: SLICE_COLORS[slices.length % SLICE_COLORS.length] ?? SLICE_COLORS[0],
    });
  }
  return slices;
}

function shareLabel(amountMinor: number, categoryTotalMinor: number): string {
  const share = Math.round((amountMinor / categoryTotalMinor) * 100);
  return share === 0 && amountMinor > 0 ? "<1%" : `${share}%`;
}

/* Bar width with a visible minimum sliver, capped at 100%. */
function barWidth(amountMinor: number, categoryTotalMinor: number): number {
  if (categoryTotalMinor <= 0) return 0;
  return Math.max(2, Math.min(100, Math.round((amountMinor / categoryTotalMinor) * 100)));
}

export function CategoryDonutChart({
  title,
  breakdown,
}: {
  title: "Pemasukan" | "Pengeluaran";
  breakdown: ReportBreakdownDTO;
}) {
  const slices = getSlices(breakdown);
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.amountMinor, 0);
  const [pinnedIndex, setPinnedIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  if (breakdown.totalMinor <= 0 || sliceTotal <= 0) return null;

  const { renderedSlices } = slices.reduce(
    (result, slice) => {
      const length = (slice.amountMinor / sliceTotal) * CIRCUMFERENCE;
      return {
        offset: result.offset + length,
        renderedSlices: [
          ...result.renderedSlices,
          { ...slice, length, offset: result.offset },
        ],
      };
    },
    {
      offset: 0,
      renderedSlices: [] as Array<Slice & { length: number; offset: number }>,
    },
  );

  const activeIndex =
    hoverIndex !== null && renderedSlices[hoverIndex]
      ? hoverIndex
      : pinnedIndex !== null && renderedSlices[pinnedIndex]
        ? pinnedIndex
        : null;
  const activeSlice = activeIndex !== null ? renderedSlices[activeIndex] : null;
  const togglePinned = (index: number) => {
    setPinnedIndex((current) => (current === index ? null : index));
  };

  return (
    <figure className="mt-4 grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] items-center gap-3 print:grid-cols-[5rem_minmax(0,1fr)] print:gap-2">
      <div className="relative aspect-square w-28 print:w-20" aria-hidden="true">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--color-bar-track)" strokeWidth="17" />
          {renderedSlices.map((slice, index) => {
            const active = activeIndex === index;
            return (
              <circle
                key={`${slice.name}-${index}`}
                cx="50"
                cy="50"
                r={RADIUS}
                fill="none"
                stroke={slice.color}
                strokeWidth={active ? 20 : 17}
                strokeDasharray={`${slice.length} ${CIRCUMFERENCE - slice.length}`}
                strokeDashoffset={-slice.offset}
                strokeLinecap="butt"
                opacity={activeIndex !== null && !active ? 0.55 : 1}
                onClick={() => togglePinned(index)}
                onMouseEnter={() => setHoverIndex(index)}
                onMouseLeave={() => setHoverIndex(null)}
                className={cn("donut-slice cursor-pointer [paint-order:stroke]")}
              />
            );
          })}
        </svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center text-[10px] font-semibold leading-tight text-ink-2 print:text-[6pt]">
          {activeSlice ? (
            <>
              <span className="text-sm font-bold tabular-nums text-ink print:text-[7pt]">
                {shareLabel(activeSlice.amountMinor, sliceTotal)}
              </span>
              <span className="mt-0.5 line-clamp-2 max-w-full text-[9px] font-medium text-ink-2 print:text-[5pt]">
                {activeSlice.name}
              </span>
            </>
          ) : (
            "Komposisi"
          )}
        </span>
      </div>
      <ul className="min-w-0 space-y-1 print:space-y-0.5" aria-label={`${title} berdasarkan kategori`}>
        {slices.map((slice, index) => {
          const active = activeIndex === index;
          return (
          <li key={`${slice.name}-${index}`} className="space-y-1">
            <button
              type="button"
              onClick={() => togglePinned(index)}
              onMouseEnter={() => setHoverIndex(index)}
              onMouseLeave={() => setHoverIndex(null)}
              onFocus={() => setHoverIndex(index)}
              onBlur={() => setHoverIndex(null)}
              aria-pressed={pinnedIndex === index}
              aria-label={`${slice.name}: ${formatIDR(slice.amountMinor)} (${shareLabel(slice.amountMinor, sliceTotal)}). Tampilkan rincian kategori.`}
              className={cn(
                "flex min-h-11 w-full min-w-0 items-center justify-between gap-2 rounded-xl px-1 text-left transition-colors print:min-h-0",
                active ? "bg-surface-subtle" : "hover:bg-surface-subtle/70",
              )}
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="min-w-0 truncate text-xs font-medium text-ink-2 print:text-[7pt]">
                  {slice.name}
                </span>
                <span className="shrink-0 text-[10px] tabular-nums text-ink-3 print:text-[6pt]">
                  {shareLabel(slice.amountMinor, sliceTotal)}
                </span>
              </span>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-ink print:text-[7pt]">
                {formatIDR(slice.amountMinor)}
              </span>
            </button>
            <div className="h-1.5 overflow-hidden rounded-full bg-bar-track print:h-1" aria-hidden="true">
              <div
                className="h-full rounded-full"
                style={{ width: `${barWidth(slice.amountMinor, sliceTotal)}%`, backgroundColor: slice.color }}
              />
            </div>
          </li>
        );})}
      </ul>
      <figcaption className="sr-only">Komposisi {title.toLowerCase()} berdasarkan kategori pada periode ini.</figcaption>
    </figure>
  );
}

/** Category list without the donut, for the secondary (income) breakdown card. */
export function CategoryBreakdownList({ breakdown }: { breakdown: ReportBreakdownDTO }) {
  const slices = getSlices(breakdown);
  const sliceTotal = slices.reduce((sum, slice) => sum + slice.amountMinor, 0);
  if (breakdown.totalMinor <= 0 || sliceTotal <= 0) return null;

  return (
    <ul className="mt-4 space-y-2 print:space-y-0.5" aria-label="Rincian per kategori">
      {slices.map((slice, index) => (
        <li key={`${slice.name}-${index}`} className="space-y-1">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-white"
                style={{ backgroundColor: slice.color }}
              />
              <span className="min-w-0 truncate text-xs font-medium text-ink-2 print:text-[7pt]">
                {slice.name}
              </span>
              <span className="shrink-0 text-[10px] tabular-nums text-ink-3 print:text-[6pt]">
                {shareLabel(slice.amountMinor, sliceTotal)}
              </span>
            </span>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-ink print:text-[7pt]">
              {formatIDR(slice.amountMinor)}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-bar-track print:h-1" aria-hidden="true">
            <div
              className="h-full rounded-full"
              style={{ width: `${barWidth(slice.amountMinor, sliceTotal)}%`, backgroundColor: slice.color }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
