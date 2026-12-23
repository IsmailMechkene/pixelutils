import { AdSlot } from "@/components/ads/ad-slot";
import { StartCard } from "@/components/catalog/start-card";
import { CategoryCard, ToolCard } from "@/components/catalog/tool-card";
import { GuideCard } from "@/components/content/guide-card";
import { OverlayTrigger } from "@/components/layout/overlay-trigger";
import { JsonLd } from "@/components/seo/json-ld";
import { ArrowLink } from "@/components/ui/button";
import { Accordion } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icon";
import {
  featuredTools,
  getCategoryToolCounts,
  popularTools,
  publishedCategories,
  publishedTools,
} from "@/lib/catalog/registry";
import { homeFaq } from "@/lib/content/home-faq";
import { publishedGuides } from "@/lib/guides/registry";
import { createFaqData, createWebsiteData } from "@/lib/seo/structured-data";

const featuredToolCount = 8;
const homeGuideCount = 4;

export default function HomePage() {
  const categoryToolCounts = getCategoryToolCounts();
  const popularSlugs = new Set(popularTools.map((tool) => tool.slug));
  const moreTools = featuredTools
    .filter((tool) => !popularSlugs.has(tool.slug))
    .slice(0, featuredToolCount);
  const guides = publishedGuides
    .toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt))
    .slice(0, homeGuideCount);

  return (
    <div className="page-section grid gap-16 pt-2 sm:gap-24 lg:pt-4">
      <JsonLd data={createWebsiteData()} />
      <JsonLd data={createFaqData(homeFaq)} />

      <section className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="card flex flex-col justify-between gap-10 p-6 sm:p-10 lg:min-h-136">
          <div>
            <h1 className="hero-title">
              <span className="tone-muted">Free online tools</span> for files,
              text and code.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-7 text-ink-muted">
              No account and no uploads. Your work stays on your device.
            </p>
          </div>
          <OverlayTrigger
            className="pressable flex min-h-16 w-full items-center gap-4 rounded-full border border-field-line bg-canvas pr-2 pl-6 text-left text-lg text-ink-muted hover:border-ink"
            overlay="search"
            surface="homepage"
          >
            <span className="min-w-0 flex-1 truncate">
              Search {publishedTools.length} tools
            </span>
            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
              <Icon className="size-5" name="search" />
            </span>
          </OverlayTrigger>
        </div>
        <StartCard
          suggestions={popularTools.map(({ slug, name, icon }) => ({
            slug,
            name,
            icon,
          }))}
        />
      </section>

      <section aria-labelledby="categories-title" id="categories">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <h2 className="section-title" id="categories-title">
            <span className="tone-muted">Browse</span> by category
          </h2>
          <ArrowLink className="max-sm:hidden" href="/tools">
            See all {publishedTools.length} tools
          </ArrowLink>
        </div>
        <ul className="card-grid mt-6">
          {publishedCategories.map((category) => (
            <li key={category.slug}>
              <CategoryCard
                category={category}
                toolCount={categoryToolCounts[category.slug]}
              />
            </li>
          ))}
        </ul>
        <ArrowLink className="mt-3 w-full sm:hidden" href="/tools">
          See all {publishedTools.length} tools
        </ArrowLink>
      </section>

      <section aria-labelledby="featured-tools-title">
        <h2 className="section-title" id="featured-tools-title">
          <span className="tone-muted">Made for</span> everyday jobs
        </h2>
        <ul className="card-grid mt-6">
          {moreTools.map((tool) => (
            <li key={tool.slug}>
              <ToolCard tool={tool} />
            </li>
          ))}
        </ul>
      </section>

      <AdSlot placement="homepage-content" />

      <section className="gradient-card grid gap-10 p-6 sm:p-10 lg:grid-cols-[1.3fr_1fr] lg:items-end lg:p-14">
        <h2 className="hero-title text-mint-ink">
          Your files never leave your device.
        </h2>
        <div>
          <p className="text-lg leading-7">
            Other sites upload your files to work on them. Here the tool comes
            to you: it runs inside your browser, and nobody else sees what you
            open.
          </p>
          <ArrowLink className="mt-6" href="/privacy" tone="white">
            How privacy works
          </ArrowLink>
        </div>
      </section>

      <section aria-labelledby="guides-title">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="section-title" id="guides-title">
            <span className="tone-muted">Learn</span> how to do it
          </h2>
          <ArrowLink className="max-sm:hidden" href="/guides">
            All guides
          </ArrowLink>
        </div>
        <ul className="mt-6 grid gap-3 lg:grid-cols-2">
          {guides.map((guide) => (
            <li key={guide.slug}>
              <GuideCard guide={guide} />
            </li>
          ))}
        </ul>
        <ArrowLink className="mt-3 w-full sm:hidden" href="/guides">
          All guides
        </ArrowLink>
      </section>

      <section
        aria-labelledby="faq-title"
        className="grid gap-6 lg:grid-cols-[1fr_2fr]"
      >
        <h2 className="section-title" id="faq-title">
          <span className="tone-muted">Common</span> questions
        </h2>
        <Accordion
          items={homeFaq.map((entry) => ({
            title: entry.question,
            content: entry.answer,
          }))}
        />
      </section>
    </div>
  );
}
