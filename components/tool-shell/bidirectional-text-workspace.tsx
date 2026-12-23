"use client";

import { useState } from "react";

import { SegmentedControl } from "@/components/ui/fields";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { ActionButton } from "./action-button";
import { ClearButton } from "./clear-button";
import { CopyButton } from "./copy-button";
import { DownloadButton } from "./download-button";
import { SampleButton } from "./sample-button";
import { SwapButton } from "./swap-button";
import { TextInputPanel } from "./text-input-panel";
import { TextOutputPanel } from "./text-output-panel";
import { ToolActions } from "./tool-actions";

type Direction = "encode" | "decode";
type Result =
  | { readonly ok: true; readonly value: string }
  | { readonly ok: false; readonly error: string };

interface BidirectionalTextWorkspaceProps {
  slug: string;
  encode: (value: string) => Result;
  decode: (value: string) => Result;
  encodeSample: string;
  decodeSample: string;
  encodeInputLabel: string;
  decodeInputLabel: string;
  encodeOutputLabel: string;
  decodeOutputLabel: string;
  description: string;
  filename: string;
}

export function BidirectionalTextWorkspace(
  props: BidirectionalTextWorkspaceProps,
) {
  const [direction, setDirection] = useState<Direction>("encode");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const sensitive = false;

  function process() {
    const result =
      direction === "encode" ? props.encode(input) : props.decode(input);
    if (!result.ok) {
      setError(result.error);
      setOutput("");
      return;
    }
    setError("");
    setOutput(result.value);
    recordToolHistory(props.slug, "processed", { sensitive });
  }

  function swap() {
    setDirection((value) => (value === "encode" ? "decode" : "encode"));
    setInput(output || input);
    setOutput("");
    setError("");
    recordToolHistory(props.slug, "swapped", { sensitive });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        process();
      }}
    >
      <SegmentedControl
        hideLabel
        label="Operation"
        onChange={(value) => {
          setDirection(value);
          setOutput("");
          setError("");
        }}
        options={[
          { value: "encode", label: "Encode" },
          { value: "decode", label: "Decode" },
        ]}
        value={direction}
      />
      <div className="workspace-split mt-6">
        <div>
          <TextInputPanel
            description={props.description}
            error={error}
            id={`${props.slug}-input`}
            label={
              direction === "encode"
                ? props.encodeInputLabel
                : props.decodeInputLabel
            }
            onChange={(value) => {
              setInput(value);
              if (error) setError("");
            }}
            value={input}
          />
          <div className="action-bar">
            <ToolActions label="Transform actions">
              <ActionButton tone="primary" type="submit">
                {direction === "encode" ? "Encode" : "Decode"}
              </ActionButton>
              <SwapButton
                disabled={!input && !output}
                onSwap={swap}
                label="Swap direction"
              />
              <SampleButton
                onSample={() => {
                  setInput(
                    direction === "encode"
                      ? props.encodeSample
                      : props.decodeSample,
                  );
                  setOutput("");
                  setError("");
                  recordToolHistory(props.slug, "sampled", { sensitive });
                }}
              />
              <ClearButton
                disabled={!input && !output}
                onClear={() => {
                  setInput("");
                  setOutput("");
                  setError("");
                  recordToolHistory(props.slug, "cleared", { sensitive });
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
                    recordToolHistory(props.slug, "copied", { sensitive })
                  }
                />
                <DownloadButton
                  data={output}
                  filename={props.filename}
                  onDownloaded={() =>
                    recordToolHistory(props.slug, "downloaded", { sensitive })
                  }
                />
              </ToolActions>
            }
            id={`${props.slug}-output`}
            label={
              direction === "encode"
                ? props.encodeOutputLabel
                : props.decodeOutputLabel
            }
            value={output}
          />
        </div>
      </div>
    </form>
  );
}
