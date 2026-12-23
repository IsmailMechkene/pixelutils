"use client";

import { useSyncExternalStore } from "react";

import {
  FAVORITE_TOOLS_STORAGE_KEY,
  parseFavoriteToolSlugs,
} from "@/lib/storage/catalog-preferences";
import {
  getStorageSnapshot,
  parseRecentToolSlugs,
  RECENT_TOOLS_STORAGE_KEY,
  subscribeToToolActivity,
} from "@/lib/storage/tool-activity";

import { useCatalogPreferenceList } from "./use-catalog-preference";

/** Slugs kept on this device. Empty while the page is rendered on the server. */
export function useSavedTools() {
  const favorites = useCatalogPreferenceList(
    FAVORITE_TOOLS_STORAGE_KEY,
    parseFavoriteToolSlugs,
  );
  const recents = parseRecentToolSlugs(
    useSyncExternalStore(
      subscribeToToolActivity,
      () => getStorageSnapshot(RECENT_TOOLS_STORAGE_KEY),
      () => "[]",
    ),
  );
  return { favorites, recents };
}
