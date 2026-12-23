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
import { NumberField } from "@/components/ui/fields";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { generateUuids } from "./logic";

function cryptographicBytes(length: number) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("Secure random generation is unavailable in this browser.");
  }
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

export default function UuidGeneratorWorkspace({ slug }: { slug: string }) {
  const [quantity, setQuantity] = useState(5);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function generate() {
    try {
      setOutput(generateUuids(quantity, cryptographicBytes).join("\n"));
      setError("");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        generate();
      }}
    >
      <div>
        <NumberField
          errorId={error ? "uuid-error" : undefined}
          help="1 to 100 random UUIDs, version 4."
          id="uuid-quantity"
          label="Number of UUIDs"
          max={100}
          min={1}
          onChange={(value) => {
            setQuantity(value === "" ? Number.NaN : Number(value));
            setError("");
          }}
          value={quantity}
        />
        {error ? (
          <div className="mt-3">
            <ErrorMessage id="uuid-error" message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions label="Generator actions">
            <ActionButton tone="primary" type="submit">
              Generate UUIDs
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
                filename="uuids.txt"
                onDownloaded={() =>
                  recordToolHistory(slug, "downloaded", { sensitive: false })
                }
              />
            </ToolActions>
          }
          description="Lowercase RFC 4122 UUID v4 values, one per line."
          id="uuid-output"
          label="Generated UUIDs"
          value={output}
        />
      </div>
    </form>
  );
}
