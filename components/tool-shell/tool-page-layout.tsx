import type { ReactNode } from "react";

import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import type { CategoryDefinition, ToolDefinition } from "@/lib/catalog/types";

import { PrivacyBadge } from "./privacy-badge";
import { ToolHeader } from "./tool-header";
import { ToolWorkspace } from "./tool-workspace";

interface ToolPageLayoutProps {
  tool: ToolDefinition;
  category: CategoryDefinition;
  /** The tool itself, across the full width. */
  workspace: ReactNode;
  /** Links beside the text on desktops, below it on phones. */
  aside: ReactNode;
  children: ReactNode;
}

export function ToolPageLayout({
  tool,
  category,
  workspace,
  aside,
  children,
}: ToolPageLayoutProps) {
  return (
    <div className="page-section pt-2">
      <Breadcrumbs
        items={[
          { href: "/", label: "Home" },
          { href: `/categories/${category.slug}`, label: category.name },
          { label: tool.name },
        ]}
      />
      <div className="mt-2 sm:mt-3">
        <ToolHeader tool={tool} />
      </div>
      <div className="mt-5 sm:mt-8">
        <ToolWorkspace>{workspace}</ToolWorkspace>
      </div>
      <div className="mt-3 px-1 sm:px-2">
        <PrivacyBadge tool={tool} />
      </div>
      <div className="mt-12 grid grid-cols-[minmax(0,1fr)] gap-12 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-16">
        <div className="grid min-w-0 content-start gap-12">{children}</div>
        <div className="grid min-w-0 content-start gap-10">{aside}</div>
      </div>
    </div>
  );
}
