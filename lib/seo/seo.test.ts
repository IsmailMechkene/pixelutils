import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { CategoryDefinition, ToolDefinition } from "@/lib/catalog/types";
import type { GuideDefinition } from "@/lib/guides/types";
import { JsonLd } from "@/components/seo/json-ld";
import {
  getCategorySiblings,
  publishedCategories,
  publishedTools,
} from "@/lib/catalog/registry";
import { homeFaq } from "@/lib/content/home-faq";
import { publishedGuides } from "@/lib/guides/registry";

import {
  createCategoryMetadata,
  createGuideMetadata,
  createPageMetadata,
  createToolMetadata,
} from "./metadata";
import {
  createCategoryBreadcrumbData,
  createCategoryCollectionData,
  createGuideArticleData,
  createGuideBreadcrumbData,
  createToolApplicationData,
  createToolBreadcrumbData,
  createFaqData,
  createToolFaqData,
  createWebsiteData,
} from "./structured-data";
import { createSitemapEntries } from "./sitemap";
import { staticPageSeo } from "./static-pages";
import { isValidCanonicalPath, validateSeoCatalog } from "./validation";

const category: CategoryDefinition = {
  slug: "developer",
  name: "Developer",
  shortDescription: "Developer tools.",
  description: "Tools for developer workflows.",
  selectionGuide: "Choose the tool that matches the developer task.",
  seo: {
    title: "Developer Tools",
    description: "Tools for developer workflows.",
  },
  icon: "code-2",
  order: 1,
};

const tool: ToolDefinition = {
  slug: "json-formatter",
  name: "JSON Formatter",
  shortDescription: "Format JSON locally.",
  longDescription: "Format and validate JSON without uploading it.",
  category: "developer",
  keywords: ["json"],
  aliases: ["json beautifier"],
  icon: "braces",
  relatedTools: [],
  featured: true,
  searchWeight: 100,
  privacyNote: "Your JSON stays in this browser.",
  browserProcessing: true,
  sensitive: false,
  inputType: "structured-data",
  outputType: "structured-data",
  faqs: [{ question: "Is it local?", answer: "Yes." }],
  usageSteps: ["Paste JSON."],
  examples: [{ name: "Object", input: "{}", output: "{}" }],
  publishedAt: "2026-08-07",
  updatedAt: "2026-08-07",
  seo: {
    title: "JSON Formatter and Validator",
    description: "Format and validate JSON in your browser.",
  },
  status: "published",
};

const guide: GuideDefinition = {
  slug: "format-json-safely",
  title: "How to format JSON safely",
  description: "Learn how to format valid JSON safely in your browser.",
  summary: "A practical JSON formatting guide.",
  category: "Developer guide",
  readingTime: "3 min read",
  byline: "PixelUtils editorial team",
  publishedAt: "2026-08-09",
  updatedAt: "2026-08-09",
  primaryToolSlug: "json-formatter",
  relatedToolSlugs: ["json-minifier"],
  relatedGuideSlugs: [],
  sections: [
    {
      id: "format",
      heading: "Format JSON",
      paragraphs: ["Format valid JSON before you review it."],
    },
  ],
};

describe("SEO metadata", () => {
  it("keeps the complete production SEO catalog valid", () => {
    expect(
      validateSeoCatalog(publishedTools, publishedCategories, publishedGuides),
    ).toEqual([]);
  });

  it("keeps canonical, Open Graph, and Twitter metadata aligned", () => {
    const metadata = createPageMetadata({
      title: "Privacy",
      description: "PixelUtils privacy information.",
      canonical: "/privacy",
    });

    expect(metadata.alternates).toEqual({ canonical: "/privacy" });
    expect(metadata.openGraph).toMatchObject({
      title: "Privacy",
      description: "PixelUtils privacy information.",
      url: "/privacy",
    });
    expect(metadata.twitter).toMatchObject({
      card: "summary_large_image",
      site: "@PixelUtils",
      title: "Privacy",
      description: "PixelUtils privacy information.",
      images: ["/opengraph-image"],
    });
    expect(metadata.openGraph).toMatchObject({
      images: [expect.objectContaining({ url: "/opengraph-image" })],
    });
  });

  it("names the official social profiles in the Organization data", () => {
    const organization = createWebsiteData()["@graph"][0];

    expect(organization).toMatchObject({
      "@type": "Organization",
      sameAs: [
        "https://www.instagram.com/pixelutils/",
        "https://www.facebook.com/profile.php?id=61597592297223",
        "https://x.com/PixelUtils",
      ],
    });
  });

  it("uses the canonical tool path consistently", () => {
    expect(createToolMetadata(tool).alternates).toEqual({
      canonical: "/tools/json-formatter",
    });
  });

  it("uses a canonical category path consistently", () => {
    expect(createCategoryMetadata(category).alternates).toEqual({
      canonical: "/categories/developer",
    });
  });

  it("uses a canonical guide path consistently", () => {
    expect(createGuideMetadata(guide).alternates).toEqual({
      canonical: "/guides/format-json-safely",
    });
  });

  it("rejects collisions with static page metadata", () => {
    const conflictingTool = {
      ...tool,
      seo: { ...tool.seo, title: " Privacy policy " },
    };

    expect(validateSeoCatalog([conflictingTool], [category])).toEqual(
      expect.arrayContaining([expect.stringMatching(/Duplicate SEO title/)]),
    );
  });

  it("rejects missing metadata and missing category pages", () => {
    const incompleteTool = {
      ...tool,
      seo: { title: "", description: "" },
    };

    expect(validateSeoCatalog([incompleteTool], [])).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Missing SEO title/),
        expect.stringMatching(/Missing SEO description/),
        expect.stringMatching(/no indexable category page/),
      ]),
    );
  });

  it("rejects empty category pages and duplicate canonical routes", () => {
    const duplicateRoute = {
      ...tool,
      name: "Second formatter",
      seo: {
        title: "Second formatter title",
        description: "A distinct description for the duplicate route fixture.",
      },
    };
    const issues = validateSeoCatalog([tool, duplicateRoute], [category]);

    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/Duplicate canonical path/),
      ]),
    );
    expect(validateSeoCatalog([], [category])).toEqual(
      expect.arrayContaining([expect.stringMatching(/has no published tools/)]),
    );
  });

  it("accepts only normalized, query-free canonical paths", () => {
    expect(isValidCanonicalPath("/")).toBe(true);
    expect(isValidCanonicalPath("/tools/json-formatter")).toBe(true);
    expect(isValidCanonicalPath("/tools/json-formatter?view=compact")).toBe(
      false,
    );
    expect(isValidCanonicalPath("//example.com/tools/json")).toBe(false);
    expect(isValidCanonicalPath("/tools/json-formatter/")).toBe(false);
    expect(isValidCanonicalPath("/Tools/JSON")).toBe(false);
  });
});

describe("structured data", () => {
  it("cannot terminate its script element through registry content", () => {
    const html = renderToStaticMarkup(
      createElement(JsonLd, {
        data: { name: "</script><script>alert(1)</script>" },
      }),
    );

    expect(html).not.toContain("</script><script>");
    expect(html).toContain("\\u003c/script>");
  });

  it("matches visible tool and FAQ content", () => {
    expect(createToolApplicationData(tool)).toMatchObject({
      name: tool.name,
      description: tool.shortDescription,
      datePublished: tool.publishedAt,
      dateModified: tool.updatedAt,
    });
    expect(createToolFaqData(tool)?.mainEntity).toEqual([
      {
        "@type": "Question",
        name: "Is it local?",
        acceptedAnswer: { "@type": "Answer", text: "Yes." },
      },
    ]);
  });

  it("keeps visible and structured breadcrumbs aligned", () => {
    const toolBreadcrumb = createToolBreadcrumbData(tool, category);
    const categoryBreadcrumb = createCategoryBreadcrumbData(category);

    expect(toolBreadcrumb.itemListElement.map((item) => item.name)).toEqual([
      "Home",
      "Developer",
      "JSON Formatter",
    ]);
    expect(categoryBreadcrumb.itemListElement.map((item) => item.name)).toEqual(
      ["Home", "Developer"],
    );
  });

  it("describes guide content and breadcrumbs with visible fields", () => {
    expect(createGuideArticleData(guide)).toMatchObject({
      headline: guide.title,
      description: guide.description,
      datePublished: guide.publishedAt,
      dateModified: guide.updatedAt,
    });
    expect(createGuideBreadcrumbData(guide).itemListElement.map((item) => item.name)).toEqual([
      "Home",
      "Guides",
      guide.title,
    ]);
  });

  it("describes the visible category collection", () => {
    expect(createCategoryCollectionData(category, [tool])).toMatchObject({
      "@type": "CollectionPage",
      name: "Developer tools",
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: 1,
        itemListElement: [
          expect.objectContaining({ name: tool.name, position: 1 }),
        ],
      },
    });
  });

  it("omits FAQ structured data when no FAQ is visible", () => {
    expect(createToolFaqData({ ...tool, faqs: [] })).toBeUndefined();
  });
});

describe("sitemap", () => {
  it("contains public canonical routes and excludes draft tools", () => {
    const draft = {
      ...tool,
      slug: "draft-tool",
      name: "Draft tool",
      featured: false,
      status: "draft" as const,
      seo: {
        title: "Draft tool title",
        description: "Draft tool description that must not enter the sitemap.",
      },
    };
    const entries = createSitemapEntries(
      new URL("https://example.test"),
      [tool, draft],
      [category],
    );
    const urls = entries.map((entry) => entry.url);

    expect(urls).toContain("https://example.test/");
    expect(urls).toContain("https://example.test/categories/developer");
    expect(urls).toContain("https://example.test/tools/json-formatter");
    expect(urls).not.toContain("https://example.test/tools/draft-tool");
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((url) => !new URL(url).search)).toBe(true);
  });

  it("includes guide index and published guide routes", () => {
    const entries = createSitemapEntries(
      new URL("https://example.test"),
      [tool],
      [category],
      [guide],
    );
    const urls = entries.map((entry) => entry.url);

    expect(urls).toContain("https://example.test/guides");
    expect(urls).toContain("https://example.test/guides/format-json-safely");
  });

  it("includes the all-tools page", () => {
    const entries = createSitemapEntries(
      new URL("https://example.test"),
      [tool],
      [category],
    );
    expect(entries).toContainEqual(
      expect.objectContaining({
        url: "https://example.test/tools",
        lastModified: tool.updatedAt,
      }),
    );
  });
});

describe("search result snippets", () => {
  const pages = [
    ...Object.values(staticPageSeo).map((page) => page),
    ...publishedCategories.map((category) => category.seo),
  ];

  it("keeps titles and descriptions within what Google shows", () => {
    for (const page of pages) {
      expect(page.title.length, page.title).toBeLessThanOrEqual(65);
      expect(page.description.length, page.title).toBeGreaterThanOrEqual(70);
      expect(page.description.length, page.title).toBeLessThanOrEqual(165);
    }
  });

  it("matches the home page questions to the structured data", () => {
    const data = createFaqData(homeFaq);
    expect(data.mainEntity.map((entry) => entry.name)).toEqual(
      homeFaq.map((entry) => entry.question),
    );
  });

  it("links every published tool from another tool page", () => {
    const linked = new Set<string>();
    for (const tool of publishedTools) {
      const siblings = getCategorySiblings(tool).map(({ slug }) => slug);
      expect(siblings).not.toContain(tool.slug);
      for (const slug of [...tool.relatedTools, ...siblings]) linked.add(slug);
    }
    expect(
      publishedTools.filter((tool) => !linked.has(tool.slug)),
    ).toEqual([]);
  });
});
