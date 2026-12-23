import { FavoriteButton } from "@/components/catalog/favorite-button";
import type { ToolDefinition } from "@/lib/catalog/types";

interface ToolHeaderProps {
  tool: ToolDefinition;
}

export function ToolHeader({ tool }: ToolHeaderProps) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        <h1 className="page-title">{tool.name}</h1>
        <p className="mt-2 text-base leading-6 text-ink-muted sm:mt-3 sm:text-lg sm:leading-7">
          {tool.shortDescription}
        </p>
      </div>
      <FavoriteButton slug={tool.slug} />
    </header>
  );
}
