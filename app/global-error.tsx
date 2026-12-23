"use client";

import { brand } from "@/lib/ui/brand";

const bodyStyle = {
  alignItems: "center",
  background: brand.canvas,
  color: brand.ink,
  display: "flex",
  fontFamily: "system-ui, sans-serif",
  justifyContent: "center",
  margin: 0,
  minHeight: "100dvh",
  padding: "24px",
} as const;

export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en">
      <body style={bodyStyle}>
        <main style={{ maxWidth: 560, textAlign: "center" }}>
          <title>Unexpected error | PixelUtils</title>
          <h1
            style={{
              fontSize: "2rem",
              letterSpacing: "-0.03em",
              fontWeight: 500,
            }}
          >
            PixelUtils could not start
          </h1>
          <p style={{ color: brand.inkMuted, lineHeight: 1.7 }}>
            Reload the application to try again. No tool input was uploaded.
          </p>
          <button
            onClick={retry}
            style={{
              background: brand.ink,
              border: 0,
              borderRadius: 999,
              color: brand.panel,
              cursor: "pointer",
              fontSize: "1rem",
              fontWeight: 500,
              minHeight: 52,
              padding: "0 28px",
            }}
            type="button"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
