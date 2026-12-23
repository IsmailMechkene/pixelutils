import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SearchResultsSkeleton } from "./search-results-skeleton";

describe("search results skeleton", () => {
  it("announces loading without exposing fake controls", () => {
    const markup = renderToStaticMarkup(SearchResultsSkeleton());

    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("Loading tool catalog");
    expect(markup).toContain("motion-reduce:animate-none");
    expect(markup).not.toContain("<button");
    expect(markup).not.toContain('role="option"');
  });
});
