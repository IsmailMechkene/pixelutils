import Link from "next/link";

import { CategoryIcon } from "@/components/ui/catalog-icon";
import {
  getCategoryToolCounts,
  publishedCategories,
} from "@/lib/catalog/registry";
import type { CategorySlug } from "@/lib/catalog/types";

interface CatalogSidebarProps {
  /** Links jump within the /tools page instead of opening a category. */
  onPage?: boolean;
  currentCategory?: CategorySlug;
}

/** A row of chips on phones, a sticky list beside the tools on desktops. */
export function CatalogSidebar({
  currentCategory,
  onPage = false,
}: CatalogSidebarProps) {
  const counts = getCategoryToolCounts();
  const ordered = currentCategory
    ? publishedCategories.toSorted(
        (left, right) =>
          Number(right.slug === currentCategory) -
          Number(left.slug === currentCategory),
      )
    : publishedCategories;

  return (
    <nav
      aria-label="Tool categories"
      className="-mx-4 min-w-0 sm:-mx-6 lg:sticky lg:top-24 lg:mx-0 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto lg:rounded-card lg:bg-panel lg:p-2"
    >
      <ul className="scroll-row px-4 py-1 sm:px-6 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:p-0">
        {ordered.map((category) => (
          <li className="shrink-0" key={category.slug}>
            <Link
              aria-current={
                currentCategory === category.slug ? "page" : undefined
              }
              className="pressable flex min-h-11 items-center gap-2.5 rounded-full bg-panel px-4 text-sm font-medium hover:bg-panel-muted aria-[current=page]:bg-accent aria-[current=page]:text-accent-ink lg:gap-3 lg:px-3.5"
              href={
                onPage ? `#${category.slug}` : `/categories/${category.slug}`
              }
              prefetch={false}
            >
              <CategoryIcon className="size-4 shrink-0" name={category.icon} />
              <span className="flex-1 whitespace-nowrap">{category.name}</span>
              <span className="tabular-nums opacity-75">
                {counts[category.slug]}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
