"use client";

import { useState } from "react";

import { TextTransformWorkspace } from "@/components/tool-shell";
import { Checkbox } from "@/components/ui/fields";

import { cleanText } from "./logic";

export default function Workspace({ slug }: { slug: string }) {
  const [trimLines, setTrimLines] = useState(true);
  const [collapseSpaces, setCollapseSpaces] = useState(true);
  const [removeEmptyLines, setRemoveEmptyLines] = useState(false);

  return (
    <TextTransformWorkspace
      actionLabel="Clean text"
      filename="cleaned-text.txt"
      inputDescription="The order of your lines stays the same."
      inputLabel="Text to clean"
      options={
        <fieldset>
          <legend className="sr-only">Cleanup options</legend>
          <div className="flex flex-col gap-x-6 sm:flex-row sm:flex-wrap">
            <Checkbox
              checked={trimLines}
              label="Trim each line"
              onChange={setTrimLines}
            />
            <Checkbox
              checked={collapseSpaces}
              label="Collapse spaces and tabs"
              onChange={setCollapseSpaces}
            />
            <Checkbox
              checked={removeEmptyLines}
              label="Remove empty lines"
              onChange={setRemoveEmptyLines}
            />
          </div>
        </fieldset>
      }
      outputDescription="The text after cleanup."
      outputLabel="Cleaned text"
      placeholder="Paste text to clean…"
      sample={"  First   line\n\nSecond\tline  "}
      slug={slug}
      transform={(input) => ({
        ok: true as const,
        value: cleanText(input, {
          trimLines,
          collapseSpaces,
          removeEmptyLines,
        }),
      })}
    />
  );
}
