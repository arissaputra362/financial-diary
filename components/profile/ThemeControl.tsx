"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/SegmentedControl";
import {
  getServerThemePreference,
  readThemePreference,
  setThemePreference,
  subscribeThemePreference,
  type ThemePreference,
} from "@/lib/theme";

export const THEME_LABELS: Record<ThemePreference, string> = {
  system: "Sistem",
  light: "Terang",
  dark: "Gelap",
};

const options: ReadonlyArray<SegmentedOption<ThemePreference>> = [
  { value: "system", label: THEME_LABELS.system, icon: Monitor },
  { value: "light", label: THEME_LABELS.light, icon: Sun },
  { value: "dark", label: THEME_LABELS.dark, icon: Moon },
];

/** Current saved/preferred theme, shared by the settings row and its sheet. */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    subscribeThemePreference,
    readThemePreference,
    getServerThemePreference,
  );
}

/**
 * Theme sheet body. Selection saves immediately; there is no Save button.
 * Uses the shared SegmentedControl so keyboard behavior matches other pages.
 */
export function ThemeControl() {
  const preference = useThemePreference();

  return (
    <div className="space-y-3">
      <SegmentedControl
        label="Pilihan tema"
        value={preference}
        options={options}
        onChange={setThemePreference}
      />
      <p className="text-sm text-ink-2">
        Sistem mengikuti pengaturan perangkatmu. Pilihan lain hanya mengubah
        aplikasi ini.
      </p>
    </div>
  );
}
