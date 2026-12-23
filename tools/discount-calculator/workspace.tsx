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
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { calculateDiscount } from "./logic";

export default function Workspace({ slug }: { slug: string }) {
  const [price, setPrice] = useState("");
  const [percent, setPercent] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const errorId = error ? "discount-error" : undefined;

  function run() {
    const result = calculateDiscount(Number(price), Number(percent));
    if (!price || !percent || !result.ok) {
      setError(result.ok ? "Enter both values." : result.error);
      setOutput("");
      return;
    }
    setError("");
    setOutput(
      `Sale price: ${result.salePrice.toFixed(2)}\nYou save: ${result.saving.toFixed(2)}\nDiscount: ${percent}%`,
    );
    recordToolHistory(slug, "processed", { sensitive: false });
  }

  function fill(nextPrice: string, nextPercent: string) {
    setPrice(nextPrice);
    setPercent(nextPercent);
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
          <NumberField
            decimal
            errorId={errorId}
            label="Original price"
            min={0}
            onChange={(value) => {
              setPrice(value);
              setError("");
            }}
            value={price}
          />
          <NumberField
            decimal
            errorId={errorId}
            label="Discount percent"
            max={100}
            min={0}
            onChange={(value) => {
              setPercent(value);
              setError("");
            }}
            step={5}
            value={percent}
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
              Calculate discount
            </ActionButton>
            <SampleButton onSample={() => fill("80", "25")} />
            <ClearButton
              disabled={!price && !percent && !output}
              onClear={() => fill("", "")}
            />
          </ToolActions>
        </div>
      </div>
      <ResultCard
        actions={<CopyButton tone="mint" value={output} />}
        emptyMessage="Enter a price and a discount."
        id="discount-output"
        label="Result"
        value={output}
      />
    </form>
  );
}
