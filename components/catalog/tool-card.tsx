import Link from "next/link";

import { CategoryIcon, ToolIcon } from "@/components/ui/catalog-icon";
import { Icon } from "@/components/ui/icon";
import type { CategoryDefinition, ToolCardItem } from "@/lib/catalog/types";

// A row on phones, a card from 40rem up. Both sit in a .card-grid list.
const linkClass =
  "pressable group flex min-h-18 items-center gap-4 px-4 py-3 sm:flex-col sm:items-stretch sm:gap-0 sm:p-5 sm:hover:bg-accent-soft";
const iconClass =
  "grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft sm:size-12 sm:group-hover:bg-panel";

function Arrow() {
  return (
    <span className="grid shrink-0 place-items-center text-ink-subtle sm:absolute sm:top-5 sm:right-5 sm:size-10 sm:rounded-full sm:bg-canvas sm:text-ink">
      <Icon className="size-5 sm:size-4" name="chevron-right" />
    </span>
  );
}

export function ToolCard({ tool }: { tool: ToolCardItem }) {
  return (
    <Link
      className={`${linkClass} relative`}
      href={`/tools/${tool.slug}`}
      prefetch={false}
    >
      <span className={iconClass}>
        <ToolIcon className="size-5" name={tool.icon} />
      </span>
      <span className="min-w-0 flex-1 sm:mt-10">
        <h3 className="text-base leading-snug font-medium sm:text-xl sm:tracking-tight">
          {tool.name}
        </h3>
        <span className="mt-0.5 line-clamp-2 text-sm leading-5 text-ink-muted sm:mt-2 sm:line-clamp-none sm:leading-6">
          {tool.shortDescription}
        </span>
      </span>
      <Arrow />
    </Link>
  );
}

interface CategoryCardProps {
  category: CategoryDefinition;
  toolCount: number;
}

export function CategoryCard({ category, toolCount }: CategoryCardProps) {
  return (
    <Link
      className={`${linkClass} relative`}
      href={`/categories/${category.slug}`}
      prefetch={false}
    >
      <span className={iconClass}>
        <CategoryIcon className="size-5" name={category.icon} />
      </span>
      <span className="min-w-0 flex-1 sm:mt-10">
        <h3 className="text-base leading-snug font-medium sm:text-xl sm:tracking-tight">
          {category.name}
        </h3>
        <span className="mt-0.5 block text-sm text-ink-muted sm:mt-2 sm:leading-6">
          <span className="hidden sm:inline">{category.shortDescription} </span>
          <span className="tabular-nums sm:mt-3 sm:block sm:font-medium sm:text-ink">
            {toolCount} {toolCount === 1 ? "tool" : "tools"}
          </span>
        </span>
      </span>
      <Arrow />
    </Link>
  );
}
