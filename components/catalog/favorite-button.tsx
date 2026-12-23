"use client";

import { IconButton } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { useSavedTools } from "@/hooks/use-saved-tools";
import { setFavoriteTool } from "@/lib/storage/catalog-preferences";
import { showToast } from "@/lib/ui/toast";

export function FavoriteButton({ slug }: { slug: string }) {
  const isFavorite = useSavedTools().favorites.includes(slug);
  const label = isFavorite ? "Remove from favorites" : "Add to favorites";

  return (
    <Tooltip text={label}>
      <IconButton
        aria-pressed={isFavorite}
        className="size-13"
        icon="star"
        iconClassName={isFavorite ? "fill-current" : ""}
        label="Favorite"
        onClick={() => {
          setFavoriteTool(slug, !isFavorite);
          showToast(
            isFavorite ? "Removed from favorites" : "Saved to favorites",
          );
        }}
        tone={isFavorite ? "mint" : "panel"}
      />
    </Tooltip>
  );
}
