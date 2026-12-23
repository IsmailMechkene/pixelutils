"use client";

import { ToolAnalyticsBoundary } from "@/components/analytics/tool-analytics-boundary";
import { analyticsConfig } from "@/lib/analytics/config";
import type { ToolSlug } from "@/lib/catalog/registry";
import type { CategorySlug } from "@/lib/catalog/types";
import { toolWorkspaces } from "@/tools/workspace-registry";

/**
 * Shows the workspace of one tool. This is a Client Component because Next.js
 * splits dynamic imports into separate scripts only from there. The workspace
 * is still rendered into the static HTML.
 */
export function ToolWorkspaceRenderer({
  slug,
  category,
}: {
  slug: ToolSlug;
  category: CategorySlug;
}) {
  const Workspace = toolWorkspaces[slug];
  if (analyticsConfig.enabled) {
    return (
      <ToolAnalyticsBoundary category={category} toolSlug={slug}>
        <Workspace slug={slug} />
      </ToolAnalyticsBoundary>
    );
  }
  return <Workspace slug={slug} />;
}
