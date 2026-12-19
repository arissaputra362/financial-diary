import { Inbox } from "lucide-react";
import { FinnyMascot } from "@/components/brand/FinnyMascot";
import { Card } from "./Card";

export interface EmptyStateProps {
  title: string;
  description: string;
  /** Optional action, for example a button that starts the first entry. */
  action?: React.ReactNode;
  /** Use `finny` for primary empty states; keep `icon` for quiet or error-adjacent views. */
  illustration?: "icon" | "finny";
}

/**
 * Shown when a data view has nothing to display yet.
 * The copy invites the next step instead of just reporting emptiness.
 */
export function EmptyState({
  title,
  description,
  action,
  illustration = "icon",
}: EmptyStateProps) {
  return (
    <Card className="flex flex-col items-center gap-3 py-10 text-center">
      {illustration === "finny" ? (
        <div className="-mb-2 flex h-16 w-20 items-end justify-center text-green">
          <FinnyMascot
            angle="peeking"
            mood="cheerful"
            interactive
            label="Sapa Finny"
            className="h-16 w-20"
          />
        </div>
      ) : (
        <span
          aria-hidden="true"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-tint text-blue"
        >
          <Inbox className="h-5 w-5" />
        </span>
      )}
      <h2 className="text-lg font-semibold text-ink">{title}</h2>
      <p className="max-w-sm text-[15px] leading-relaxed text-ink-2">
        {description}
      </p>
      {action ? <div className="mt-1">{action}</div> : null}
    </Card>
  );
}
