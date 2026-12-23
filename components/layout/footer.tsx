import Link from "next/link";

import {
  getCollectionName,
  popularTools,
  publishedCategories,
} from "@/lib/catalog/registry";
import { siteConfig } from "@/lib/site";

import { Logo } from "./logo";

const siteLinks = [
  { href: "/tools", label: "All tools" },
  { href: "/guides", label: "Guides" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
] as const;

function LinkColumn({
  id,
  title,
  links,
  className = "",
}: {
  id: string;
  title: string;
  links: readonly { readonly href: string; readonly label: string }[];
  className?: string;
}) {
  return (
    <nav aria-labelledby={id}>
      <h2 className="text-sm text-feature-muted" id={id}>
        {title}
      </h2>
      <ul className={`mt-2 ${className}`}>
        {links.map((link) => (
          <li key={link.href}>
            <Link
              className="inline-flex min-h-11 min-w-11 items-center text-base font-medium hover:underline hover:underline-offset-4"
              href={link.href}
              prefetch={false}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Footer() {
  return (
    <footer className="page-section pt-16 pb-4 sm:pt-24 lg:pb-8">
      <div className="feature-card p-6 sm:p-10">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.3fr_1.4fr_1fr_0.7fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-base leading-7 text-feature-muted">
              Free tools that work on your device. No account and no uploads.
            </p>
          </div>
          <LinkColumn
            className="grid grid-cols-2 gap-x-6"
            id="footer-categories-title"
            links={publishedCategories.map((category) => ({
              href: `/categories/${category.slug}`,
              label: getCollectionName(category),
            }))}
            title="Categories"
          />
          <LinkColumn
            id="footer-popular-title"
            links={popularTools.map((tool) => ({
              href: `/tools/${tool.slug}`,
              label: tool.name,
            }))}
            title="Good to start with"
          />
          <LinkColumn
            id="footer-site-title"
            links={siteLinks}
            title="PixelUtils"
          />
        </div>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-feature-line pt-4">
          <p className="text-sm text-feature-muted">
            {"\u00a9"} {new Date().getFullYear()} PixelUtils
          </p>
          <ul aria-label="PixelUtils on social media" className="flex gap-x-6">
            {siteConfig.socialLinks.map((link) => (
              <li key={link.href}>
                <a
                  className="inline-flex min-h-11 min-w-11 items-center justify-center text-base font-medium hover:underline hover:underline-offset-4"
                  href={link.href}
                  rel="me"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
