import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

type ProfileSectionProps = {
  title: string;
  icon: LucideIcon;
  children: ReactNode;
  className?: string;
};

/** Card that groups settings rows under one consistent section heading. */
export function ProfileSection({
  title,
  icon: Icon,
  children,
  className,
}: ProfileSectionProps) {
  return (
    <Card className={cn("overflow-hidden p-0 sm:p-0", className)}>
      <div className="flex items-center gap-2 px-5 pb-3 pt-5">
        <Icon className="h-4 w-4 shrink-0 text-green" aria-hidden="true" />
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      </div>
      <div className="divide-y divide-row-divider border-t border-row-divider">
        {children}
      </div>
    </Card>
  );
}

type SettingsRowProps = {
  label: string;
  value?: ReactNode;
  /** Right-aligned read-only note, for example "Tidak dapat diubah". */
  hint?: string;
  action?: ReactNode;
  /** Trailing text shown before the chevron when the row is a link. */
  actionLabel?: string;
  icon?: LucideIcon;
  tone?: "default" | "danger";
  href?: string;
  onClick?: () => void;
  ariaLabel?: string;
};

const rowClasses =
  "flex min-h-14 w-full items-center justify-between gap-3 px-5 py-3 text-left";

/**
 * One settings line. A link or button row uses the whole surface as the tap
 * target; a read-only row (Email) stays non-focusable and shows its note on the
 * right without any fake control.
 */
export function SettingsRow({
  label,
  value,
  hint,
  action,
  actionLabel,
  icon: Icon,
  tone = "default",
  href,
  onClick,
  ariaLabel,
}: SettingsRowProps) {
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-3">
        {Icon ? (
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              tone === "danger" ? "text-danger" : "text-blue",
            )}
            aria-hidden="true"
          />
        ) : null}
        <span className="min-w-0">
          <span
            className={cn(
              "block text-sm font-medium",
              tone === "danger" ? "text-danger" : "text-ink",
            )}
          >
            {label}
          </span>
          {value ? (
            <span className="mt-0.5 block break-words text-sm text-ink-2">
              {value}
            </span>
          ) : null}
        </span>
      </span>
      {hint ? (
        <span className="shrink-0 text-sm text-ink-3">{hint}</span>
      ) : null}
      {action ? <span className="shrink-0">{action}</span> : null}
    </>
  );

  if (href) {
    return (
      <Link
        href={href}
        className={cn(
          rowClasses,
          "hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
        )}
      >
        {content}
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold text-ink">
          {actionLabel}
          <ChevronRight className="h-4 w-4 text-ink-3" aria-hidden="true" />
        </span>
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn(
          rowClasses,
          "hover:bg-surface-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus-ring",
        )}
      >
        {content}
        <ChevronRight
          className={cn(
            "h-4 w-4 shrink-0",
            tone === "danger" ? "text-danger" : "text-ink-3",
          )}
          aria-hidden="true"
        />
      </button>
    );
  }

  return <div className={rowClasses}>{content}</div>;
}
