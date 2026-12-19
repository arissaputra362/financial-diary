"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { m } from "motion/react";
import { triggerHaptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Optional leading icon; text remains the accessible label. */
  icon?: LucideIcon;
  /** Disabled options stay readable but cannot be selected (AC-F7-7). */
  disabled?: boolean;
  /** Plain-language reason; the caller renders the visible explanation. */
  disabledReason?: string;
  id?: string;
  ariaControls?: string;
}

export interface SegmentedControlProps<T extends string> {
  /** Accessible name for the group, for example "Mode budget". */
  label: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  className?: string;
  variant?: "default" | "navy";
  size?: "sm" | "md";
  fullWidth?: boolean;
  /**
   * ARIA semantics for the control. Use "radiogroup" for standalone mutually
   * exclusive choices without an associated tabpanel, such as login/signup mode.
   */
  semantics?: "tabs" | "radiogroup";
  /** Allow multi-word option labels to wrap onto two lines instead of truncating on narrow screens. */
  wrapLabels?: boolean;
}

const PILL_SPRING = {
  type: "spring" as const,
  stiffness: 460,
  damping: 44,
  mass: 0.85,
};

/**
 * Liquid Pill segmented control (DESIGN_SYSTEM.md §9.2, AC-TACT-1).
 * Supports tap, keyboard roving focus (Left/Right/Home/End), press swell,
 * and horizontal finger scrub across non-disabled options.
 */
export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  className,
  variant = "default",
  size = "md",
  fullWidth = false,
  semantics = "tabs",
  wrapLabels = false,
}: SegmentedControlProps<T>) {
  const pillId = useId();
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const pointerActiveRef = useRef(false);
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const latestValueRef = useRef(value);

  useEffect(() => {
    latestValueRef.current = value;
  }, [value]);

  useEffect(() => {
    const resetPointer = () => {
      if (!pointerActiveRef.current) return;
      pointerActiveRef.current = false;
      draggingRef.current = false;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
    window.addEventListener("pointerup", resetPointer);
    window.addEventListener("pointercancel", resetPointer);
    return () => {
      window.removeEventListener("pointerup", resetPointer);
      window.removeEventListener("pointercancel", resetPointer);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const enabled = (index: number): boolean => !options[index]?.disabled;

  const nextEnabled = (from: number, step: 1 | -1): number | null => {
    for (let offset = 1; offset <= options.length; offset += 1) {
      const index = (from + step * offset + options.length) % options.length;
      if (enabled(index)) return index;
    }
    return null;
  };

  const edgeEnabled = (fromStart: boolean): number | null => {
    const indexes = options.map((_, index) => index);
    if (!fromStart) indexes.reverse();
    return indexes.find((index) => enabled(index)) ?? null;
  };

  const selectAt = (index: number, focus = true) => {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== latestValueRef.current) {
      triggerHaptic(6);
      onChange(option.value);
    }
    if (focus) optionRefs.current[index]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || (semantics === "radiogroup" && event.key === "ArrowDown")) {
      nextIndex = nextEnabled(index, 1);
    } else if (
      event.key === "ArrowLeft" ||
      (semantics === "radiogroup" && event.key === "ArrowUp")
    ) {
      nextIndex = nextEnabled(index, -1);
    } else if (event.key === "Home") {
      nextIndex = edgeEnabled(true);
    } else if (event.key === "End") {
      nextIndex = edgeEnabled(false);
    }
    if (nextIndex === null) return;
    event.preventDefault();
    selectAt(nextIndex);
  };

  const scrubToClientX = (clientX: number) => {
    for (let index = 0; index < options.length; index += 1) {
      const node = optionRefs.current[index];
      if (!node || options[index]?.disabled) continue;
      const rect = node.getBoundingClientRect();
      if (clientX >= rect.left && clientX <= rect.right) {
        if (options[index]?.value !== latestValueRef.current) {
          selectAt(index, false);
        }
        break;
      }
    }
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return;
    pointerActiveRef.current = true;
    draggingRef.current = false;
    startXRef.current = event.clientX;
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointerActiveRef.current) return;
    const x = event.clientX;
    if (!draggingRef.current && Math.abs(x - startXRef.current) < 6) {
      return;
    }
    draggingRef.current = true;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      scrubToClientX(x);
    });
  };

  return (
    <div
      role={semantics === "radiogroup" ? "radiogroup" : "tablist"}
      aria-label={label}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      style={{ touchAction: "pan-y" }}
      className={cn(
        "relative inline-flex w-full max-w-full select-none overflow-hidden rounded-full p-1",
        !fullWidth && "sm:w-auto",
        variant === "navy"
          ? "bg-white/10"
          : "border border-card-border bg-surface-subtle",
        className,
      )}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            id={option.id}
            ref={(node) => {
              optionRefs.current[index] = node;
            }}
            type="button"
            role={semantics === "radiogroup" ? "radio" : "tab"}
            aria-selected={semantics === "radiogroup" ? undefined : selected}
            aria-checked={semantics === "radiogroup" ? selected : undefined}
            aria-controls={semantics === "radiogroup" ? undefined : option.ariaControls}
            aria-disabled={option.disabled || undefined}
            disabled={option.disabled}
            title={option.disabled ? option.disabledReason : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => selectAt(index)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              "relative z-10 inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2",
              !fullWidth && "sm:flex-none",
              size === "sm"
                ? "min-h-11 px-2.5 py-1.5 text-xs sm:px-3 sm:text-sm"
                : "min-h-11 px-3 py-1.5 text-sm sm:px-4",
              variant === "navy"
                ? "focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
                : "focus-visible:ring-blue focus-visible:ring-offset-2 focus-visible:ring-offset-blue-wash",
              selected
                ? variant === "navy"
                  ? "font-semibold text-navy"
                  : "font-semibold text-white"
                : variant === "navy"
                  ? "font-medium text-white/80 hover:text-white"
                  : "font-medium text-ink-2 hover:text-ink",
              option.disabled &&
                (variant === "navy"
                  ? "cursor-not-allowed text-white/60 hover:text-white/60"
                  : "cursor-not-allowed text-ink-3 hover:text-ink-3"),
            )}
          >
            {selected ? (
              <m.span
                layoutId={`segmented-pill-${pillId}`}
                aria-hidden="true"
                transition={PILL_SPRING}
                className={cn(
                  "pointer-events-none absolute inset-0 -z-10 rounded-full will-change-transform",
                  variant === "navy"
                    ? "bg-white shadow-sm"
                    : "bg-brand-green shadow-pill",
                )}
              />
            ) : null}
            {option.icon ? (
              <option.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : null}
            <span className={wrapLabels ? "text-center leading-tight" : "truncate"}>
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
