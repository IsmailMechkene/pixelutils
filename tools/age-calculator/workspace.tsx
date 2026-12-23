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
import { DateField } from "@/components/ui/date-field";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { calculateAge } from "./logic";

function localToday() {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function AgeCalculatorWorkspace({ slug }: { slug: string }) {
  const [birthDate, setBirthDate] = useState("");
  const [asOfDate, setAsOfDate] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function calculate() {
    const result = calculateAge(birthDate, asOfDate);
    if (!result.ok) {
      setOutput("");
      setError(result.error);
      return;
    }
    setOutput(
      `${result.years} years, ${result.months} months, ${result.days} days\nTotal days: ${result.totalDays.toLocaleString("en-US")}`,
    );
    setError("");
    recordToolHistory(slug, "processed", { sensitive: false });
  }
  function clear() {
    setBirthDate("");
    setAsOfDate("");
    setOutput("");
    setError("");
    recordToolHistory(slug, "cleared", { sensitive: false });
  }
  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        calculate();
      }}
    >
      <div>
        <div className="grid gap-5">
          <DateField
            describedBy={error ? "age-error" : "age-help"}
            id="age-birth-date"
            invalid={Boolean(error)}
            label="Birth date"
            onChange={(value) => {
              setBirthDate(value);
              setError("");
            }}
            value={birthDate}
          />
          <DateField
            describedBy={error ? "age-error" : "age-help"}
            id="age-on-date"
            invalid={Boolean(error)}
            label="Age on date"
            onChange={(value) => {
              setAsOfDate(value);
              setError("");
            }}
            value={asOfDate}
          />
        </div>
        <ActionButton
          className="mt-3"
          icon="calendar-clock"
          onClick={() => {
            setAsOfDate(localToday());
            setOutput("");
          }}
        >
          Use today
        </ActionButton>
        {error ? (
          <div className="mt-3">
            <ErrorMessage id="age-error" message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions>
            <ActionButton tone="primary" type="submit">
              Calculate age
            </ActionButton>
            <SampleButton
              onSample={() => {
                setBirthDate("2000-02-29");
                setAsOfDate("2025-02-28");
                setOutput("");
                setError("");
                recordToolHistory(slug, "sampled", { sensitive: false });
              }}
            />
            <ClearButton
              disabled={!birthDate && !asOfDate && !output}
              onClear={clear}
            />
          </ToolActions>
        </div>
        <p className="field-help mt-4" id="age-help">
          Time zones and daylight saving cannot shift the result. February 29
          birthdays use February 28 in years without a leap day.
        </p>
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
        emptyMessage="Pick two dates to see the age."
        id="age-output"
        label="Age"
        value={output}
      />
    </form>
  );
}
