import Link from "next/link";

import type { ToolCardItem } from "@/lib/catalog/types";

import { ToolRow } from "./tool-row";

interface ToolListProps {
  tools: readonly Pick<
    ToolCardItem,
    "slug" | "name" | "shortDescription" | "icon"
  >[];
  className?: string;
}

/** Tool links as compact rows, for side columns and the end of a guide. */
export function ToolList({ tools, className = "" }: ToolListProps) {
  return (
    <ul className={`grouped-list ${className}`}>
      {tools.map((tool) => (
        <li key={tool.slug}>
          <Link
            className="flex min-h-17 items-center gap-3 rounded-control px-3 py-2.5 -outline-offset-3 hover:bg-accent-soft"
            href={`/tools/${tool.slug}`}
            prefetch={false}
          >
            <ToolRow
              description={tool.shortDescription}
              icon={tool.icon}
              name={tool.name}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
