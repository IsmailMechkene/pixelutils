"use client";

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  DownloadButton,
  ErrorMessage,
  TextOutputPanel,
  ToolActions,
} from "@/components/tool-shell";
import { Checkbox, NumberField } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { generateLorem, type LoremUnit } from "./logic";

const unitOptions = [
  { value: "paragraphs", label: "Paragraphs" },
  { value: "sentences", label: "Sentences" },
  { value: "words", label: "Words" },
] as const;

function cryptographicIndex(maximum: number) {
  if (!globalThis.crypto?.getRandomValues)
    throw new Error("Secure browser randomness is unavailable.");
  const limit = Math.floor(0x1_0000_0000 / maximum) * maximum;
  const values = new Uint32Array(1);
  do {
    globalThis.crypto.getRandomValues(values);
  } while ((values[0] ?? 0) >= limit);
  return (values[0] ?? 0) % maximum;
}

export default function LoremIpsumWorkspace({ slug }: { slug: string }) {
  const [unit, setUnit] = useState<LoremUnit>("paragraphs");
  const [count, setCount] = useState(3);
  const [startWithLorem, setStartWithLorem] = useState(true);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function generate() {
    try {
      setOutput(
        generateLorem({ unit, count, startWithLorem }, cryptographicIndex),
      );
      setError("");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }
  const max = unit === "words" ? 500 : unit === "sentences" ? 50 : 20;
  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        generate();
      }}
    >
      <div>
        <div className="grid gap-5 sm:grid-cols-2">
          <Select
            id="lorem-unit"
            label="Generate"
            onChange={(next) => {
              setUnit(next);
              setCount(
                next === "paragraphs" ? 3 : next === "sentences" ? 5 : 50,
              );
              setOutput("");
            }}
            options={unitOptions}
            value={unit}
          />
          <NumberField
            label="Count"
            max={max}
            min={1}
            onChange={(value) =>
              setCount(value === "" ? Number.NaN : Number(value))
            }
            value={count}
          />
        </div>
        <div className="mt-4">
          <Checkbox
            checked={startWithLorem}
            label="Start with “Lorem ipsum dolor sit amet”"
            onChange={setStartWithLorem}
          />
        </div>
        {error ? (
          <div className="mt-3">
            <ErrorMessage message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions>
            <ActionButton tone="primary" type="submit">
              Generate text
            </ActionButton>
            <ClearButton
              disabled={!output}
              onClear={() => {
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
          id="lorem-output"
          label="Placeholder text"
          monospace={false}
          value={output}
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
                filename="lorem-ipsum.txt"
                onDownloaded={() =>
                  recordToolHistory(slug, "downloaded", { sensitive: false })
                }
              />
            </ToolActions>
          }
        />
      </div>
    </form>
  );
}
