import { getCollectionName } from "@/lib/catalog/registry";
import type { CategoryDefinition, ToolDefinition } from "@/lib/catalog/types";
import type { GuideDefinition } from "@/lib/guides/types";
import { getSiteUrl, siteConfig } from "@/lib/site";

import { staticPageSeo } from "./static-pages";

function absoluteUrl(path: string) {
  return new URL(path, getSiteUrl()).toString();
}

const organization = () => ({
  "@type": "Organization",
  "@id": `${absoluteUrl("/")}#organization`,
  name: siteConfig.name,
  url: absoluteUrl("/"),
  logo: absoluteUrl("/apple-icon"),
  sameAs: siteConfig.socialLinks.map((link) => link.href),
});

export function createWebsiteData() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization(),
      {
        "@type": "WebSite",
        "@id": `${absoluteUrl("/")}#website`,
        name: siteConfig.name,
        url: absoluteUrl("/"),
        description: staticPageSeo.home.description,
        inLanguage: "en",
        publisher: { "@id": `${absoluteUrl("/")}#organization` },
      },
    ],
  };
}

export function createFaqData(
  entries: readonly { readonly question: string; readonly answer: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: entries.map((entry) => ({
      "@type": "Question",
      name: entry.question,
      acceptedAnswer: { "@type": "Answer", text: entry.answer },
    })),
  };
}

/** Every tool, in the order the /tools page shows them. */
export function createToolDirectoryData(tools: readonly ToolDefinition[]) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "All tools",
    description: staticPageSeo.tools.description,
    url: absoluteUrl("/tools"),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: tools.length,
      itemListElement: tools.map((tool, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: tool.name,
        url: absoluteUrl(`/tools/${tool.slug}`),
      })),
    },
  };
}

export function createPageBreadcrumbData(name: string, path: string) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      { "@type": "ListItem", position: 2, name, item: absoluteUrl(path) },
    ],
  };
}

export function createToolApplicationData(tool: ToolDefinition) {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: tool.name,
    description: tool.shortDescription,
    url: absoluteUrl(`/tools/${tool.slug}`),
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any modern web browser",
    browserRequirements: "Requires JavaScript and a modern web browser",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    datePublished: tool.publishedAt,
    dateModified: tool.updatedAt,
  };
}

export function createToolBreadcrumbData(
  tool: ToolDefinition,
  category: CategoryDefinition,
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: category.name,
        item: absoluteUrl(`/categories/${category.slug}`),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: tool.name,
        item: absoluteUrl(`/tools/${tool.slug}`),
      },
    ],
  };
}

export function createToolFaqData(tool: ToolDefinition) {
  if (tool.faqs.length === 0) return undefined;

  return createFaqData(tool.faqs);
}

export function createCategoryCollectionData(
  category: CategoryDefinition,
  tools: readonly ToolDefinition[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: getCollectionName(category),
    description: category.description,
    url: absoluteUrl(`/categories/${category.slug}`),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: tools.length,
      itemListElement: tools.map((tool, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: tool.name,
        url: absoluteUrl(`/tools/${tool.slug}`),
      })),
    },
  };
}

export function createCategoryBreadcrumbData(category: CategoryDefinition) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: category.name,
        item: absoluteUrl(`/categories/${category.slug}`),
      },
    ],
  };
}

export function createGuideArticleData(guide: GuideDefinition) {
  const canonical = `/guides/${guide.slug}`;

  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: guide.title,
    description: guide.description,
    datePublished: guide.publishedAt,
    dateModified: guide.updatedAt,
    author: { "@type": "Organization", name: guide.byline },
    image: absoluteUrl("/opengraph-image"),
    publisher: organization(),
    mainEntityOfPage: absoluteUrl(canonical),
    url: absoluteUrl(canonical),
  };
}

export function createGuideBreadcrumbData(guide: GuideDefinition) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: absoluteUrl("/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Guides",
        item: absoluteUrl("/guides"),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: guide.title,
        item: absoluteUrl(`/guides/${guide.slug}`),
      },
    ],
  };
}
