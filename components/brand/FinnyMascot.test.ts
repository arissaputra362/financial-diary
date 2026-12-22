import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FinnyMascot, type FinnyAngle, type FinnyMood } from "./FinnyMascot";

const ANGLES: FinnyAngle[] = [
  "front",
  "threeQuarterLeft",
  "threeQuarterRight",
  "side",
  "peeking",
  "back",
];

const MOODS: FinnyMood[] = ["cheerful", "mindful", "celebrate", "scanning", "secret"];

describe("FinnyMascot", () => {
  it("renders all 6 angles cleanly as inline SVG", () => {
    for (const angle of ANGLES) {
      const html = renderToStaticMarkup(createElement(FinnyMascot, { angle }));
      expect(html).toContain("<svg");
      expect(html).toContain('aria-hidden="true"');
    }
  });

  it("renders accessible role and label when label is provided", () => {
    const html = renderToStaticMarkup(
      createElement(FinnyMascot, {
        angle: "threeQuarterLeft",
        mood: "mindful",
        label: "Maskot Finny",
      }),
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Maskot Finny"');
  });

  it("wraps in a button when interactive=true", () => {
    for (const mood of MOODS) {
      const html = renderToStaticMarkup(
        createElement(FinnyMascot, {
          angle: "front",
          mood,
          interactive: true,
          label: "Sapa Finny",
        }),
      );
      expect(html.startsWith("<button")).toBe(true);
      expect(html).toContain('aria-label="Sapa Finny"');
    }
  });

  it("assigns unique gradient IDs across multiple instances", () => {
    const html = renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement(FinnyMascot, { angle: "front" }),
        createElement(FinnyMascot, { angle: "side" }),
      ),
    );
    const matches = html.match(/id="finny-[^"]+-hood"/g) ?? [];
    expect(matches.length).toBe(2);
    expect(matches[0]).not.toBe(matches[1]);
  });

  it("applies pupil lookOffset on visible eyes", () => {
    const html = renderToStaticMarkup(
      createElement(FinnyMascot, {
        angle: "threeQuarterLeft",
        mood: "cheerful",
        lookOffset: { x: 1.5, y: 1.2 },
      }),
    );
    expect(html).toContain("translate(1.5px, 1.2px)");
  });
});
