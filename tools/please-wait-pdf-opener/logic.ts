export const maxFormBytes = 50 * 1024 * 1024;

/** PDF units per CSS pixel: 72 points are as wide as 96 pixels. */
export const printScale = 96 / 72;

export interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** The placeholder page that Adobe forms show in every other PDF app. */
export function isPleaseWaitText(text: string) {
  return /please wait[\s\S]*(?:not eventually replaced|adobe reader)/i.test(
    text,
  );
}

/** Only web and email links leave a form. Anything else does nothing. */
export function getSafeFormLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return ["http:", "https:", "mailto:"].includes(url.protocol)
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** Shrinks a page to the space available, but does not blow it up far. */
export function getFitScale(pageWidth: number, availableWidth: number) {
  if (!(pageWidth > 0) || !(availableWidth > 0)) return 1;
  return Math.min(availableWidth / pageWidth, 1.5);
}

function formatPoints(value: number) {
  return `${Math.round(value * 100) / 100}pt`;
}

/**
 * Print rules that give each page of paper the size of its form page. Browsers
 * without named pages use the size of the first page for all of them.
 */
export function createPrintRules(id: string, pages: readonly PageSize[]) {
  if (pages.length === 0) return "";
  const size = ({ width, height }: PageSize) =>
    `size: ${formatPoints(width)} ${formatPoints(height)}; margin: 0;`;
  return [
    `@page { ${size(pages[0])} }`,
    ...pages.flatMap((page, index) => [
      `@page form-page-${index + 1} { ${size(page)} }`,
      `#${id} > :nth-child(${index + 1}) { page: form-page-${index + 1}; }`,
    ]),
  ].join("\n");
}
