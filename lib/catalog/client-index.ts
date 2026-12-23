import { isCatalogSearchIndex } from "./search";
import type { CatalogSearchIndex } from "./types";

let loaded: CatalogSearchIndex | undefined;
let pending: Promise<CatalogSearchIndex> | undefined;

export function getLoadedCatalogIndex() {
  return loaded;
}

/** Fetches the static tool index once per visit, when something needs it. */
export function loadCatalogIndex() {
  pending ??= fetch("/catalog-index.json", { credentials: "same-origin" })
    .then(async (response) => {
      if (!response.ok) throw new Error("Catalog index request failed.");
      const index: unknown = await response.json();
      if (!isCatalogSearchIndex(index))
        throw new Error("Catalog index is invalid.");
      loaded = index;
      return index;
    })
    .catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
  return pending;
}
