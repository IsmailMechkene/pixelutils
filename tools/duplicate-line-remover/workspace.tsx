"use client";

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  DownloadButton,
  SampleButton,
  TextInputPanel,
  TextOutputPanel,
  ToolActions,
} from "@/components/tool-shell";
import { Checkbox } from "@/components/ui/fields";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { removeDuplicateLines } from "./logic";

const sample = "Orchid\nFern\norchid\nMoss\nFern\n  Moss";

export default function DuplicateLineRemoverWorkspace({
  slug,
}: {
  slug: string;
}) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [removed, setRemoved] = useState(0);
  const [caseSensitive, setCaseSensitive] = useState(true);
  const [trimForComparison, setTrimForComparison] = useState(false);
  const [removeEmptyLines, setRemoveEmptyLines] = useState(false);

  function process() {
    const result = removeDuplicateLines(input, {
      caseSensitive,
      trimForComparison,
      removeEmptyLines,
    });
    setOutput(result.value);
    setRemoved(result.removed);
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        process();
      }}
    >
      <div>
        <TextInputPanel
          description="The first occurrence stays in its original position."
          id="duplicate-lines-input"
          label="Lines to clean"
          onChange={setInput}
          placeholder={"alpha\nbeta\nalpha"}
          value={input}
        />
        <fieldset className="mt-4">
          <legend className="sr-only">Comparison options</legend>
          <div className="flex flex-col gap-x-6 sm:flex-row sm:flex-wrap">
            <Checkbox
              checked={caseSensitive}
              label="Case-sensitive"
              onChange={setCaseSensitive}
            />
            <Checkbox
              checked={trimForComparison}
              label="Ignore surrounding spaces"
              onChange={setTrimForComparison}
            />
            <Checkbox
              checked={removeEmptyLines}
              label="Remove empty lines"
              onChange={setRemoveEmptyLines}
            />
          </div>
        </fieldset>
        <div className="action-bar">
          <ToolActions label="Cleanup actions">
            <ActionButton disabled={!input} tone="primary" type="submit">
              Remove duplicates
            </ActionButton>
            <SampleButton
              onSample={() => {
                setInput(sample);
                setOutput("");
                setRemoved(0);
                recordToolHistory(slug, "sampled", { sensitive: false });
              }}
            />
            <ClearButton
              disabled={!input && !output}
              onClear={() => {
                setInput("");
                setOutput("");
                setRemoved(0);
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
                onCopied={() =>
                  recordToolHistory(slug, "copied", { sensitive: false })
                }
              />
              <DownloadButton
                data={output}
                filename="unique-lines.txt"
                onDownloaded={() =>
                  recordToolHistory(slug, "downloaded", { sensitive: false })
                }
              />
            </ToolActions>
          }
          description={
            output
              ? `${removed} ${removed === 1 ? "line" : "lines"} removed.`
              : "Unique lines will appear here."
          }
          id="duplicate-lines-output"
          label="Unique lines"
          value={output}
        />
      </div>
    </form>
  );
}
