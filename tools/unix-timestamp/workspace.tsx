"use client";

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  DownloadButton,
  ErrorMessage,
  SampleButton,
  TextOutputPanel,
  ToolActions,
} from "@/components/tool-shell";
import { DateField } from "@/components/ui/date-field";
import { SegmentedControl, TextField } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { dateToTimestamp, timestampToDate, type TimestampUnit } from "./logic";

type Direction = "timestamp-to-date" | "date-to-timestamp";

const unitOptions = [
  { value: "seconds", label: "Seconds (10 digits today)" },
  { value: "milliseconds", label: "Milliseconds (13 digits today)" },
] as const;

export default function UnixTimestampWorkspace({ slug }: { slug: string }) {
  const [direction, setDirection] = useState<Direction>("timestamp-to-date");
  const [unit, setUnit] = useState<TimestampUnit>("seconds");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function convert() {
    if (direction === "timestamp-to-date") {
      const result = timestampToDate(input, unit);
      if (!result.ok) {
        setError(result.error);
        setOutput("");
        return;
      }
      const local = new Date(result.milliseconds).toLocaleString(undefined, {
        dateStyle: "full",
        timeStyle: "long",
      });
      setOutput(`UTC: ${result.iso}\nLocal: ${local}`);
    } else {
      try {
        if (!input) throw new Error("Enter a date and time.");
        setOutput(String(dateToTimestamp(new Date(input), unit)));
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
        setOutput("");
        return;
      }
    }
    setError("");
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function setConversion(value: Direction) {
    setDirection(value);
    setInput("");
    setOutput("");
    setError("");
  }

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        convert();
      }}
    >
      <div>
        <SegmentedControl
          hideLabel
          label="Conversion direction"
          onChange={setConversion}
          options={[
            { value: "timestamp-to-date", label: "Timestamp to date" },
            { value: "date-to-timestamp", label: "Date to timestamp" },
          ]}
          value={direction}
        />
        <div className="mt-5 grid gap-5">
          {direction === "timestamp-to-date" ? (
            <TextField
              errorId={error ? "timestamp-error" : undefined}
              id="timestamp-input"
              inputMode="numeric"
              label="Unix timestamp"
              onChange={(value) => {
                setInput(value);
                setError("");
              }}
              placeholder="1704067200"
              value={input}
            />
          ) : (
            <DateField
              describedBy={error ? "timestamp-error" : "timestamp-help"}
              id="timestamp-date"
              invalid={Boolean(error)}
              label="Local date and time"
              onChange={(value) => {
                setInput(value);
                setError("");
              }}
              value={input}
              withTime
            />
          )}
          <Select
            id="timestamp-unit"
            label="Timestamp unit"
            onChange={(value) => {
              setUnit(value);
              setOutput("");
            }}
            options={unitOptions}
            value={unit}
          />
        </div>
        <p className="field-help" id="timestamp-help">
          Dates use your device&apos;s time zone. The result also shows UTC.
        </p>
        {error ? (
          <div className="mt-3">
            <ErrorMessage id="timestamp-error" message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions label="Converter actions">
            <ActionButton tone="primary" type="submit">
              Convert
            </ActionButton>
            <SampleButton
              onSample={() => {
                setInput(
                  direction === "timestamp-to-date"
                    ? unit === "seconds"
                      ? "1704067200"
                      : "1704067200000"
                    : "2024-01-01T12:00",
                );
                setOutput("");
                setError("");
                recordToolHistory(slug, "sampled", { sensitive: false });
              }}
            />
            <ClearButton
              disabled={!input && !output}
              onClear={() => {
                setInput("");
                setOutput("");
                setError("");
                recordToolHistory(slug, "cleared", { sensitive: false });
              }}
            />
          </ToolActions>
        </div>
      </div>
      <div>
        <TextOutputPanel
          actions={
            <ToolActions label="Output actions">
              <CopyButton
                value={output}
                onError={setError}
                onCopied={() =>
                  recordToolHistory(slug, "copied", { sensitive: false })
                }
              />
              <DownloadButton
                data={output}
                filename="timestamp-conversion.txt"
                onDownloaded={() =>
                  recordToolHistory(slug, "downloaded", { sensitive: false })
                }
              />
            </ToolActions>
          }
          description={
            direction === "timestamp-to-date"
              ? "UTC and your browser's local representation."
              : `Unix ${unit}.`
          }
          id="timestamp-output"
          label="Conversion result"
          rows={6}
          value={output}
        />
      </div>
    </form>
  );
}
