import type { ReactNode } from "react";

import { Icon } from "./icon";

export interface AccordionItem {
  readonly title: string;
  readonly content: ReactNode;
}

/**
 * Questions and answers. Native details elements keep every answer in the HTML,
 * where search engines and in-page search can read it.
 */
export function Accordion({ items }: { items: readonly AccordionItem[] }) {
  return (
    <div className="grouped-list">
      {items.map((item) => (
        <details className="group" key={item.title}>
          <summary className="flex min-h-15 list-none items-center justify-between gap-4 rounded-control px-5 py-4 text-base font-medium -outline-offset-3 marker:content-none [&::-webkit-details-marker]:hidden">
            {item.title}
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-panel-muted transition-transform group-open:rotate-180">
              <Icon className="size-4" name="chevron-down" />
            </span>
          </summary>
          <div className="px-5 pb-5 text-base leading-7 text-ink-muted sm:pr-16">
            {item.content}
          </div>
        </details>
      ))}
    </div>
  );
}

interface ProgressProps {
  label: string;
  value: number;
  max?: number;
}

export function Progress({ label, value, max = 100 }: ProgressProps) {
  const percent = Math.round(Math.min(1, Math.max(0, value / max)) * 100);
  return (
    <div className="mt-4">
      <div className="flex justify-between gap-3 text-sm text-ink-muted">
        <span>{label}</span>
        <span className="tabular-nums">{percent}%</span>
      </div>
      <div
        aria-label={label}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent}
        className="mt-2 h-2.5 overflow-hidden rounded-full bg-line-strong"
        role="progressbar"
      >
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
