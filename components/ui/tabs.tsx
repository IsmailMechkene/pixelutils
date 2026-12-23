"use client";

import { useId, useRef, useState, type ReactNode } from "react";

import {
  getNextSelectIndex,
  type SelectNavigationKey,
} from "@/lib/ui/select-navigation";

interface TabsProps {
  label: string;
  tabs: readonly { readonly label: string; readonly content: ReactNode }[];
}

const keys: Record<string, SelectNavigationKey> = {
  ArrowRight: "ArrowDown",
  ArrowLeft: "ArrowUp",
  Home: "Home",
  End: "End",
};

export function Tabs({ label, tabs }: TabsProps) {
  const id = useId();
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  return (
    <div>
      <div
        aria-label={label}
        className="grid auto-cols-fr grid-flow-col rounded-full bg-panel-muted p-1"
        ref={listRef}
        role="tablist"
      >
        {tabs.map((tab, index) => (
          <button
            aria-controls={`${id}-panel`}
            aria-selected={index === active}
            className="min-h-11 rounded-full text-sm font-medium text-ink-muted transition-colors aria-selected:bg-accent aria-selected:text-accent-ink"
            id={`${id}-tab-${index}`}
            key={tab.label}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              const key = keys[event.key];
              if (!key) return;
              event.preventDefault();
              const next = getNextSelectIndex(index, tabs.length, key);
              setActive(next);
              listRef.current
                ?.querySelectorAll<HTMLElement>('[role="tab"]')
                [next]?.focus();
            }}
            role="tab"
            tabIndex={index === active ? 0 : -1}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div
        aria-labelledby={`${id}-tab-${active}`}
        id={`${id}-panel`}
        role="tabpanel"
      >
        {tabs[active]?.content}
      </div>
    </div>
  );
}
