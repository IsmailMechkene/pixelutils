import type { MetadataRoute } from "next";

import { brand } from "@/lib/ui/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PixelUtils",
    short_name: "PixelUtils",
    description:
      "Free online tools for files, text and code that run on your device.",
    start_url: "/",
    display: "standalone",
    background_color: brand.canvas,
    theme_color: brand.canvas,
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/apple-icon",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  };
}
