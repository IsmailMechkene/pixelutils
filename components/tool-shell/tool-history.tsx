"use client";

import { useEffect, useSyncExternalStore } from "react";

import type { ToolDefinition } from "@/lib/catalog/types";
import {
  clearToolHistory,
  getStorageSnapshot,
  getToolHistoryStorageKey,
  parseToolHistory,
  subscribeToToolActivity,
  recordRecentTool,
  TOOL_HISTORY_LIMIT,
  type ToolHistoryAction,
} from "@/lib/storage/tool-activity";

import { ClearButton } from "./clear-button";

interface ToolHistoryProps {
  tool: Pick<ToolDefinition, "slug" | "sensitive">;
  enabled?: boolean;
}

const emptySnapshot = "[]";
const actionLabels: Record<ToolHistoryAction, string> = {
  processed: "Processed input",
  copied: "Copied output",
  downloaded: "Downloaded output",
  cleared: "Cleared workspace",
  sampled: "Loaded sample",
  swapped: "Swapped input and output",
};

export function ToolHistory({
  tool,
  enabled = !tool.sensitive,
}: ToolHistoryProps) {
  const storageKey = getToolHistoryStorageKey(tool.slug);
  const snapshot = useSyncExternalStore(
    subscribeToToolActivity,
    () => getStorageSnapshot(storageKey),
    () => emptySnapshot,
  );
  const entries = parseToolHistory(snapshot);

  useEffect(() => {
    recordRecentTool(tool.slug);
  }, [tool.slug]);

  if (!enabled) {
    return (
      <p className="text-sm leading-6 text-ink-muted">
        Activity history is off for this tool. Nothing you enter is stored.
      </p>
    );
  }

  if (entries.length === 0) return null;

  return (
    <section aria-labelledby="tool-history-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="content-title" id="tool-history-title">
            Activity on this device
          </h2>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Latest {TOOL_HISTORY_LIMIT} actions at most. Tool content is never
            stored.
          </p>
        </div>
        <ClearButton
          label="Clear history"
          onClear={() => clearToolHistory(tool.slug)}
        />
      </div>
      <ol
        aria-label="Recent activity"
        className="grouped-list mt-4 max-h-72 overflow-y-auto overscroll-contain"
      >
        {entries.map((entry, index) => (
          <li
            className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm"
            key={`${entry.timestamp}-${entry.action}-${index}`}
          >
            <span className="font-medium text-ink">
              {actionLabels[entry.action]}
            </span>
            <time
              className="shrink-0 text-ink-subtle"
              dateTime={entry.timestamp}
            >
              {new Intl.DateTimeFormat(undefined, {
                dateStyle: "medium",
                timeStyle: "short",
              }).format(new Date(entry.timestamp))}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
