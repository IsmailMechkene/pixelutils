import type { Metadata } from "next";
import Link from "next/link";

import { CatalogSidebar } from "@/components/catalog/catalog-sidebar";
import { ToolCard } from "@/components/catalog/tool-card";
import { OverlayTrigger } from "@/components/layout/overlay-trigger";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Icon } from "@/components/ui/icon";
import {
  getCollectionName,
  getToolsForCategory,
  publishedCategories,
} from "@/lib/catalog/registry";
import { createPageMetadata } from "@/lib/seo/metadata";
import { staticPageSeo } from "@/lib/seo/static-pages";
import {
  createPageBreadcrumbData,
  createToolDirectoryData,
} from "@/lib/seo/structured-data";

export const metadata: Metadata = createPageMetadata(staticPageSeo.tools);

export default function ToolsPage() {
  const groups = publishedCategories.map((category) => ({
    category,
    tools: getToolsForCategory(category.slug),
  }));
  const tools = groups.flatMap((group) => group.tools);

  return (
    <div className="page-section pt-2">
      <JsonLd data={createToolDirectoryData(tools)} />
      <JsonLd data={createPageBreadcrumbData("All tools", "/tools")} />
      <Breadcrumbs
        items={[{ href: "/", label: "Home" }, { label: "All tools" }]}
      />
      <h1 className="page-title mt-3">
        <span className="tone-muted">All {tools.length}</span> free online tools
      </h1>
      <OverlayTrigger
        className="pressable mt-5 flex min-h-13 w-full items-center gap-3 rounded-full bg-panel px-5 text-left text-base text-ink-muted lg:hidden"
        overlay="search"
      >
        <Icon className="size-5" name="search" />
        Search tools
      </OverlayTrigger>

      <div className="mt-4 grid gap-6 lg:mt-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <CatalogSidebar onPage />
        <div className="grid min-w-0 gap-12">
          {groups.map(({ category, tools: categoryTools }) => (
            <section
              aria-labelledby={`${category.slug}-title`}
              id={category.slug}
              key={category.slug}
            >
              <h2 className="content-title" id={`${category.slug}-title`}>
                <Link
                  className="inline-flex min-h-11 items-center gap-2 hover:underline hover:underline-offset-4"
                  href={`/categories/${category.slug}`}
                  prefetch={false}
                >
                  {getCollectionName(category)}
                  <Icon className="size-5" name="chevron-right" />
                </Link>
              </h2>
              <ul className="card-grid mt-3">
                {categoryTools.map((tool) => (
                  <li key={tool.slug}>
                    <ToolCard tool={tool} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
