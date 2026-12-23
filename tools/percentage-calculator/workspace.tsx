"use client";

import { useState } from "react";

import {
  ActionButton,
  ClearButton,
  CopyButton,
  ErrorMessage,
  ResultCard,
  SampleButton,
  ToolActions,
} from "@/components/tool-shell";
import { NumberField } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { calculatePercentage, type PercentageMode } from "./logic";

const modeLabels: Record<PercentageMode, [string, string]> = {
  "percent-of": ["Percentage", "Value"],
  "what-percent": ["Part", "Total"],
  change: ["Starting value", "Final value"],
};
const calculationOptions = [
  { value: "percent-of", label: "What is X% of Y?" },
  { value: "what-percent", label: "X is what percent of Y?" },
  { value: "change", label: "Percentage change from X to Y" },
] as const;

export default function PercentageCalculatorWorkspace({
  slug,
}: {
  slug: string;
}) {
  const [mode, setMode] = useState<PercentageMode>("percent-of");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const labels = modeLabels[mode];

  function calculate() {
    const result = calculatePercentage(mode, Number(first), Number(second));
    if (!first || !second) {
      setOutput("");
      setError("Enter both numbers.");
      return;
    }
    if (!result.ok) {
      setOutput("");
      setError(result.error);
      return;
    }
    setOutput(result.summary);
    setError("");
    recordToolHistory(slug, "processed", { sensitive: false });
  }
  function clear() {
    setFirst("");
    setSecond("");
    setOutput("");
    setError("");
    recordToolHistory(slug, "cleared", { sensitive: false });
  }
  const errorId = error ? "percentage-error" : undefined;
  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        calculate();
      }}
    >
      <div>
        <Select
          id="percentage-calculation"
          label="Calculation"
          onChange={(value) => {
            setMode(value);
            setFirst("");
            setSecond("");
            setOutput("");
            setError("");
          }}
          options={calculationOptions}
          value={mode}
        />
        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          <NumberField
            decimal
            errorId={errorId}
            label={labels[0]}
            onChange={(value) => {
              setFirst(value);
              setError("");
            }}
            value={first}
          />
          <NumberField
            decimal
            errorId={errorId}
            label={labels[1]}
            onChange={(value) => {
              setSecond(value);
              setError("");
            }}
            value={second}
          />
        </div>
        {error ? (
          <div className="mt-3">
            <ErrorMessage id={errorId} message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions>
            <ActionButton tone="primary" type="submit">
              Calculate
            </ActionButton>
            <SampleButton
              onSample={() => {
                const sample =
                  mode === "percent-of"
                    ? ["15", "240"]
                    : mode === "what-percent"
                      ? ["30", "120"]
                      : ["80", "100"];
                setFirst(sample[0] ?? "");
                setSecond(sample[1] ?? "");
                setOutput("");
                setError("");
                recordToolHistory(slug, "sampled", { sensitive: false });
              }}
            />
            <ClearButton
              disabled={!first && !second && !output}
              onClear={clear}
            />
          </ToolActions>
        </div>
      </div>
      <ResultCard
        actions={
          <CopyButton
            onCopied={() =>
              recordToolHistory(slug, "copied", { sensitive: false })
            }
            tone="mint"
            value={output}
          />
        }
        emptyMessage="Enter two numbers to see the answer."
        id="percentage-output"
        label="Result"
        value={output}
      />
    </form>
  );
}
