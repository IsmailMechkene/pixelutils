/**
 * Brand colours for places that cannot read CSS variables: the generated
 * images, the web manifest, and the fallback page. They repeat app/tokens.css,
 * and lib/ui/design-system.test.ts fails when the two differ.
 */
export const brand = {
  canvas: "#f0f0f0",
  canvasDark: "#0a1512",
  panel: "#ffffff",
  ink: "#03453a",
  inkMuted: "#4f5c57",
  inkGhost: "#7a8681",
  mint: "#57e9a8",
  gradientFrom: "#a0ded9",
  gradientTo: "#5de9aa",
} as const;
