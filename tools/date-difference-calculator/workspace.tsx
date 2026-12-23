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

import { calculateDateDifference } from "./logic";

export default function Workspace({ slug }: { slug: string }) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const errorId = error ? "date-difference-error" : undefined;

  function run() {
    const result = calculateDateDifference(start, end);
    if (!result.ok) {
      setError(result.error);
      setOutput("");
      return;
    }
    setError("");
    setOutput(
      `${result.days.toLocaleString("en-US")} days between the selected dates.`,
    );
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function fill(nextStart: string, nextEnd: string) {
    setStart(nextStart);
    setEnd(nextEnd);
    setOutput("");
    setError("");
  }

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        run();
      }}
    >
      <div>
        <div className="grid gap-5">
          <DateField
            describedBy={errorId}
            id="date-difference-start"
            invalid={Boolean(error)}
            label="Start date"
            onChange={(value) => {
              setStart(value);
              setError("");
            }}
            value={start}
          />
          <DateField
            describedBy={errorId}
            id="date-difference-end"
            invalid={Boolean(error)}
            label="End date"
            onChange={(value) => {
              setEnd(value);
              setError("");
            }}
            value={end}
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
              Count the days
            </ActionButton>
            <SampleButton onSample={() => fill("2024-02-28", "2024-03-01")} />
            <ClearButton
              disabled={!start && !end && !output}
              onClear={() => fill("", "")}
            />
          </ToolActions>
        </div>
      </div>
      <ResultCard
        actions={<CopyButton tone="mint" value={output} />}
        emptyMessage="Pick two dates to count the days."
        help="The start date itself is not counted."
        id="date-difference-output"
        label="Difference"
        value={output}
      />
    </form>
  );
}
