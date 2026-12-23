import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

import { brand } from "@/lib/ui/brand";
import { LogoImage } from "@/lib/ui/logo-image";

export const alt = "PixelUtils: free online tools for files, text and code";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const font = await readFile(
    join(process.cwd(), "app/fonts/inter-tight-medium.ttf"),
  );
  return new ImageResponse(
    <div
      style={{
        background: brand.canvas,
        color: brand.ink,
        display: "flex",
        fontFamily: "Inter Tight",
        gap: 20,
        height: "100%",
        padding: 40,
        width: "100%",
      }}
    >
      <div
        style={{
          background: brand.panel,
          borderRadius: 48,
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 56,
        }}
      >
        <div style={{ alignItems: "center", display: "flex", gap: 20 }}>
          <LogoImage color={brand.ink} height={54} />
          <span style={{ fontSize: 42, letterSpacing: "-0.03em" }}>
            PixelUtils
          </span>
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            fontSize: 96,
            letterSpacing: "-0.045em",
            lineHeight: 1,
          }}
        >
          <span style={{ color: brand.inkGhost }}>Free online tools</span>
          <span>for files, text</span>
          <span>and code.</span>
        </div>
      </div>
      <div
        style={{
          background: `linear-gradient(135deg, ${brand.gradientFrom}, ${brand.gradientTo})`,
          borderRadius: 48,
          display: "flex",
          flexDirection: "column",
          fontSize: 42,
          gap: 4,
          justifyContent: "flex-end",
          letterSpacing: "-0.03em",
          padding: 44,
          width: 320,
        }}
      >
        <span>No account</span>
        <span>No upload</span>
        <span>No watermark</span>
      </div>
    </div>,
    {
      ...size,
      fonts: [{ name: "Inter Tight", data: font, weight: 500 }],
    },
  );
}
