"use client";

import { useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import {
  ClearButton,
  CopyButton,
  ErrorMessage,
  TextOutputPanel,
  ToolActions,
} from "@/components/tool-shell";

import { Slider, Switch } from "@/components/ui/fields";

import { generatePassword, type PasswordOptions } from "./logic";

function cryptographicBytes(length: number) {
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error("Secure random generation is unavailable in this browser.");
  }
  return globalThis.crypto.getRandomValues(new Uint8Array(length));
}

const initialOptions: PasswordOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
  excludeAmbiguous: true,
};

export default function PasswordGeneratorWorkspace() {
  const [options, setOptions] = useState<PasswordOptions>(initialOptions);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");

  function update<K extends keyof PasswordOptions>(
    key: K,
    value: PasswordOptions[K],
  ) {
    setOptions((current) => ({ ...current, [key]: value }));
    setError("");
  }

  function generate() {
    try {
      setOutput(generatePassword(options, cryptographicBytes));
      setError("");
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  const optionLabels: ReadonlyArray<
    [
      keyof Pick<
        PasswordOptions,
        "uppercase" | "lowercase" | "numbers" | "symbols" | "excludeAmbiguous"
      >,
      string,
    ]
  > = [
    ["uppercase", "Uppercase letters (A–Z)"],
    ["lowercase", "Lowercase letters (a–z)"],
    ["numbers", "Numbers (0–9)"],
    ["symbols", "Symbols (!@#$…)"],
    ["excludeAmbiguous", "Skip look-alikes (I, l, 1, O, 0, o)"],
  ];

  return (
    <form
      className="workspace-split"
      onSubmit={(event) => {
        event.preventDefault();
        generate();
      }}
    >
      <div>
        <Slider
          id="password-length"
          label="Password length"
          max={128}
          min={8}
          onChange={(value) => update("length", value)}
          value={options.length}
        />
        <fieldset className="mt-4">
          <legend className="field-label mb-2">Characters</legend>
          <div className="grouped-list inset-panel p-0">
            {optionLabels.map(([key, label]) => (
              <Switch
                checked={options[key]}
                key={key}
                label={label}
                onChange={(checked) => update(key, checked)}
              />
            ))}
          </div>
        </fieldset>
        {error ? (
          <div className="mt-4">
            <ErrorMessage id="password-error" message={error} />
          </div>
        ) : null}
        <div className="action-bar">
          <ToolActions label="Password actions">
            <ActionButton tone="primary" type="submit">
              Generate password
            </ActionButton>
            <ClearButton
              disabled={!output}
              onClear={() => {
                setOutput("");
                setError("");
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
                label="Copy password"
              />
            </ToolActions>
          }
          description="Made on this device and never saved."
          id="password-output"
          label="Generated password"
          rows={6}
          value={output}
        />
      </div>
    </form>
  );
}
