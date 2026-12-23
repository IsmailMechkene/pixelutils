import Link from "next/link";

import { Icon } from "@/components/ui/icon";
import type { GuideDefinition } from "@/lib/guides/types";

/** Guide links as compact rows. */
export function GuideList({
  guides,
  className = "",
}: {
  guides: readonly GuideDefinition[];
  className?: string;
}) {
  return (
    <ul className={`grouped-list ${className}`}>
      {guides.map((guide) => (
        <li key={guide.slug}>
          <Link
            className="flex min-h-17 items-center gap-3 rounded-control px-5 py-3 -outline-offset-3 hover:bg-accent-soft"
            href={`/guides/${guide.slug}`}
            prefetch={false}
          >
            <span className="min-w-0 flex-1">
              <span className="block text-base leading-snug font-medium text-balance">
                {guide.title}
              </span>
              <span className="mt-1 block text-sm text-ink-muted">
                {guide.readingTime}
              </span>
            </span>
            <Icon
              className="size-5 shrink-0 text-ink-subtle"
              name="chevron-right"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
