import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MotionProvider } from "@/components/providers/MotionProvider";
import { SegmentedControl } from "./SegmentedControl";

describe("SegmentedControl", () => {
  it("renders tablist semantics, active pill, and disabled attributes", () => {
    const html = renderToStaticMarkup(
      createElement(
        MotionProvider,
        null,
        createElement(SegmentedControl<"all" | "shared" | "personal">, {
          label: "Cakupan",
          value: "shared",
          onChange: vi.fn(),
          options: [
            { value: "all", label: "Semua" },
            { value: "shared", label: "Bersama" },
            { value: "personal", label: "Pribadi", disabled: true },
          ],
        }),
      ),
    );

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Cakupan"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain("Bersama");
  });

  it("renders radiogroup semantics for standalone choices without a tabpanel", () => {
    const html = renderToStaticMarkup(
      createElement(
        MotionProvider,
        null,
        createElement(SegmentedControl<"login" | "signup">, {
          label: "Pilih mode akun",
          value: "login",
          onChange: vi.fn(),
          semantics: "radiogroup",
          options: [
            { value: "login", label: "Masuk" },
            { value: "signup", label: "Buat akun" },
          ],
        }),
      ),
    );

    expect(html).toContain('role="radiogroup"');
    expect(html).toContain('role="radio"');
    expect(html).toContain('aria-checked="true"');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('aria-selected="true"');
  });
});
