import type { ReactNode } from "react";

import { Breadcrumbs } from "@/components/ui/breadcrumbs";

import { PageContents } from "./page-contents";

interface TrustPageLayoutProps {
  readonly name: string;
  readonly title: ReactNode;
  readonly summary: string;
  readonly updated?: string;
  readonly sections: readonly { readonly id: string; readonly label: string }[];
  readonly children: ReactNode;
}

export function TrustPageLayout({
  name,
  title,
  summary,
  updated,
  sections,
  children,
}: TrustPageLayoutProps) {
  return (
    <div className="page-section pt-2">
      <Breadcrumbs items={[{ href: "/", label: "Home" }, { label: name }]} />
      <article>
        <header className="mt-3 max-w-4xl">
          <h1 className="page-title">{title}</h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-ink-muted">
            {summary}
          </p>
          {updated ? (
            <p className="mt-4 text-sm text-ink-subtle">Updated {updated}</p>
          ) : null}
        </header>
        <div className="mt-8 grid gap-8 lg:mt-12 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-12">
          <PageContents sections={sections} />
          <div className="prose-flow grid min-w-0 max-w-3xl gap-12">
            {children}
          </div>
        </div>
      </article>
    </div>
  );
}
