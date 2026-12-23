import type { ReactNode } from "react";

import type { ActionIconId } from "@/lib/icons/types";

import { Icon } from "./icon";

interface EmptyStateProps {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ActionIconId;
}

export function EmptyState({
  title,
  description,
  action,
  icon = "search",
}: EmptyStateProps) {
  return (
    <div className="px-4 py-10 text-center">
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-accent-soft">
        <Icon className="size-6" name={icon} />
      </span>
      <p className="mt-4 text-base font-medium">{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-ink-muted">
        {description}
      </p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
