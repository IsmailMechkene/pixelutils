import { Icon } from "@/components/ui/icon";
import { Tooltip } from "@/components/ui/tooltip";
import {
  getCategoryToolCounts,
  publishedCategories,
} from "@/lib/catalog/registry";

import { Logo } from "./logo";
import { OverlayTrigger } from "./overlay-trigger";
import { PrimaryNavigation } from "./primary-navigation";
import { ThemeMenu } from "./theme-menu";

export function Header() {
  const counts = getCategoryToolCounts();
  const categories = publishedCategories.map(({ name, slug }) => ({
    name,
    slug,
    count: counts[slug],
  }));

  return (
    <header className="z-(--layer-header) bg-canvas lg:sticky lg:top-0">
      <div className="page-section flex h-16 items-center justify-between gap-4 pt-[env(safe-area-inset-top)] lg:grid lg:h-20 lg:grid-cols-[1fr_auto_1fr]">
        <Logo />
        <PrimaryNavigation categories={categories} />
        <div className="hidden items-center justify-end gap-2 lg:flex">
          <OverlayTrigger
            className="pressable flex min-h-13 items-center gap-3 rounded-full bg-panel pr-2 pl-5 text-sm font-medium hover:bg-panel-muted"
            overlay="search"
          >
            <Icon className="size-4" name="search" />
            Search
            <kbd className="rounded-full bg-canvas px-3 py-2 font-sans text-xs text-ink-subtle">
              Ctrl K
            </kbd>
          </OverlayTrigger>
          <Tooltip text="Saved tools">
            <OverlayTrigger
              className="pressable grid size-13 place-items-center rounded-full bg-panel hover:bg-panel-muted"
              label="Saved tools"
              overlay="saved"
            >
              <Icon className="size-5" name="star" />
            </OverlayTrigger>
          </Tooltip>
          <ThemeMenu />
        </div>
      </div>
    </header>
  );
}
