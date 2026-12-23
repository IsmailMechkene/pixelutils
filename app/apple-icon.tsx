import { ImageResponse } from "next/og";

import { brand } from "@/lib/ui/brand";
import { LogoImage } from "@/lib/ui/logo-image";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    <div
      style={{
        alignItems: "center",
        background: brand.ink,
        display: "flex",
        height: "100%",
        justifyContent: "center",
        width: "100%",
      }}
    >
      <LogoImage color={brand.panel} height={102} />
    </div>,
    size,
  );
}
