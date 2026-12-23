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
import { ColorField } from "@/components/ui/color-field";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { checkContrast } from "./logic";

export default function Workspace({ slug }: { slug: string }) {
  const [foreground, setForeground] = useState("#1A1C1B");
  const [background, setBackground] = useState("#FAF9F7");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function run() {
    const result = checkContrast(foreground, background);
    if (!result.ok) {
      setError(result.error);
      setOutput("");
      return;
    }
    setError("");
    setOutput(
      `Contrast ratio: ${result.ratio.toFixed(2)}:1\nNormal text (AA 4.5:1): ${result.normalTextPass ? "Pass" : "Fail"}\nLarge text (AA 3:1): ${result.largeTextPass ? "Pass" : "Fail"}`,
    );
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function clearResult() {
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
        <div className="grid gap-5 sm:grid-cols-2">
          <ColorField
            id="contrast-foreground"
            label="Text color"
            onChange={(value) => {
              setForeground(value);
              clearResult();
            }}
            value={foreground}
          />
          <ColorField
            id="contrast-background"
            label="Background color"
            onChange={(value) => {
              setBackground(value);
              clearResult();
            }}
            value={background}
          />
        </div>
        <div
          className="mt-5 grid min-h-32 place-items-center rounded-card border border-line p-5 text-center"
          style={{ backgroundColor: background, color: foreground }}
        >
          <p>
            <span className="block text-headline font-medium">Large text</span>
            <span className="mt-1 block text-base">
              Normal text looks like this.
            </span>
          </p>
        </div>
        {error ? (
          <div className="mt-3">
            <ErrorMessage id="contrast-error" message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions>
            <ActionButton tone="primary" type="submit">
              Check contrast
            </ActionButton>
            <SampleButton
              onSample={() => {
                setForeground("#777777");
                setBackground("#FFFFFF");
                clearResult();
              }}
            />
            <ClearButton disabled={!output} onClear={clearResult} />
          </ToolActions>
        </div>
      </div>
      <ResultCard
        actions={<CopyButton tone="mint" value={output} />}
        emptyMessage="Pick two colors and check them."
        help="WCAG AA asks for 4.5:1 on normal text and 3:1 on large text."
        id="contrast-output"
        label="WCAG result"
        value={output}
      />
    </form>
  );
}
