import type { ReactNode } from "react";

import { ToolList } from "@/components/catalog/tool-list";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { ArrowLink } from "@/components/ui/button";
import { ToolIcon } from "@/components/ui/catalog-icon";
import type { ToolDefinition } from "@/lib/catalog/types";
import type { GuideDefinition } from "@/lib/guides/types";

import { GuideList } from "./guide-list";
import { PageContents } from "./page-contents";

interface GuidePageLayoutProps {
  guide: GuideDefinition;
  primaryTool: ToolDefinition;
  relatedTools: readonly ToolDefinition[];
  relatedGuides: readonly GuideDefinition[];
  children: ReactNode;
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(new Date(date));
}

export function GuidePageLayout({
  guide,
  primaryTool,
  relatedTools,
  relatedGuides,
  children,
}: GuidePageLayoutProps) {
  return (
    <div className="page-section pt-2">
      <Breadcrumbs
        items={[
          { href: "/", label: "Home" },
          { href: "/guides", label: "Guides" },
          { label: guide.title },
        ]}
      />
      <article>
        <header className="mt-3 max-w-4xl">
          <h1 className="page-title">{guide.title}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-ink-muted">
            {guide.summary}
          </p>
          <p className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-sm text-ink-subtle">
            <span>By {guide.byline}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={guide.updatedAt}>
              Updated {formatDate(guide.updatedAt)}
            </time>
            <span aria-hidden="true">·</span>
            <span>{guide.readingTime}</span>
          </p>
          <ArrowLink
            className="mt-6 w-full sm:w-auto"
            href={`/tools/${primaryTool.slug}`}
          >
            Open {primaryTool.name}
          </ArrowLink>
        </header>

        <div className="mt-8 grid gap-8 lg:mt-12 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-12">
          <PageContents
            sections={guide.sections.map((section) => ({
              id: section.id,
              label: section.heading,
            }))}
          />
          <div className="min-w-0 max-w-3xl">
            <div className="grid grid-cols-[minmax(0,1fr)] gap-12">
              {children}
            </div>

            <section
              aria-labelledby="guide-tool-title"
              className="feature-card mt-14 p-6 sm:p-8"
            >
              <span className="grid size-13 place-items-center rounded-full bg-mint text-mint-ink">
                <ToolIcon className="size-6" name={primaryTool.icon} />
              </span>
              <h2
                className="content-title mt-10 text-feature-ink"
                id="guide-tool-title"
              >
                {primaryTool.name}
              </h2>
              <p className="mt-2 text-base leading-7 text-feature-muted">
                {primaryTool.shortDescription}
              </p>
              <ArrowLink
                className="mt-6 w-full sm:w-auto"
                href={`/tools/${primaryTool.slug}`}
                tone="white"
              >
                Open the tool
              </ArrowLink>
            </section>

            {relatedTools.length > 0 ? (
              <section aria-labelledby="related-tools-title" className="mt-12">
                <h2 className="content-title" id="related-tools-title">
                  Related tools
                </h2>
                <ToolList className="mt-4" tools={relatedTools} />
              </section>
            ) : null}

            {relatedGuides.length > 0 ? (
              <section aria-labelledby="related-guides-title" className="mt-12">
                <h2 className="content-title" id="related-guides-title">
                  Related guides
                </h2>
                <GuideList className="mt-4" guides={relatedGuides} />
              </section>
            ) : null}
          </div>
        </div>
      </article>
    </div>
  );
}
