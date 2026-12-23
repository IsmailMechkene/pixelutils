import Link from "next/link";

import { ToolRow } from "@/components/catalog/tool-row";
import type { ToolDefinition } from "@/lib/catalog/types";

interface RelatedToolsProps {
  tools: readonly ToolDefinition[];
}

export function RelatedTools({ tools }: RelatedToolsProps) {
  if (tools.length === 0) return null;

  return (
    <section aria-labelledby="related-tools-title">
      <h2 className="content-title mb-4" id="related-tools-title">
        Related tools
      </h2>
      <ul className="grouped-list">
        {tools.map((tool) => (
          <li data-related-tool-slug={tool.slug} key={tool.slug}>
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
    </section>
  );
}
