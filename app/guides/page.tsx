import type { Metadata } from "next";

import { GuideCard } from "@/components/content/guide-card";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { createPageMetadata } from "@/lib/seo/metadata";
import { staticPageSeo } from "@/lib/seo/static-pages";
import { createPageBreadcrumbData } from "@/lib/seo/structured-data";
import { getSiteUrl } from "@/lib/site";
import { publishedGuides } from "@/lib/guides/registry";

export const metadata: Metadata = createPageMetadata(staticPageSeo.guides);

export default function GuidesPage() {
  return (
    <div className="page-section pt-2">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "PixelUtils guides",
          description: staticPageSeo.guides.description,
          url: new URL("/guides", getSiteUrl()).toString(),
          mainEntity: {
            "@type": "ItemList",
            numberOfItems: publishedGuides.length,
            itemListElement: publishedGuides.map((guide, index) => ({
              "@type": "ListItem",
              position: index + 1,
              name: guide.title,
              url: new URL(`/guides/${guide.slug}`, getSiteUrl()).toString(),
            })),
          },
        }}
      />
      <Breadcrumbs
        items={[{ href: "/", label: "Home" }, { label: "Guides" }]}
      />
      <JsonLd data={createPageBreadcrumbData("Guides", "/guides")} />
      <header className="mt-3 max-w-3xl">
        <h1 className="page-title">
          <span className="tone-muted">How-to guides</span> for PDFs, images and
          data files
        </h1>
        <p className="mt-4 text-lg leading-7 text-ink-muted">
          Short, practical instructions. Each one ends at a free tool that does
          the job in your browser.
        </p>
      </header>
      <ul className="mt-8 grid gap-3 lg:mt-10 lg:grid-cols-2">
        {publishedGuides.map((guide) => (
          <li key={guide.slug}>
            <GuideCard guide={guide} headingLevel="h2" />
          </li>
        ))}
      </ul>
    </div>
  );
}
