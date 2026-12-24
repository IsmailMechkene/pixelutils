"use client";

import { useDeferredValue, useMemo, useState } from "react";

import { ActionButton } from "@/components/tool-shell/action-button";
import { TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icon";

import type { ListedMessage } from "./export";

const pageSize = 100;

export function formatTime(time: number | undefined) {
  return time === undefined
    ? "No date"
    : new Intl.DateTimeFormat("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(time);
}

export const getRowId = ({ entry }: ListedMessage) =>
  `olm-message-${entry.headerOffset}`;

interface MessageListProps {
  messages: readonly ListedMessage[];
  /** Shown per email when the list holds more than one folder. */
  showFolder: boolean;
  onOpen: (message: ListedMessage) => void;
}

/** Shows a part of the list at a time, so that huge folders stay quick. */
export function MessageList({
  messages,
  showFolder,
  onOpen,
}: MessageListProps) {
  const [query, setQuery] = useState("");
  const [visible, setVisible] = useState(pageSize);
  const search = useDeferredValue(query).trim().toLocaleLowerCase();
  const matches = useMemo(() => {
    if (!search) return messages;
    const words = search.split(/\s+/);
    return messages.filter(({ from, subject }) => {
      const text = `${from} ${subject}`.toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [messages, search]);
  const shown = matches.slice(0, visible);

  return (
    <div>
      <TextField
        label="Search by sender or subject"
        onChange={(value) => {
          setQuery(value);
          setVisible(pageSize);
        }}
        type="search"
        value={query}
      />
      <p className="mt-2 text-sm text-ink-muted" role="status">
        {matches.length.toLocaleString("en")}{" "}
        {matches.length === 1 ? "email" : "emails"}
        {search ? " found" : ""}
      </p>
      <ul className="mt-3 grid gap-2">
        {shown.map((message) => (
          <li key={message.entry.headerOffset}>
            <button
              className="pressable block w-full rounded-control bg-canvas p-3 pl-4 text-left hover:bg-panel-muted"
              id={getRowId(message)}
              onClick={() => onOpen(message)}
              type="button"
            >
              <span className="block text-base font-medium wrap-anywhere">
                {message.subject || "No subject"}
              </span>
              <span className="mt-0.5 block text-sm wrap-anywhere text-ink-muted">
                {[
                  message.from || "No sender",
                  formatTime(message.date),
                  message.hasAttachments && "Has attachments",
                  showFolder && message.folder.name,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {matches.length === 0 ? (
        <p className="mt-3 flex items-center gap-2 text-sm text-ink-muted">
          <Icon className="size-4 shrink-0" name="search" />
          Try fewer words, or choose another folder.
        </p>
      ) : null}
      {matches.length > visible ? (
        <div className="mt-3">
          <ActionButton onClick={() => setVisible(visible + pageSize)}>
            Show {Math.min(pageSize, matches.length - visible)} more
          </ActionButton>
        </div>
      ) : null}
    </div>
  );
}
