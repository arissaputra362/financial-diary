/**
 * Optional light tactile vibration for Android Chrome / PWA / TWA.
 * Fails silently on iOS Safari, desktop browsers, or when reduced motion is enabled.
 */
export function triggerHaptic(durationMs = 8): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (typeof navigator.vibrate !== "function") return;

  try {
    if (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    navigator.vibrate(durationMs);
  } catch {
    // Ignore permission or browser-restriction errors on non-gesture calls.
  }
}
