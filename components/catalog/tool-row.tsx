import type { ReactNode } from "react";

import { Icon } from "@/components/ui/icon";
import { ToolIcon } from "@/components/ui/catalog-icon";
import type { ToolIconId } from "@/lib/icons/types";

interface ToolRowProps {
  icon: ToolIconId;
  name: string;
  description?: string;
  trailing?: ReactNode;
}

/** The inside of a tool link wherever tools appear as rows. */
export function ToolRow({ icon, name, description, trailing }: ToolRowProps) {
  return (
    <>
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft">
        <ToolIcon className="size-5" name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-snug font-medium">{name}</span>
        {description ? (
          <span className="mt-0.5 line-clamp-2 text-sm text-ink-muted">
            {description}
          </span>
        ) : null}
      </span>
      {trailing ?? (
        <Icon
          className="size-5 shrink-0 text-ink-subtle"
          name="chevron-right"
        />
      )}
    </>
  );
}
