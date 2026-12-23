"use client";

import { Dropdown } from "@/components/ui/dropdown";

import { ThemePicker } from "./theme-picker";

export function ThemeMenu() {
  return (
    <Dropdown
      className="right-0 w-max"
      icon="sun"
      label="Appearance"
      tone="panel"
      triggerClassName="size-13"
    >
      {() => (
        <div className="p-2">
          <ThemePicker />
        </div>
      )}
    </Dropdown>
  );
}
