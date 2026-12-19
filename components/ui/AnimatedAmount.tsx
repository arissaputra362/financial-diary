"use client";

import { useSyncExternalStore } from "react";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, m } from "motion/react";
import { formatIDR, formatSignedIDR } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface AnimatedAmountProps {
  amountMinor: number;
  signed?: boolean;
  visible?: boolean;
  maskedText?: string;
  className?: string;
}

const subscribeNoop = () => () => {};
const getMountedSnapshot = () => true;
const getServerSnapshot = () => false;

function normalizeAmount(amountMinor: number): number {
  const rounded = Math.round((amountMinor + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

/**
 * Rolling financial amount (AC-TACT-3).
 * Renders exact server string on initial paint (never counting up from Rp0),
 * rolls digits smoothly on value changes, and blur-morphs on privacy toggles.
 */
export function AnimatedAmount({
  amountMinor,
  signed = false,
  visible = true,
  maskedText = "••••••",
  className,
}: AnimatedAmountProps) {
  const mounted = useSyncExternalStore(
    subscribeNoop,
    getMountedSnapshot,
    getServerSnapshot,
  );

  const normalized = normalizeAmount(amountMinor);
  const sign = signed
    ? normalized > 0
      ? "+"
      : normalized < 0
        ? "-"
        : ""
    : normalized < 0
      ? "-"
      : "";
  const formatted = signed ? formatSignedIDR(normalized) : formatIDR(normalized);

  if (!mounted) {
    return (
      <span className={cn("inline-block tabular-nums", className)}>
        {visible ? formatted : maskedText}
      </span>
    );
  }

  return (
    <AnimatePresence mode="wait" initial={false}>
      {visible ? (
        <m.span
          key="amount-visible"
          initial={{ opacity: 0, filter: "blur(6px)", scale: 0.98 }}
          animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
          exit={{ opacity: 0, filter: "blur(6px)", scale: 0.98 }}
          transition={{ duration: 0.14, ease: "easeOut" }}
          className={cn("inline-block tabular-nums", className)}
        >
          <NumberFlow
            value={Math.abs(normalized)}
            prefix={`${sign}Rp`}
            locales="id-ID"
            format={{ minimumFractionDigits: 0, maximumFractionDigits: 2 }}
          />
        </m.span>
      ) : (
        <m.span
          key="amount-masked"
          initial={{ opacity: 0, filter: "blur(6px)", scale: 0.98 }}
          animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
          exit={{ opacity: 0, filter: "blur(6px)", scale: 0.98 }}
          transition={{ duration: 0.14, ease: "easeOut" }}
          className={cn("inline-block tabular-nums", className)}
        >
          {maskedText}
        </m.span>
      )}
    </AnimatePresence>
  );
}
