import Link from "next/link";

import { Icon } from "./icon";

interface BreadcrumbsProps {
  items: readonly { readonly href?: string; readonly label: string }[];
}

export function Breadcrumbs({ items }: BreadcrumbsProps) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-ink-subtle">
        {items.map((item, index) => (
          <li
            className={`flex items-center gap-1.5 ${item.href ? "shrink-0" : "min-w-0"}`}
            key={item.label}
          >
            {index > 0 ? (
              <Icon className="size-3.5 shrink-0" name="chevron-right" />
            ) : null}
            {item.href ? (
              <Link
                className="-mx-2.5 inline-flex min-h-11 items-center px-2.5 hover:text-ink hover:underline hover:underline-offset-4"
                href={item.href}
              >
                {item.label}
              </Link>
            ) : (
              <span aria-current="page" className="truncate">
                {item.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
