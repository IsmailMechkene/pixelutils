"use client";

import { lazy, Suspense, useRef, useState } from "react";

import { IconButton } from "@/components/ui/button";
import {
  ComboboxInput,
  type ComboboxKeyHandler,
} from "@/components/ui/combobox";
import { Dialog } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { ALL_CATEGORIES, searchListId } from "@/lib/catalog/constants";
import type { SearchSurface } from "@/lib/ui/overlay";

import { SearchResultsSkeleton } from "./search-results-skeleton";

const SearchResults = lazy(() => import("./search-results"));

interface SearchDialogProps {
  open: boolean;
  surface: SearchSurface;
  onClose: () => void;
}

export function SearchDialog({ open, surface, onClose }: SearchDialogProps) {
  return (
    <Dialog
      hideHeader
      onClose={onClose}
      open={open}
      size="search"
      title="Search all tools"
    >
      <SearchForm onClose={onClose} surface={surface} />
    </Dialog>
  );
}

// The input renders at once, inside the tap that opened the window. That is
// what makes iOS raise the keyboard; the results load right after.
function SearchForm({ surface, onClose }: Omit<SearchDialogProps, "open">) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>(ALL_CATEGORIES);
  const [activeOptionId, setActiveOptionId] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const keyHandlerRef = useRef<ComboboxKeyHandler | undefined>(undefined);

  return (
    <>
      <div className="flex shrink-0 touch-none items-center gap-2 px-3 pt-1 pb-2 sm:p-4 sm:pb-2">
        <div className="field flex min-w-0 flex-1 items-center gap-3 rounded-full pr-1">
          <Icon className="size-5 shrink-0 text-ink-subtle" name="search" />
          <ComboboxInput
            activeOptionId={activeOptionId}
            className="h-12 w-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-subtle"
            data-autofocus
            enterKeyHint="go"
            keyHandlerRef={keyHandlerRef}
            label="Search tools"
            listId={searchListId}
            onChange={setQuery}
            placeholder="Search tools"
            ref={inputRef}
            value={query}
          />
          {query ? (
            <IconButton
              icon="x"
              label="Clear search"
              onClick={() => {
                setQuery("");
                inputRef.current?.focus();
              }}
              tone="quiet"
            />
          ) : null}
        </div>
        <button
          className="min-h-11 shrink-0 rounded-full px-2 text-base font-medium"
          onClick={onClose}
          type="button"
        >
          Close
        </button>
      </div>
      <Suspense fallback={<SearchResultsSkeleton />}>
        <SearchResults
          category={category}
          keyHandlerRef={keyHandlerRef}
          onActiveChange={setActiveOptionId}
          onCategoryChange={setCategory}
          onClose={onClose}
          onQueryChange={setQuery}
          query={query}
          surface={surface}
        />
      </Suspense>
    </>
  );
}
