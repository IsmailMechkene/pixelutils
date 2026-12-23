import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { brand } from "./brand";

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory()
      ? sourceFiles(path)
      : extname(entry.name) === ".tsx"
        ? [path]
        : [];
  });
}

describe("design system boundaries", () => {
  it("keeps visual scales out of arbitrary Tailwind values", () => {
    const forbiddenVisualUtilities =
      /(?:rounded|shadow|tracking|duration|size|text|transition)-\[[^\]]+\]/g;
    const violations = ["app", "components", "tools"].flatMap((directory) =>
      sourceFiles(directory).flatMap((file) => {
        const matches = readFileSync(file, "utf8").match(
          forbiddenVisualUtilities,
        );
        return matches?.map((match) => `${file}: ${match}`) ?? [];
      }),
    );

    expect(violations).toEqual([]);
  });

  it("defines the shared semantic radius, shadow, and motion tokens", () => {
    const styles = readFileSync("app/tokens.css", "utf8");
    for (const token of [
      "--radius-control",
      "--radius-card",
      "--shadow-card",
      "--shadow-overlay",
      "--motion-fast",
      "--motion-standard",
      "--motion-deliberate",
    ]) {
      expect(styles).toContain(token);
    }
  });

  const styles = readFileSync("app/tokens.css", "utf8");
  const block = (start: string) => {
    const from = styles.indexOf(start);
    expect(from).toBeGreaterThan(-1);
    const open = styles.indexOf("{", from);
    return styles
      .slice(open + 1, styles.indexOf("}", open))
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  };

  it("keeps the fallback dark theme the same as the chosen one", () => {
    expect(block(":root:not([data-theme])")).toEqual(
      block('[data-theme="dark"]'),
    );
  });

  it("repeats the token colors in generated images and the manifest", () => {
    const light = block(":root {");
    const dark = block('[data-theme="dark"]');
    expect(light).toEqual(
      expect.arrayContaining([
        `--canvas: ${brand.canvas};`,
        `--panel: ${brand.panel};`,
        `--ink: ${brand.ink};`,
        `--ink-muted: ${brand.inkMuted};`,
        `--ink-ghost: ${brand.inkGhost};`,
        `--mint: ${brand.mint};`,
        `--gradient-from: ${brand.gradientFrom};`,
        `--gradient-to: ${brand.gradientTo};`,
      ]),
    );
    expect(dark).toContain(`--canvas: ${brand.canvasDark};`);
  });

  it("uses only the design system's own controls", () => {
    // The shared set wraps the few native inputs that forms and screen readers
    // need. Everything else has to use it.
    const native =
      /<select|<progress|<meter|type="(?:date|time|datetime-local|number|range|color|checkbox|radio)"|\b(?:window\.)?(?:alert|confirm|prompt)\(/g;
    const violations = ["app", "components", "tools"].flatMap((directory) =>
      sourceFiles(directory)
        .filter(
          (file) => !file.replaceAll("\\", "/").startsWith("components/ui/"),
        )
        .flatMap(
          (file) =>
            readFileSync(file, "utf8")
              .match(native)
              ?.map((match) => `${file}: ${match}`) ?? [],
        ),
    );
    expect(violations).toEqual([]);
  });

  it("keeps raw colors out of components", () => {
    const violations = ["app", "components"].flatMap((directory) =>
      sourceFiles(directory)
        // Its presets and hue scale are colors to pick, not interface colors.
        .filter((file) => !file.endsWith("color-field.tsx"))
        .flatMap(
          (file) =>
            readFileSync(file, "utf8")
              .match(/#[0-9a-f]{6}\b|\b(?:rgb|hsl)a?\(/gi)
              ?.map((match) => `${file}: ${match}`) ?? [],
        ),
    );
    expect(violations).toEqual([]);
  });
});
