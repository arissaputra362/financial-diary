import { afterEach, describe, expect, it, vi } from "vitest";
import { triggerHaptic } from "./haptics";

describe("triggerHaptic", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a safe no-op when navigator or window is unavailable", () => {
    expect(() => triggerHaptic(8)).not.toThrow();
  });

  it("skips vibration when prefers-reduced-motion is reduce", () => {
    const vibrate = vi.fn();
    vi.stubGlobal("window", {
      matchMedia: vi.fn().mockReturnValue({ matches: true }),
    });
    vi.stubGlobal("navigator", { vibrate });

    triggerHaptic(8);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("calls navigator.vibrate when supported and reduced motion is off", () => {
    const vibrate = vi.fn();
    vi.stubGlobal("window", {
      matchMedia: vi.fn().mockReturnValue({ matches: false }),
    });
    vi.stubGlobal("navigator", { vibrate });

    triggerHaptic(10);
    expect(vibrate).toHaveBeenCalledWith(10);
  });
});
