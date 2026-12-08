import type { TransactionType } from "@/types/api";

export interface FocusSelectorOptions {
  type: TransactionType;
  dateChoice: "today" | "yesterday" | "custom";
}

export function resolveFirstErrorFocusSelector(
  fieldErrors: Record<string, string[] | undefined>,
  options: FocusSelectorOptions,
): string | null {
  const walletFields: Array<[string, string]> =
    options.type === "TRANSFER"
      ? [
          ["fromWalletId", "#from-wallet-picker"],
          ["toWalletId", "#to-wallet-picker"],
        ]
      : [
          ["walletId", "#wallet-picker"],
          ["category", '[data-field="category"] button'],
        ];

  const order: Array<[string, string]> = [
    ["amountMinor", "#amount"],
    ...walletFields,
    [
      "occurredAt",
      options.dateChoice === "custom"
        ? "#occurred-at-date"
        : '[data-field="occurredAt"] button[aria-pressed="true"]',
    ],
    ["merchant", "#merchant"],
    ["note", "#note"],
  ];

  for (const [field, selector] of order) {
    if (fieldErrors[field]?.length) return selector;
  }

  return null;
}
