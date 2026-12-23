import type { Metadata } from "next";

import type { CategoryDefinition, ToolDefinition } from "@/lib/catalog/types";
import type { GuideDefinition } from "@/lib/guides/types";
import { siteConfig } from "@/lib/site";

interface PageMetadataInput {
  title: string;
  description: string;
  canonical: `/${string}` | "/";
}

export function createPageMetadata({
  title,
  description,
  canonical,
}: PageMetadataInput): Metadata {
  const socialImage = {
    url: "/opengraph-image",
    width: 1200,
    height: 630,
    alt: `${title} — PixelUtils`,
  };

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: "website",
      title,
      description,
      url: canonical,
      images: [socialImage],
    },
    twitter: {
      card: "summary_large_image",
      site: siteConfig.xHandle,
      title,
      description,
      images: [socialImage.url],
    },
  };
}

export function createToolMetadata(tool: ToolDefinition): Metadata {
  const canonical = `/tools/${tool.slug}` as const;

  return createPageMetadata({
    title: tool.seo.title,
    description: tool.seo.description,
    canonical,
  });
}

export function createCategoryMetadata(category: CategoryDefinition): Metadata {
  const canonical = `/categories/${category.slug}` as const;

  return createPageMetadata({
    title: category.seo.title,
    description: category.seo.description,
    canonical,
  });
}

export function createGuideMetadata(guide: GuideDefinition): Metadata {
  const canonical = `/guides/${guide.slug}` as const;

  return createPageMetadata({
    title: guide.title,
    description: guide.description,
    canonical,
  });
}
