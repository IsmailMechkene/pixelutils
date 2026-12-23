import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdSlot } from "@/components/ads/ad-slot";
import { GuideList } from "@/components/content/guide-list";
import { JsonLd } from "@/components/seo/json-ld";
import { RelatedTools } from "@/components/tool-shell/related-tools";
import { ToolExamples } from "@/components/tool-shell/tool-examples";
import { ToolFAQ } from "@/components/tool-shell/tool-faq";
import { ToolHistory } from "@/components/tool-shell/tool-history";
import { ToolInstructions } from "@/components/tool-shell/tool-instructions";
import { ToolPageLayout } from "@/components/tool-shell/tool-page-layout";
import { ToolWorkspaceRenderer } from "@/components/tool-shell/tool-workspace-renderer";
import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import {
  findCategory,
  findTool,
  getCategorySiblings,
  getCollectionPhrase,
  getRelatedTools,
  publishedTools,
} from "@/lib/catalog/registry";
import { getGuidesForTool } from "@/lib/guides/registry";
import { createToolMetadata } from "@/lib/seo/metadata";
import {
  createToolApplicationData,
  createToolBreadcrumbData,
  createToolFaqData,
} from "@/lib/seo/structured-data";

interface ToolPageProps {
  params: Promise<{ slug: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return publishedTools.map((tool) => ({ slug: tool.slug }));
}

export async function generateMetadata({
  params,
}: ToolPageProps): Promise<Metadata> {
  const { slug } = await params;
  const tool = findTool(slug);
  return tool ? createToolMetadata(tool) : {};
}

export default async function ToolPage({ params }: ToolPageProps) {
  const { slug } = await params;
  const tool = findTool(slug);
  if (!tool) notFound();

  const category = findCategory(tool.category);
  if (!category) notFound();

  const relatedTools = getRelatedTools(tool);
  const relatedGuides = getGuidesForTool(tool.slug);
  const siblings = getCategorySiblings(tool);
  const collection = getCollectionPhrase(category);
  const faqData = createToolFaqData(tool);

  return (
    <>
      <JsonLd data={createToolApplicationData(tool)} />
      <JsonLd data={createToolBreadcrumbData(tool, category)} />
      {faqData ? <JsonLd data={faqData} /> : null}
      <ToolPageLayout
        aside={
          <>
            <RelatedTools tools={relatedTools} />
            {siblings.length > 0 ? (
              <section aria-labelledby="more-tools-title">
                <h2 className="content-title mb-4" id="more-tools-title">
                  More {collection}
                </h2>
                <ul className="flex flex-wrap gap-2">
                  {siblings.map((sibling) => (
                    <li key={sibling.slug}>
                      <Link
                        className={buttonClass("panel")}
                        href={`/tools/${sibling.slug}`}
                        prefetch={false}
                      >
                        {sibling.name}
                      </Link>
                    </li>
                  ))}
                  <li>
                    <Link
                      className={buttonClass("mint")}
                      href={`/categories/${category.slug}`}
                      prefetch={false}
                    >
                      All {collection}
                      <Icon className="size-4" name="arrow-right" />
                    </Link>
                  </li>
                </ul>
              </section>
            ) : null}
            {relatedGuides.length > 0 ? (
              <section aria-labelledby="related-guides-title">
                <h2 className="content-title mb-4" id="related-guides-title">
                  Guides
                </h2>
                <GuideList guides={relatedGuides} />
              </section>
            ) : null}
          </>
        }
        category={category}
        tool={tool}
        workspace={
          <ToolWorkspaceRenderer category={tool.category} slug={tool.slug} />
        }
      >
        <section aria-labelledby="tool-about-title">
          <h2 className="content-title" id="tool-about-title">
            About {tool.name}
          </h2>
          <p className="prose-flow mt-4">{tool.longDescription}</p>
        </section>
        <ToolInstructions steps={tool.usageSteps} toolName={tool.name} />
        <ToolExamples examples={tool.examples} />
        <ToolFAQ entries={tool.faqs} />
        <ToolHistory tool={tool} />
        <AdSlot placement="tool-after-content" />
      </ToolPageLayout>
    </>
  );
}
