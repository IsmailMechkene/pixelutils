"use client";

import Link from "next/link";

import { EmptyState } from "@/components/ui/states";
import { Tabs } from "@/components/ui/tabs";
import { useCatalogIndex } from "@/hooks/use-catalog-index";
import { useSavedTools } from "@/hooks/use-saved-tools";
import type { ToolSearchItem } from "@/lib/catalog/types";

import { SearchResultsSkeleton } from "./search-results-skeleton";
import { ToolRow } from "./tool-row";

export default function SavedTools({ onClose }: { onClose: () => void }) {
  const { index, failed } = useCatalogIndex();
  const { favorites, recents } = useSavedTools();

  if (failed) {
    return (
      <EmptyState
        description="Check your connection, close this and try again."
        icon="triangle-alert"
        title="Saved tools could not load"
      />
    );
  }
  if (!index) return <SearchResultsSkeleton />;

  const bySlug = new Map(index.tools.map((tool) => [tool.slug, tool]));
  const pick = (slugs: readonly string[]) =>
    slugs.flatMap((slug) => bySlug.get(slug) ?? []);

  return (
    <Tabs
      label="Saved tools"
      tabs={[
        {
          label: "Favorites",
          content: (
            <SavedList
              emptyDescription="Tap the star on a tool to keep it here."
              emptyTitle="No favorites yet"
              onClose={onClose}
              tools={pick(favorites)}
            />
          ),
        },
        {
          label: "Recent",
          content: (
            <SavedList
              emptyDescription="Tools you open show up here."
              emptyTitle="Nothing opened yet"
              onClose={onClose}
              tools={pick(recents)}
            />
          ),
        },
      ]}
    />
  );
}

function SavedList({
  tools,
  emptyTitle,
  emptyDescription,
  onClose,
}: {
  tools: readonly ToolSearchItem[];
  emptyTitle: string;
  emptyDescription: string;
  onClose: () => void;
}) {
  if (tools.length === 0) {
    return (
      <EmptyState
        description={emptyDescription}
        icon="star"
        title={emptyTitle}
      />
    );
  }
  return (
    <>
      <ul className="mt-3">
        {tools.map((tool) => (
          <li key={tool.slug}>
            <Link
              className="pressable flex min-h-16 items-center gap-3 rounded-control px-3 py-2 hover:bg-panel-muted"
              href={`/tools/${tool.slug}`}
              onClick={onClose}
              prefetch={false}
            >
              <ToolRow
                description={tool.shortDescription}
                icon={tool.icon}
                name={tool.name}
              />
            </Link>
          </li>
        ))}
      </ul>
      <p className="px-3 pt-3 text-sm text-ink-subtle">
        Kept on this device only.
      </p>
    </>
  );
}
