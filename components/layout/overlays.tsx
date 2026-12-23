"use client";

import Link from "next/link";
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";

import { SearchDialog } from "@/components/catalog/search-dialog";
import { SearchResultsSkeleton } from "@/components/catalog/search-results-skeleton";
import { Dialog } from "@/components/ui/dialog";
import { Icon } from "@/components/ui/icon";
import { Toaster } from "@/components/ui/toaster";
import type { ActionIconId } from "@/lib/icons/types";
import {
  closeOverlay,
  getOverlay,
  setOverlay,
  subscribeToOverlay,
} from "@/lib/ui/overlay";
import { applyTheme, getThemePreference } from "@/lib/ui/theme";

import { ThemePicker } from "./theme-picker";

const SavedTools = lazy(() => import("@/components/catalog/saved-tools"));

const moreLinks: readonly {
  readonly href: string;
  readonly label: string;
  readonly icon: ActionIconId;
}[] = [
  { href: "/guides", label: "Guides", icon: "book-open" },
  { href: "/about", label: "About", icon: "info" },
  { href: "/privacy", label: "Privacy", icon: "lock" },
  { href: "/terms", label: "Terms", icon: "file" },
  { href: "/contact", label: "Contact", icon: "mail" },
];

const serverState = getOverlay();

/** The windows, messages and listeners that every page shares. */
export function Overlays() {
  const { name, surface } = useSyncExternalStore(
    subscribeToOverlay,
    getOverlay,
    () => serverState,
  );

  useEffect(() => {
    function openWithShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k")
        return;
      event.preventDefault();
      setOverlay("search");
    }
    window.addEventListener("keydown", openWithShortcut);
    return () => window.removeEventListener("keydown", openWithShortcut);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const syncTheme = () => applyTheme(getThemePreference());
    syncTheme();
    media.addEventListener("change", syncTheme);
    return () => media.removeEventListener("change", syncTheme);
  }, []);

  // iOS lays its keyboard over the page instead of making the page shorter.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    function measure() {
      if (!viewport) return;
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      // Pinch zoom also shrinks the viewport, and browser bars move a little.
      const inset = viewport.scale === 1 && covered > 80 ? covered : 0;
      document.documentElement.style.setProperty(
        "--keyboard-inset",
        `${Math.round(inset)}px`,
      );
    }
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);

  return (
    <>
      <SearchDialog
        onClose={closeOverlay}
        open={name === "search"}
        surface={surface}
      />
      <Dialog
        onClose={closeOverlay}
        open={name === "saved"}
        title="Saved tools"
      >
        <Suspense fallback={<SearchResultsSkeleton />}>
          <SavedTools onClose={closeOverlay} />
        </Suspense>
      </Dialog>
      <Dialog onClose={closeOverlay} open={name === "more"} title="More">
        <nav aria-label="More pages">
          <ul className="grouped-list">
            {moreLinks.map((link) => (
              <li key={link.href}>
                <Link
                  className="pressable flex min-h-14 items-center gap-4 px-3 text-base font-medium"
                  href={link.href}
                  onClick={closeOverlay}
                >
                  <Icon className="size-5" name={link.icon} />
                  <span className="flex-1">{link.label}</span>
                  <Icon
                    className="size-5 text-ink-subtle"
                    name="chevron-right"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="px-3 pt-5 pb-2">
          <ThemePicker />
        </div>
      </Dialog>
      <Toaster />
    </>
  );
}
