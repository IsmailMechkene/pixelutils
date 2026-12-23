import { ALL_CATEGORIES } from "./constants";
import type {
  CatalogSearchIndex,
  ToolDefinition,
  ToolSearchItem,
} from "./types";

export interface ToolSearchOptions {
  readonly category?: string;
  readonly limit?: number;
}

export function isCatalogSearchIndex(
  value: unknown,
): value is CatalogSearchIndex {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CatalogSearchIndex>;
  if (!Array.isArray(candidate.categories) || !Array.isArray(candidate.tools)) {
    return false;
  }
  return (
    (candidate.categories as unknown[]).every((categoryValue) => {
      if (!categoryValue || typeof categoryValue !== "object") return false;
      const category = categoryValue as Record<string, unknown>;
      return (
        typeof category.name === "string" && typeof category.slug === "string"
      );
    }) &&
    (candidate.tools as unknown[]).every((toolValue) => {
      if (!toolValue || typeof toolValue !== "object") return false;
      const tool = toolValue as Record<string, unknown>;
      return (
        typeof tool.slug === "string" &&
        typeof tool.name === "string" &&
        typeof tool.shortDescription === "string" &&
        typeof tool.category === "string" &&
        Array.isArray(tool.keywords) &&
        tool.keywords.every(
          (keyword: unknown) => typeof keyword === "string",
        ) &&
        Array.isArray(tool.aliases) &&
        tool.aliases.every((alias: unknown) => typeof alias === "string") &&
        Number.isInteger(tool.searchWeight) &&
        typeof tool.icon === "string"
      );
    })
  );
}

export function normalizeSearchText(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function createToolSearchItems(
  tools: readonly ToolDefinition[],
): ToolSearchItem[] {
  return tools.map(
    ({
      slug,
      name,
      shortDescription,
      category,
      keywords,
      aliases,
      searchWeight,
      icon,
    }) => ({
      slug,
      name,
      shortDescription,
      category,
      keywords,
      aliases,
      searchWeight,
      icon,
    }),
  );
}

// Words people type around the job itself. They only count when nothing else is
// left, so "how to merge a pdf" finds the same tools as "merge pdf".
const fillerWords = new Set(
  "a an and any for free from how i in into my of on online the to tool with".split(
    " ",
  ),
);

function getSearchTokens(normalizedQuery: string) {
  const tokens = normalizedQuery.split(" ").filter(Boolean);
  const meaningful = tokens.filter((token) => !fillerWords.has(token));
  return meaningful.length > 0 ? meaningful : tokens;
}

/** Edit distance with swapped neighbours as one edit; stops above `limit`. */
export function getEditDistance(left: string, right: string, limit: number) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row += 1) {
    const current = [row];
    for (let column = 1; column <= right.length; column += 1) {
      const same = left[row - 1] === right[column - 1];
      let distance = Math.min(
        previous[column]! + 1,
        current[column - 1]! + 1,
        previous[column - 1]! + (same ? 0 : 1),
      );
      if (
        row > 1 &&
        column > 1 &&
        left[row - 1] === right[column - 2] &&
        left[row - 2] === right[column - 1]
      ) {
        distance = Math.min(distance, beforePrevious[column - 2]! + 1);
      }
      current.push(distance);
    }
    if (Math.min(...current) > limit) return limit + 1;
    beforePrevious = previous;
    previous = current;
  }
  return previous[right.length]!;
}

/** Score for a query with typing mistakes, or -1 when a word is too far off. */
function scoreTypos(tool: ToolSearchItem, normalizedQuery: string) {
  const words = [tool.name, ...tool.aliases, ...tool.keywords].flatMap(
    (value) => normalizeSearchText(value).split(/[^\p{L}\p{N}]+/u),
  );
  let edits = 0;
  for (const token of getSearchTokens(normalizedQuery)) {
    const limit = token.length < 4 ? 0 : token.length < 8 ? 1 : 2;
    let best = limit + 1;
    for (const word of words) {
      if (word.includes(token)) best = 0;
      if (best === 0) break;
      best = Math.min(
        best,
        getEditDistance(token, word, limit),
        // Someone may still be typing the rest of the word.
        getEditDistance(token, word.slice(0, token.length), limit),
      );
    }
    if (best > limit) return -1;
    edits += best;
  }
  return Math.max(0, tool.searchWeight - edits * 10);
}

function fieldScore(value: string, query: string, weights: readonly number[]) {
  const normalizedValue = normalizeSearchText(value);
  if (normalizedValue === query) return weights[0] ?? 0;
  if (normalizedValue.startsWith(query)) return weights[1] ?? 0;
  if (normalizedValue.includes(query)) return weights[2] ?? 0;
  return 0;
}

export function scoreToolSearch(tool: ToolSearchItem, query: string) {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return tool.searchWeight;

  const tokens = getSearchTokens(normalizedQuery);
  const searchableValues = [tool.name, ...tool.aliases, ...tool.keywords];
  if (
    !tokens.every((token) =>
      searchableValues.some((value) =>
        normalizeSearchText(value).includes(token),
      ),
    )
  ) {
    return -1;
  }

  return (
    tool.searchWeight +
    fieldScore(tool.name, normalizedQuery, [160, 120, 80]) +
    Math.max(
      0,
      ...tool.aliases.map((alias) =>
        fieldScore(alias, normalizedQuery, [120, 90, 60]),
      ),
    ) +
    Math.max(
      0,
      ...tool.keywords.map((keyword) =>
        fieldScore(keyword, normalizedQuery, [80, 60, 40]),
      ),
    )
  );
}

export function searchTools<T extends ToolSearchItem>(
  tools: readonly T[],
  query: string,
  options: ToolSearchOptions = {},
): T[] {
  const normalizedQuery = normalizeSearchText(query);
  const { category } = options;
  const candidates = tools.filter(
    (tool) =>
      !category || category === ALL_CATEGORIES || tool.category === category,
  );
  const rank = (score: (tool: T) => number) =>
    candidates
      .map((tool, index) => ({ index, score: score(tool), tool }))
      .filter((result) => result.score >= 0)
      .sort(
        (left, right) => right.score - left.score || left.index - right.index,
      )
      .map(({ tool }) => tool);

  // Correct spelling always wins; near matches only fill an empty result.
  let ranked = rank((tool) => scoreToolSearch(tool, normalizedQuery));
  if (ranked.length === 0 && normalizedQuery)
    ranked = rank((tool) => scoreTypos(tool, normalizedQuery));

  return options.limit === undefined ? ranked : ranked.slice(0, options.limit);
}

export function groupSearchResults<T extends ToolSearchItem>(
  results: readonly T[],
  categories: readonly { readonly name: string; readonly slug: string }[],
) {
  const categoryNames = new Map(
    categories.map((category) => [category.slug, category.name]),
  );
  const grouped = new Map<
    string,
    {
      name: string;
      slug: string;
      results: { index: number; tool: T }[];
    }
  >();

  results.forEach((tool, index) => {
    const existing = grouped.get(tool.category);
    const result = { index, tool };
    if (existing) {
      existing.results.push(result);
      return;
    }

    grouped.set(tool.category, {
      name: categoryNames.get(tool.category) ?? tool.category,
      slug: tool.category,
      results: [result],
    });
  });

  // Preserve ranked result order across category groups so visual order and
  // arrow-key selection always describe the same item.
  return [...grouped.values()];
}

export type SearchNavigationKey = "ArrowDown" | "ArrowUp" | "Home" | "End";

export function getNextSearchIndex(
  currentIndex: number,
  resultCount: number,
  key: SearchNavigationKey,
) {
  if (resultCount === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return resultCount - 1;
  if (key === "ArrowDown")
    return (currentIndex + 1 + resultCount) % resultCount;
  return (currentIndex - 1 + resultCount) % resultCount;
}
