"use client";

import { useSyncExternalStore } from "react";

import { SegmentedControl } from "@/components/ui/fields";
import {
  getThemePreference,
  setThemePreference,
  subscribeToTheme,
  type ThemePreference,
} from "@/lib/ui/theme";

const options = [
  { value: "system", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

export function ThemePicker() {
  const theme = useSyncExternalStore<ThemePreference>(
    subscribeToTheme,
    getThemePreference,
    () => "system",
  );
  return (
    <SegmentedControl
      label="Appearance"
      onChange={setThemePreference}
      options={options}
      value={theme}
    />
  );
}
