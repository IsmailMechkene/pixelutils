"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import {
  useComboboxOptions,
  type ComboboxKeyHandler,
} from "@/components/ui/combobox";
import { Icon } from "@/components/ui/icon";
import { EmptyState } from "@/components/ui/states";
import { useCatalogIndex } from "@/hooks/use-catalog-index";
import { useCatalogPreferenceList } from "@/hooks/use-catalog-preference";
import { trackSearchPerformed } from "@/lib/analytics/client";
import { ALL_CATEGORIES, searchListId } from "@/lib/catalog/constants";
import { groupSearchResults, searchTools } from "@/lib/catalog/search";
import type { CategorySlug, ToolSearchItem } from "@/lib/catalog/types";
import {
  clearSearchHistory,
  parseSearchHistory,
  recordSearchQuery,
  SEARCH_HISTORY_STORAGE_KEY,
} from "@/lib/storage/catalog-preferences";
import type { SearchSurface } from "@/lib/ui/overlay";

import { SearchResultsSkeleton } from "./search-results-skeleton";
import { ToolRow } from "./tool-row";

interface SearchResultsProps {
  query: string;
  category: string;
  surface: SearchSurface;
  keyHandlerRef: RefObject<ComboboxKeyHandler | undefined>;
  onQueryChange: (query: string) => void;
  onCategoryChange: (category: string) => void;
  onActiveChange: (optionId: string | undefined) => void;
  onClose: () => void;
}

const noTools: readonly ToolSearchItem[] = [];
const getOptionId = (index: number) => `search-option-${index}`;

export default function SearchResults({
  query,
  category,
  surface,
  keyHandlerRef,
  onQueryChange,
  onCategoryChange,
  onActiveChange,
  onClose,
}: SearchResultsProps) {
  const router = useRouter();
  const { index, failed } = useCatalogIndex();
  const searches = useCatalogPreferenceList(
    SEARCH_HISTORY_STORAGE_KEY,
    parseSearchHistory,
  );
  const tools = index?.tools ?? noTools;
  const results = useMemo(
    () => searchTools(tools, query, { category }),
    [category, query, tools],
  );
  // Results of a query stay in rank order. Browsing is grouped by category.
  // Positions are counted down the screen, so the arrow keys follow the eye.
  const groups = useMemo(() => {
    const sections = query
      ? [{ name: "", slug: "results", tools: results }]
      : groupSearchResults(results, index?.categories ?? []).map((group) => ({
          name: group.name,
          slug: group.slug,
          tools: group.results.map(({ tool }) => tool),
        }));
    return sections.map((section, sectionIndex) => ({
      ...section,
      start: sections
        .slice(0, sectionIndex)
        .reduce((total, previous) => total + previous.tools.length, 0),
    }));
  }, [index, query, results]);

  function commit(tool: ToolSearchItem) {
    if (query) recordSearchQuery(query);
    trackSearchPerformed({
      surface,
      openedToolSlug: tool.slug,
      categoryFilter:
        category === ALL_CATEGORIES ? undefined : (category as CategorySlug),
    });
    onClose();
  }

  const ordered = groups.flatMap((group) => group.tools);
  const { activeIndex, setActiveIndex } = useComboboxOptions({
    count: ordered.length,
    resetKey: `${category}:${query}`,
    getOptionId,
    keyHandlerRef,
    onActiveChange,
    onSelect: (position) => {
      const selected = ordered[position];
      if (!selected) return;
      commit(selected);
      router.push(`/tools/${selected.slug}`);
    },
  });

  if (failed) {
    return (
      <EmptyState
        description="Check your connection, close search and try again."
        icon="triangle-alert"
        title="Search could not load"
      />
    );
  }
  if (!index) return <SearchResultsSkeleton />;

  const filters = [{ slug: ALL_CATEGORIES, name: "All" }, ...index.categories];

  return (
    <>
      <div
        aria-label="Filter by category"
        className="scroll-row shrink-0 px-3 py-2 sm:px-4"
        role="group"
      >
        {filters.map((filter) => (
          <button
            aria-pressed={category === filter.slug}
            className="pressable min-h-11 shrink-0 rounded-full bg-panel-muted px-4 text-sm font-medium aria-pressed:bg-accent aria-pressed:text-accent-ink"
            key={filter.slug}
            onClick={() => onCategoryChange(filter.slug)}
            type="button"
          >
            {filter.name}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[calc(1rem+var(--safe-bottom))] sm:px-3">
        {!query && searches.length > 0 ? (
          <section
            aria-labelledby="recent-searches-title"
            className="px-2 pt-2 pb-3"
          >
            <div className="flex items-center justify-between">
              <h3
                className="text-sm font-medium text-ink-subtle"
                id="recent-searches-title"
              >
                Recent searches
              </h3>
              <Button onClick={() => clearSearchHistory()} tone="quiet">
                Clear
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {searches.map((search) => (
                <button
                  className="pressable inline-flex min-h-11 max-w-full items-center gap-2 rounded-full bg-panel-muted px-4 text-sm font-medium"
                  key={search}
                  onClick={() => onQueryChange(search)}
                  type="button"
                >
                  <Icon className="size-4 shrink-0" name="history" />
                  <span className="truncate">{search}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div aria-label="Tools" id={searchListId} role="listbox">
          {groups.map((group) => (
            <div
              aria-label={group.name || "Results"}
              key={group.slug}
              role="group"
            >
              {group.name ? (
                <p
                  aria-hidden="true"
                  className="px-3 pt-4 pb-1 text-sm font-medium text-ink-subtle"
                >
                  {group.name}
                </p>
              ) : null}
              {group.tools.map((tool, offset) => {
                const optionIndex = group.start + offset;
                return (
                  <Link
                    aria-selected={optionIndex === activeIndex}
                    className="flex min-h-16 items-center gap-3 rounded-control px-3 py-2 aria-selected:bg-panel-muted"
                    href={`/tools/${tool.slug}`}
                    id={getOptionId(optionIndex)}
                    key={tool.slug}
                    onClick={() => commit(tool)}
                    onMouseMove={() => {
                      if (optionIndex !== activeIndex)
                        setActiveIndex(optionIndex);
                    }}
                    prefetch={false}
                    role="option"
                    tabIndex={-1}
                  >
                    <ToolRow
                      description={tool.shortDescription}
                      icon={tool.icon}
                      name={tool.name}
                    />
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
        {results.length === 0 ? (
          <EmptyState
            action={
              category === ALL_CATEGORIES ? undefined : (
                <Button onClick={() => onCategoryChange(ALL_CATEGORIES)}>
                  Search all categories
                </Button>
              )
            }
            description="Try another word, such as the file type you have."
            title={`No tool matches “${query}”`}
          />
        ) : null}
      </div>
      <p aria-atomic="true" aria-live="polite" className="sr-only">
        {`${results.length} ${results.length === 1 ? "tool" : "tools"} found.`}
      </p>
    </>
  );
}
