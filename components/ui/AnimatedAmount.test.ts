import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AnimatedAmount } from "./AnimatedAmount";

describe("AnimatedAmount", () => {
  it("renders exact Indonesian Rupiah format on initial server render", () => {
    const html = renderToStaticMarkup(
      createElement(AnimatedAmount, { amountMinor: 1250000.12 }),
    );
    expect(html).toContain("Rp1.250.000,12");
    expect(html).toContain("tabular-nums");
  });

  it("renders explicit sign when signed=true", () => {
    const positive = renderToStaticMarkup(
      createElement(AnimatedAmount, { amountMinor: 50000, signed: true }),
    );
    const negative = renderToStaticMarkup(
      createElement(AnimatedAmount, { amountMinor: -50000, signed: true }),
    );
    expect(positive).toContain("+Rp50.000");
    expect(negative).toContain("-Rp50.000");
  });

  it("renders masked text when visible=false", () => {
    const html = renderToStaticMarkup(
      createElement(AnimatedAmount, {
        amountMinor: 250000,
        visible: false,
        maskedText: "••••••",
      }),
    );
    expect(html).toContain("••••••");
    expect(html).not.toContain("250.000");
  });
});
