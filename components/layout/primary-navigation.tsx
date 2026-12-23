"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Dropdown } from "@/components/ui/dropdown";

interface CategoryLink {
  readonly name: string;
  readonly slug: string;
  readonly count: number;
}

const links = [
  { href: "/guides", label: "Guides" },
  { href: "/about", label: "About" },
] as const;

const linkClass =
  "pressable inline-flex min-h-11 items-center rounded-full px-4 text-sm font-medium hover:bg-panel-muted aria-[current=page]:bg-accent-soft";

export function PrimaryNavigation({
  categories,
}: {
  categories: readonly CategoryLink[];
}) {
  const pathname = usePathname() ?? "";
  const isCurrent = (href: string) =>
    pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined;

  return (
    <nav aria-label="Primary navigation" className="hidden lg:block">
      <ul className="flex items-center gap-1 rounded-full bg-panel p-1">
        <li>
          <Link
            aria-current={pathname === "/tools" ? "page" : undefined}
            className={linkClass}
            href="/tools"
          >
            All tools
          </Link>
        </li>
        <li>
          <Dropdown
            className="left-1/2 w-140 -translate-x-1/2"
            label="Categories"
          >
            {(close) => (
              <ul className="grid grid-cols-2 gap-1">
                {categories.map((category) => (
                  <li key={category.slug}>
                    <Link
                      aria-current={isCurrent(`/categories/${category.slug}`)}
                      className="flex min-h-11 items-center justify-between rounded-control px-4 text-sm font-medium hover:bg-panel-muted aria-[current=page]:bg-accent-soft"
                      href={`/categories/${category.slug}`}
                      onClick={close}
                    >
                      {category.name}
                      <span className="text-ink-subtle tabular-nums">
                        {category.count}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Dropdown>
        </li>
        {links.map((link) => (
          <li key={link.href}>
            <Link
              aria-current={isCurrent(link.href)}
              className={linkClass}
              href={link.href}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
