import type { CategoryIconId, ToolIconId } from "@/lib/icons/types";

export const categorySlugs = [
  "developer",
  "text",
  "encoding",
  "web",
  "image",
  "security",
  "date-time",
  "calculators",
  "color-design",
  "pdf",
  "video",
  "email",
  "documents",
] as const;

export type CategorySlug = (typeof categorySlugs)[number];

export type ToolStatus = "draft" | "published";

export const toolDataTypes = [
  "text",
  "structured-data",
  "number",
  "date",
  "file",
  "image",
  "audio",
  "video",
  "binary",
  "color",
] as const;

export type ToolDataType = (typeof toolDataTypes)[number];

export interface FaqEntry {
  readonly question: string;
  readonly answer: string;
}

export interface ToolExample {
  readonly name: string;
  readonly input: string;
  readonly output: string;
}

export interface SeoDefinition {
  readonly title: string;
  readonly description: string;
}

export interface ToolDefinition {
  readonly slug: string;
  readonly name: string;
  readonly shortDescription: string;
  readonly longDescription: string;
  readonly category: CategorySlug;
  readonly keywords: readonly string[];
  readonly aliases: readonly string[];
  readonly searchWeight: number;
  readonly icon: ToolIconId;
  readonly relatedTools: readonly string[];
  readonly featured: boolean;
  readonly popularRank?: number;
  readonly privacyNote: string;
  readonly browserProcessing: boolean;
  readonly sensitive: boolean;
  readonly inputType: ToolDataType;
  readonly outputType: ToolDataType;
  readonly faqs: readonly FaqEntry[];
  readonly usageSteps: readonly string[];
  readonly examples: readonly ToolExample[];
  readonly publishedAt: string;
  readonly updatedAt: string;
  readonly seo: SeoDefinition;
  readonly status: ToolStatus;
}

export type ToolSearchItem = Pick<
  ToolDefinition,
  | "slug"
  | "name"
  | "shortDescription"
  | "category"
  | "keywords"
  | "aliases"
  | "searchWeight"
  | "icon"
>;

export interface CatalogSearchIndex {
  readonly categories: readonly {
    readonly name: string;
    readonly slug: CategorySlug;
  }[];
  readonly tools: readonly ToolSearchItem[];
}

export type ToolCardItem = Pick<
  ToolDefinition,
  | "slug"
  | "name"
  | "shortDescription"
  | "category"
  | "icon"
  | "browserProcessing"
>;

export interface CategoryDefinition {
  readonly slug: CategorySlug;
  readonly name: string;
  /** Heading for the tools together, when "<name> tools" does not read well. */
  readonly collectionName?: string;
  readonly shortDescription: string;
  readonly description: string;
  readonly selectionGuide: string;
  readonly icon: CategoryIconId;
  readonly order: number;
  /** Search result title (without the site name) and description. */
  readonly seo: SeoDefinition;
}
