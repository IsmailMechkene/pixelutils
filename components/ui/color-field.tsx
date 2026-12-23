"use client";

import { useRef, useState } from "react";

import {
  hexToHsl,
  hslToHex,
  normalizeHexColorInput,
  type HslColor,
} from "@/lib/ui/color-input";

import { Button } from "./button";
import { Slider } from "./fields";
import { Popup } from "./popup";

interface ColorFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}

// Colours the user can pick. They are content, not part of the design system.
const colorPresets = [
  "#111111",
  "#FFFFFF",
  "#EF4444",
  "#F97316",
  "#EAB308",
  "#22C55E",
  "#06B6D4",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#EC4899",
  "#64748B",
] as const;

const hueTrack =
  "linear-gradient(90deg, hsl(0 85% 60%), hsl(60 85% 50%), hsl(120 70% 45%), hsl(180 85% 42%), hsl(240 85% 62%), hsl(300 75% 58%), hsl(359 85% 60%))";

export function ColorField({
  id,
  label,
  value,
  onChange,
  disabled = false,
  className = "",
}: ColorFieldProps) {
  const [draft, setDraft] = useState<string>();
  const [invalid, setInvalid] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const labelId = `${id}-label`;
  const errorId = `${id}-error`;
  const popoverId = `${id}-popover`;
  const displayedValue = draft ?? value.toUpperCase();
  const hsl = hexToHsl(value);

  function pick(color: string) {
    onChange(color);
    setDraft(undefined);
    setInvalid(false);
  }

  function commit(input: string) {
    const normalized = normalizeHexColorInput(input);
    if (!normalized) return false;
    onChange(normalized);
    setInvalid(false);
    return true;
  }

  const setChannel = (channel: keyof HslColor) => (next: number) =>
    pick(hslToHex({ ...hsl, [channel]: next }));

  return (
    <div
      aria-labelledby={labelId}
      className={`relative min-w-0 ${className}`}
      role="group"
    >
      <span className="field-label" id={labelId}>
        {label}
      </span>
      <div
        className="field mt-2 flex items-center gap-2 px-1"
        data-disabled={disabled || undefined}
        data-invalid={invalid || undefined}
      >
        <button
          aria-controls={isOpen ? popoverId : undefined}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          aria-label={`Choose color: ${label}`}
          className="pressable grid size-11 shrink-0 place-items-center rounded-full hover:bg-panel-muted"
          disabled={disabled}
          onClick={() => setIsOpen((open) => !open)}
          ref={triggerRef}
          type="button"
        >
          <span
            aria-hidden="true"
            className="size-8 rounded-full border border-field-line"
            style={{ backgroundColor: value }}
          />
        </button>
        <input
          aria-describedby={invalid ? errorId : undefined}
          aria-invalid={invalid}
          aria-label={`${label} HEX value`}
          autoCapitalize="characters"
          autoComplete="off"
          className="h-12 w-full min-w-0 flex-1 bg-transparent text-base outline-none"
          disabled={disabled}
          maxLength={7}
          onBlur={() => {
            if (commit(displayedValue)) setDraft(undefined);
            else setInvalid(true);
          }}
          onChange={(event) => {
            setDraft(event.target.value);
            setInvalid(false);
            commit(event.target.value);
          }}
          onFocus={() => setDraft(value.toUpperCase())}
          spellCheck={false}
          value={displayedValue}
        />
      </div>

      <Popup
        className="left-0 w-80 max-w-[calc(100vw-2rem)]"
        id={popoverId}
        onClose={() => setIsOpen(false)}
        open={isOpen}
        role="dialog"
        title={label}
        triggerRef={triggerRef}
      >
        <div className="grid gap-4 p-2">
          <div
            aria-label="Color presets"
            className="grid grid-cols-6 justify-items-center gap-1"
            role="group"
          >
            {colorPresets.map((preset, index) => (
              <button
                aria-label={`Set color to ${preset}`}
                aria-pressed={value.toUpperCase() === preset}
                className="pressable grid size-11 place-items-center rounded-full aria-pressed:outline-2 aria-pressed:-outline-offset-2 aria-pressed:outline-ink"
                data-autofocus={index === 0 || undefined}
                key={preset}
                onClick={() => pick(preset)}
                type="button"
              >
                <span
                  className="size-8 rounded-full border border-field-line"
                  style={{ backgroundColor: preset }}
                />
              </button>
            ))}
          </div>
          <div>
            <Slider
              label="Hue"
              max={359}
              min={0}
              onChange={setChannel("hue")}
              suffix="°"
              track={hueTrack}
              value={hsl.hue}
            />
            <Slider
              label="Saturation"
              max={100}
              min={0}
              onChange={setChannel("saturation")}
              suffix="%"
              track={`linear-gradient(90deg, hsl(${hsl.hue} 0% ${hsl.lightness}%), hsl(${hsl.hue} 100% ${hsl.lightness}%))`}
              value={hsl.saturation}
            />
            <Slider
              label="Lightness"
              max={100}
              min={0}
              onChange={setChannel("lightness")}
              suffix="%"
              track={`linear-gradient(90deg, black, hsl(${hsl.hue} ${hsl.saturation}% 50%), white)`}
              value={hsl.lightness}
            />
          </div>
          <Button
            onClick={() => {
              setIsOpen(false);
              triggerRef.current?.focus();
            }}
            tone="primary"
          >
            Done
          </Button>
        </div>
      </Popup>

      {invalid ? (
        <p className="mt-2 text-sm text-danger" id={errorId} role="alert">
          Enter a 3- or 6-digit HEX color.
        </p>
      ) : null}
    </div>
  );
}
