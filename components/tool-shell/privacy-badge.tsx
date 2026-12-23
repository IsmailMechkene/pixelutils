import { Icon } from "@/components/ui/icon";
import type { ToolDefinition } from "@/lib/catalog/types";

interface PrivacyBadgeProps {
  tool: Pick<ToolDefinition, "browserProcessing" | "privacyNote">;
}

export function PrivacyBadge({ tool }: PrivacyBadgeProps) {
  return (
    <p className="flex items-start gap-2 text-sm leading-6 text-ink-muted">
      <Icon
        className="mt-1 size-4 shrink-0"
        name={tool.browserProcessing ? "shield-check" : "info"}
      />
      {tool.privacyNote}
    </p>
  );
}
