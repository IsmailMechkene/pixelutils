"use client";

import Link from "next/link";

import { ToolIcon } from "@/components/ui/catalog-icon";
import { Icon } from "@/components/ui/icon";
import { useCatalogIndex } from "@/hooks/use-catalog-index";
import { useSavedTools } from "@/hooks/use-saved-tools";
import type { ToolCardItem } from "@/lib/catalog/types";

type StartTool = Pick<ToolCardItem, "slug" | "name" | "icon">;

const rowCount = 5;

/**
 * Shortcuts on the home page. First-time visitors see the suggestions, which
 * are also what the server renders. People who come back see their own tools
 * first. The number of rows never changes, so nothing on the page moves.
 */
export function StartCard({
  suggestions,
}: {
  suggestions: readonly StartTool[];
}) {
  const { favorites, recents } = useSavedTools();
  const saved = [...new Set([...favorites, ...recents])];
  const { index } = useCatalogIndex(saved.length > 0);
  const own = saved.flatMap(
    (slug): StartTool[] =>
      index?.tools.filter((tool) => tool.slug === slug) ?? [],
  );
  const ownSlugs = new Set(own.map((tool) => tool.slug));
  const tools = [
    ...own,
    ...suggestions.filter((tool) => !ownSlugs.has(tool.slug)),
  ].slice(0, rowCount);

  return (
    <section
      aria-labelledby="start-title"
      className="feature-card flex flex-col justify-between gap-6 p-5 sm:p-6"
    >
      <ul className="grid gap-2">
        {tools.map((tool, position) => (
          <li key={tool.slug}>
            <Link
              className={`pressable flex min-h-14 items-center gap-3 rounded-full pr-4 pl-1.5 text-base font-medium ${
                position === 0
                  ? "border border-mint bg-mint text-mint-ink"
                  : "border border-feature-line hover:border-mint"
              }`}
              href={`/tools/${tool.slug}`}
              prefetch={false}
            >
              <span
                className={`grid size-10 shrink-0 place-items-center rounded-full ${
                  position === 0 ? "bg-feature text-feature-ink" : "text-mint"
                }`}
              >
                <ToolIcon className="size-5" name={tool.icon} />
              </span>
              <span className="min-w-0 flex-1 truncate">{tool.name}</span>
              <Icon className="size-4 shrink-0" name="arrow-right" />
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="text-headline font-medium" id="start-title">
        <span className="text-feature-muted">
          {own.length > 0 ? "Back to" : "New here?"}
        </span>{" "}
        {own.length > 0 ? "your tools." : "Start with these."}
      </h2>
    </section>
  );
}
