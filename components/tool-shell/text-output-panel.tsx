import type { ReactNode } from "react";

import { ToolOutput } from "./tool-output";

interface TextOutputPanelProps {
  id: string;
  label: string;
  value: string;
  description?: string;
  emptyMessage?: string;
  actions?: ReactNode;
  monospace?: boolean;
  rows?: number;
}

export function TextOutputPanel({
  id,
  label,
  value,
  description,
  emptyMessage = "Your result will appear here.",
  actions,
  monospace = true,
  rows = 12,
}: TextOutputPanelProps) {
  const descriptionId = description ? `${id}-description` : undefined;

  return (
    <ToolOutput
      actions={actions}
      announcement={value ? `${label} updated.` : ""}
      description={description}
      id={id}
      label={label}
    >
      <textarea
        aria-describedby={descriptionId}
        aria-labelledby={`${id}-label`}
        className={`field mt-3 ${monospace ? "font-mono pointer-fine:text-sm" : ""}`}
        id={id}
        placeholder={emptyMessage}
        readOnly
        rows={rows}
        value={value}
      />
    </ToolOutput>
  );
}
