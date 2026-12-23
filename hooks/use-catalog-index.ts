"use client";

import { useEffect, useState } from "react";

import {
  getLoadedCatalogIndex,
  loadCatalogIndex,
} from "@/lib/catalog/client-index";

export function useCatalogIndex(enabled = true) {
  const [index, setIndex] = useState(getLoadedCatalogIndex);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled || index) return;
    let active = true;
    loadCatalogIndex().then(
      (next) => {
        if (active) setIndex(next);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [enabled, index]);

  return { index, failed };
}
