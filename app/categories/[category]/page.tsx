import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdSlot } from "@/components/ads/ad-slot";
import { ToolCard } from "@/components/catalog/tool-card";
import { CatalogSidebar } from "@/components/catalog/catalog-sidebar";
import { GuideCard } from "@/components/content/guide-card";
import { JsonLd } from "@/components/seo/json-ld";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { buttonClass } from "@/components/ui/button";
import {
  findCategory,
  getCollectionName,
  getCollectionPhrase,
  getPopularTasksForCategory,
  getToolsForCategory,
  publishedCategories,
} from "@/lib/catalog/registry";
import { getGuidesForCategory } from "@/lib/guides/registry";
import { createCategoryMetadata } from "@/lib/seo/metadata";
import {
  createCategoryBreadcrumbData,
  createCategoryCollectionData,
} from "@/lib/seo/structured-data";

interface CategoryPageProps {
  params: Promise<{ category: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return publishedCategories.map((category) => ({ category: category.slug }));
}

export async function generateMetadata({
  params,
}: CategoryPageProps): Promise<Metadata> {
  const { category: categorySlug } = await params;
  const category = findCategory(categorySlug);

  if (!category || getToolsForCategory(category.slug).length === 0) return {};

  return createCategoryMetadata(category);
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { category: categorySlug } = await params;
  const category = findCategory(categorySlug);
  if (!category) notFound();

  const tools = getToolsForCategory(category.slug);
  const popularTasks = getPopularTasksForCategory(category.slug);
  const relatedGuides = getGuidesForCategory(category.slug);
  if (tools.length === 0) notFound();

  const name = getCollectionName(category);

  return (
    <div className="page-section pt-2">
      <JsonLd data={createCategoryCollectionData(category, tools)} />
      <JsonLd data={createCategoryBreadcrumbData(category)} />
      <Breadcrumbs
        items={[{ href: "/", label: "Home" }, { label: category.name }]}
      />
      <header className="mt-3 max-w-3xl">
        <h1 className="page-title">
          <span className="tone-muted">Free</span>{" "}
          {getCollectionPhrase(category)}
        </h1>
        <p className="mt-4 text-lg leading-7 text-ink-muted">
          {category.description}
        </p>
      </header>

      <div className="mt-5 grid gap-6 lg:mt-10 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <CatalogSidebar currentCategory={category.slug} />
        <div className="grid min-w-0 gap-14">
          <section aria-labelledby="category-tools-title">
            <h2 className="sr-only" id="category-tools-title">
              {name}
            </h2>
            <ul className="card-grid">
              {tools.map((tool) => (
                <li key={tool.slug}>
                  <ToolCard tool={tool} />
                </li>
              ))}
            </ul>
          </section>

          <section
            aria-labelledby="category-guide-title"
            className="feature-card grid gap-6 p-6 sm:p-10"
          >
            <h2
              className="content-title text-feature-ink"
              id="category-guide-title"
            >
              Which tool do you need?
            </h2>
            <p className="max-w-2xl text-lg leading-8 text-feature-muted">
              {category.selectionGuide}
            </p>
            {popularTasks.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {popularTasks.map((tool) => (
                  <li key={tool.slug}>
                    <Link
                      className={buttonClass("mint")}
                      href={`/tools/${tool.slug}`}
                      prefetch={false}
                    >
                      {tool.name}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          {relatedGuides.length > 0 ? (
            <section aria-labelledby="category-guides-title">
              <h2 className="content-title" id="category-guides-title">
                {category.name} guides
              </h2>
              <ul className="mt-4 grid gap-3 xl:grid-cols-2">
                {relatedGuides.map((guide) => (
                  <li key={guide.slug}>
                    <GuideCard guide={guide} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <AdSlot placement="category-content" />
        </div>
      </div>
    </div>
  );
}
