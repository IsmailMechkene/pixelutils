"use client";

import {
  useId,
  type CSSProperties,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

import { cleanNumberText, stepNumber } from "@/lib/ui/stepper";

import { IconButton } from "./button";
import { Icon } from "./icon";

interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "onChange" | "value"
> {
  label: string;
  hideLabel?: boolean;
  value: string;
  onChange: (value: string) => void;
  help?: ReactNode;
  /** Id of an error message rendered elsewhere. Marks the field invalid. */
  errorId?: string;
}

export function TextField({
  label,
  hideLabel = false,
  value,
  onChange,
  help,
  errorId,
  id,
  className = "",
  ...props
}: TextFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helpId = help ? `${inputId}-help` : undefined;
  return (
    <div className={`min-w-0 ${className}`}>
      <label
        className={hideLabel ? "sr-only" : "field-label mb-2"}
        htmlFor={inputId}
      >
        {label}
      </label>
      <input
        aria-describedby={
          [errorId, helpId].filter(Boolean).join(" ") || undefined
        }
        aria-invalid={Boolean(errorId)}
        autoComplete="off"
        className="field"
        id={inputId}
        onChange={(event) => onChange(event.target.value)}
        value={value}
        {...props}
      />
      {help ? (
        <p className="field-help" id={helpId}>
          {help}
        </p>
      ) : null}
    </div>
  );
}

interface NumberFieldProps {
  id?: string;
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Accept decimals and show the decimal keyboard. */
  decimal?: boolean;
  disabled?: boolean;
  help?: ReactNode;
  errorId?: string;
  className?: string;
}

/** Number input with round minus and plus buttons. Arrow keys step too. */
export function NumberField({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  decimal = false,
  disabled = false,
  help,
  errorId,
  className = "",
}: NumberFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helpId = help ? `${inputId}-help` : undefined;
  const text =
    typeof value === "number" && Number.isNaN(value) ? "" : String(value);
  const current = text === "" ? undefined : Number(text);
  const move = (direction: 1 | -1) =>
    onChange(stepNumber(text, direction, { min, max, step }));

  return (
    <div className={`min-w-0 ${className}`}>
      <label className="field-label mb-2" htmlFor={inputId}>
        {label}
      </label>
      <div
        className="field flex items-center gap-1 px-1"
        data-disabled={disabled || undefined}
        data-invalid={errorId ? true : undefined}
      >
        <IconButton
          disabled={
            disabled || (current !== undefined && current <= (min ?? -Infinity))
          }
          icon="minus"
          label={`Decrease ${label.toLowerCase()}`}
          onClick={() => move(-1)}
          tabIndex={-1}
          tone="quiet"
        />
        <input
          aria-describedby={
            [errorId, helpId].filter(Boolean).join(" ") || undefined
          }
          aria-invalid={Boolean(errorId)}
          aria-valuemax={max}
          aria-valuemin={min}
          aria-valuenow={Number.isFinite(current) ? current : undefined}
          autoComplete="off"
          className="h-12 w-full min-w-0 flex-1 bg-transparent text-center text-base tabular-nums outline-none"
          disabled={disabled}
          id={inputId}
          inputMode={decimal ? "decimal" : "numeric"}
          onChange={(event) =>
            onChange(cleanNumberText(event.target.value, decimal))
          }
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            move(event.key === "ArrowUp" ? 1 : -1);
          }}
          role="spinbutton"
          type="text"
          value={text}
        />
        <IconButton
          disabled={
            disabled || (current !== undefined && current >= (max ?? Infinity))
          }
          icon="plus"
          label={`Increase ${label.toLowerCase()}`}
          onClick={() => move(1)}
          tabIndex={-1}
          tone="quiet"
        />
      </div>
      {help ? (
        <p className="field-help" id={helpId}>
          {help}
        </p>
      ) : null}
    </div>
  );
}

interface ToggleProps {
  label: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function Checkbox({ label, checked, onChange, disabled }: ToggleProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base has-disabled:cursor-not-allowed has-disabled:opacity-55 sm:text-sm">
      <input
        checked={checked}
        className="peer sr-only"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <span
        aria-hidden="true"
        className="grid size-6 shrink-0 place-items-center rounded-small border-2 border-field-line text-transparent transition-colors peer-checked:border-accent peer-checked:bg-accent peer-checked:text-accent-ink peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ink"
      >
        <Icon className="size-4" name="check" strokeWidth={3} />
      </span>
      <span>{label}</span>
    </label>
  );
}

/** Row for a grouped list: the label on the left, the switch on the right. */
export function Switch({ label, checked, onChange, disabled }: ToggleProps) {
  return (
    <label className="flex min-h-13 cursor-pointer items-center justify-between gap-4 px-4 py-2 text-base has-disabled:cursor-not-allowed has-disabled:opacity-55 sm:text-sm">
      <span>{label}</span>
      <input
        checked={checked}
        className="peer sr-only"
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        role="switch"
        type="checkbox"
      />
      <span
        aria-hidden="true"
        className="flex h-8 w-13 shrink-0 items-center rounded-full bg-field-line p-1 transition-colors peer-checked:bg-accent peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ink peer-checked:*:translate-x-5"
      >
        <span className="size-6 rounded-full bg-panel transition-transform" />
      </span>
    </label>
  );
}

interface ChoiceOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly description?: string;
}

interface ChoiceProps<Value extends string> {
  label: string;
  hideLabel?: boolean;
  value: Value;
  options: readonly ChoiceOption<Value>[];
  onChange: (value: Value) => void;
  disabled?: boolean;
  className?: string;
}

/** Two to four short, exclusive choices side by side. */
export function SegmentedControl<Value extends string>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
  disabled,
  className = "",
}: ChoiceProps<Value>) {
  const name = useId();
  return (
    <fieldset className={`min-w-0 ${className}`} disabled={disabled}>
      <legend className={hideLabel ? "sr-only" : "field-label mb-2"}>
        {label}
      </legend>
      <div className="grid auto-cols-fr grid-flow-col rounded-full bg-panel-muted p-1 sm:inline-grid">
        {options.map((option) => (
          <label
            className="grid min-h-11 cursor-pointer place-items-center rounded-full px-3 text-center text-sm leading-tight font-medium text-ink-muted transition-colors has-checked:bg-accent has-checked:text-accent-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink sm:px-6"
            key={option.value}
          >
            <input
              checked={option.value === value}
              className="sr-only"
              name={name}
              onChange={() => onChange(option.value)}
              type="radio"
              value={option.value}
            />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Exclusive choices that need a line of explanation. */
export function RadioCards<Value extends string>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
  disabled,
  className = "",
}: ChoiceProps<Value>) {
  const name = useId();
  return (
    <fieldset className={`min-w-0 ${className}`} disabled={disabled}>
      <legend className={hideLabel ? "sr-only" : "field-label mb-2"}>
        {label}
      </legend>
      <div className="grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
        {options.map((option) => (
          <label
            className="pressable flex cursor-pointer gap-3 rounded-control bg-canvas p-4 has-checked:bg-accent-soft has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-ink"
            key={option.value}
          >
            <input
              checked={option.value === value}
              className="peer sr-only"
              name={name}
              onChange={() => onChange(option.value)}
              type="radio"
              value={option.value}
            />
            <span
              aria-hidden="true"
              className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 border-field-line *:opacity-0 peer-checked:border-accent peer-checked:*:opacity-100"
            >
              <span className="size-2.5 rounded-full bg-accent" />
            </span>
            <span className="min-w-0">
              <span className="block text-base font-medium">
                {option.label}
              </span>
              {option.description ? (
                <span className="mt-1 block text-sm leading-5 text-ink-muted">
                  {option.description}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface SliderProps {
  id?: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
  help?: string;
  disabled?: boolean;
  /** Paints the track itself, for the colour picker. */
  track?: string;
  className?: string;
}

export function Slider({
  id,
  label,
  value,
  min,
  max,
  step,
  suffix = "",
  onChange,
  help,
  disabled,
  track,
  className = "",
}: SliderProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const style = {
    "--fill": `${((value - min) / (max - min)) * 100}%`,
    ...(track ? { "--track": track } : {}),
  } as CSSProperties;
  return (
    <div className={className}>
      <div className="flex items-baseline justify-between gap-3">
        <label className="field-label" htmlFor={inputId}>
          {label}
        </label>
        <output className="text-sm font-medium tabular-nums" htmlFor={inputId}>
          {value}
          {suffix}
        </output>
      </div>
      <input
        aria-describedby={help ? `${inputId}-help` : undefined}
        className={`slider mt-1 ${track ? "slider-color" : ""}`}
        disabled={disabled}
        id={inputId}
        max={max}
        min={min}
        onChange={(event) => onChange(event.target.valueAsNumber)}
        step={step}
        style={style}
        type="range"
        value={value}
      />
      {help ? (
        <p className="field-help mt-0" id={`${inputId}-help`}>
          {help}
        </p>
      ) : null}
    </div>
  );
}
