import type { Metadata } from "next";

import { ToolList } from "@/components/catalog/tool-list";
import { ArrowLink } from "@/components/ui/button";
import { popularTools } from "@/lib/catalog/registry";

export const metadata: Metadata = {
  title: "Page not found",
  description: "The requested PixelUtils page could not be found.",
  alternates: null,
  openGraph: null,
  twitter: null,
};

export default function NotFound() {
  return (
    <div className="page-section grid gap-10 pt-8 lg:grid-cols-2 lg:items-center lg:pt-16">
      <div>
        <h1 className="hero-title">
          <span className="tone-muted">Nothing</span> at this address
        </h1>
        <p className="mt-5 max-w-md text-lg leading-8 text-ink-muted">
          The link may be mistyped, or the page may have moved.
        </p>
        <ArrowLink className="mt-8 w-full sm:w-auto" href="/tools">
          See all tools
        </ArrowLink>
      </div>
      <ToolList tools={popularTools} />
    </div>
  );
}
