import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GuidePageLayout } from "@/components/content/guide-page-layout";
import { StepList } from "@/components/content/step-list";
import { JsonLd } from "@/components/seo/json-ld";
import { findTool } from "@/lib/catalog/registry";
import type { ToolDefinition } from "@/lib/catalog/types";
import {
  findGuide,
  getRelatedGuides,
  publishedGuides,
} from "@/lib/guides/registry";
import { createGuideMetadata } from "@/lib/seo/metadata";
import {
  createGuideArticleData,
  createGuideBreadcrumbData,
} from "@/lib/seo/structured-data";

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

/** Guide text marks code with backticks: "the `name` column". */
function renderInlineCode(text: string) {
  return text.split("`").map((part, index) =>
    index % 2 === 1 ? (
      <code className="font-mono text-ink" key={index}>
        {part}
      </code>
    ) : (
      part
    ),
  );
}

export function generateStaticParams() {
  return publishedGuides.map((guide) => ({ slug: guide.slug }));
}

export async function generateMetadata({
  params,
}: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const guide = findGuide(slug);
  return guide ? createGuideMetadata(guide) : {};
}

export default async function GuidePage({ params }: GuidePageProps) {
  const { slug } = await params;
  const guide = findGuide(slug);
  if (!guide) notFound();

  const primaryTool = findTool(guide.primaryToolSlug);
  if (!primaryTool) notFound();

  const relatedTools = guide.relatedToolSlugs.reduce<ToolDefinition[]>(
    (tools, toolSlug) => {
      const tool = findTool(toolSlug);
      if (tool) tools.push(tool);
      return tools;
    },
    [],
  );

  return (
    <>
      <JsonLd data={createGuideArticleData(guide)} />
      <JsonLd data={createGuideBreadcrumbData(guide)} />
      <GuidePageLayout
        guide={guide}
        primaryTool={primaryTool}
        relatedGuides={getRelatedGuides(guide)}
        relatedTools={relatedTools}
      >
        {guide.sections.map((section) => (
          <section id={section.id} key={section.id}>
            <h2 className="content-title">{section.heading}</h2>
            <div className="prose-flow mt-3 grid gap-4">
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph}>{renderInlineCode(paragraph)}</p>
              ))}
            </div>
            {section.steps ? (
              <StepList className="mt-5" steps={section.steps} />
            ) : null}
            {section.codeExample ? (
              <figure className="card mt-5 overflow-hidden">
                <figcaption className="flex items-center justify-between gap-4 px-5 pt-4 text-sm text-ink-muted">
                  <span className="font-medium">
                    {section.codeExample.label}
                  </span>
                  <span>{section.codeExample.language}</span>
                </figcaption>
                <pre className="p-5 font-mono text-sm leading-6 break-words whitespace-pre-wrap">
                  <code>{section.codeExample.value}</code>
                </pre>
              </figure>
            ) : null}
          </section>
        ))}
      </GuidePageLayout>
    </>
  );
}
