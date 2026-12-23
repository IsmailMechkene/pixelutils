import { brand } from "./brand";

/** The logo mark for generated images, which take no classes. */
export function LogoImage({
  color,
  height,
}: {
  color: string;
  height: number;
}) {
  return (
    <svg
      fill="none"
      height={height}
      viewBox="0 0 32 36"
      width={(height * 32) / 36}
    >
      <path
        d="M4 0h20a8 8 0 0 1 8 8v4a8 8 0 0 1-8 8H12v12a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Zm9 8a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-6Z"
        fill={color}
        fillRule="evenodd"
      />
      <rect fill={brand.mint} height="12" rx="4" width="12" x="17" y="24" />
    </svg>
  );
}
