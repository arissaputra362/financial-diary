import { describe, expect, it } from "vitest";
import { resolveFirstErrorFocusSelector } from "./manual-entry-focus";

describe("resolveFirstErrorFocusSelector", () => {
  it("returns null when there are no field errors", () => {
    expect(resolveFirstErrorFocusSelector({}, { type: "MONEY_OUT", dateChoice: "today" })).toBeNull();
    expect(
      resolveFirstErrorFocusSelector({ amountMinor: [], unknownField: ["err"] }, { type: "MONEY_OUT", dateChoice: "today" }),
    ).toBeNull();
  });

  it("prioritizes amountMinor over all other fields", () => {
    expect(
      resolveFirstErrorFocusSelector(
        {
          note: ["err"],
          merchant: ["err"],
          occurredAt: ["err"],
          category: ["err"],
          walletId: ["err"],
          amountMinor: ["err"],
        },
        { type: "MONEY_OUT", dateChoice: "today" },
      ),
    ).toBe("#amount");
  });

  it("follows top-to-bottom priority for non-transfer types", () => {
    expect(
      resolveFirstErrorFocusSelector(
        { category: ["err"], walletId: ["err"], fromWalletId: ["err"] },
        { type: "MONEY_IN", dateChoice: "today" },
      ),
    ).toBe("#wallet-picker");

    expect(
      resolveFirstErrorFocusSelector(
        { occurredAt: ["err"], category: ["err"] },
        { type: "MONEY_OUT", dateChoice: "today" },
      ),
    ).toBe('[data-field="category"] button');
  });

  it("follows top-to-bottom priority for transfer type", () => {
    expect(
      resolveFirstErrorFocusSelector(
        { walletId: ["err"], category: ["err"], toWalletId: ["err"], fromWalletId: ["err"] },
        { type: "TRANSFER", dateChoice: "today" },
      ),
    ).toBe("#from-wallet-picker");

    expect(
      resolveFirstErrorFocusSelector(
        { occurredAt: ["err"], toWalletId: ["err"] },
        { type: "TRANSFER", dateChoice: "today" },
      ),
    ).toBe("#to-wallet-picker");

    expect(
      resolveFirstErrorFocusSelector(
        { category: ["err"], occurredAt: ["err"] },
        { type: "TRANSFER", dateChoice: "yesterday" },
      ),
    ).toBe('[data-field="occurredAt"] button[aria-pressed="true"]');
  });

  it("targets custom date input vs pressed preset button for occurredAt", () => {
    expect(
      resolveFirstErrorFocusSelector({ occurredAt: ["err"] }, { type: "MONEY_OUT", dateChoice: "custom" }),
    ).toBe("#occurred-at-date");

    expect(
      resolveFirstErrorFocusSelector({ occurredAt: ["err"] }, { type: "MONEY_OUT", dateChoice: "yesterday" }),
    ).toBe('[data-field="occurredAt"] button[aria-pressed="true"]');
  });

  it("targets merchant before note", () => {
    expect(
      resolveFirstErrorFocusSelector({ note: ["err"], merchant: ["err"] }, { type: "MONEY_OUT", dateChoice: "today" }),
    ).toBe("#merchant");

    expect(
      resolveFirstErrorFocusSelector({ note: ["err"] }, { type: "MONEY_OUT", dateChoice: "today" }),
    ).toBe("#note");
  });
});
