"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type FeedbackMessage = {
  tone: "success" | "error" | "warning";
  message: string;
};

export function FeedbackBox({ feedback }: { feedback: FeedbackMessage }) {
  const Icon = feedback.tone === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <div
      role={feedback.tone === "error" ? "alert" : "status"}
      className={cn(
        "flex items-start gap-2 rounded-2xl px-3.5 py-3 text-sm",
        feedback.tone === "success"
          ? "border border-success-border bg-success-bg text-green"
          : feedback.tone === "warning"
            ? "border border-warning-border bg-warning-bg text-warning"
            : "border border-danger-border bg-danger-bg text-danger",
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{feedback.message}</span>
    </div>
  );
}
