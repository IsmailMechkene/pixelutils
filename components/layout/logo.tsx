import Link from "next/link";

/** A "P" built from pixels, with one loose pixel in mint. */
export function LogoMark({ className = "size-8" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 32 36"
    >
      <path
        d="M4 0h20a8 8 0 0 1 8 8v4a8 8 0 0 1-8 8H12v12a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4Zm9 8a1 1 0 0 0-1 1v2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-6Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <rect className="fill-mint" height="12" rx="4" width="12" x="17" y="24" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link
      aria-label="PixelUtils home"
      className="inline-flex min-h-11 items-center gap-2.5 rounded-full text-xl font-medium tracking-tight"
      href="/"
    >
      <LogoMark className="h-7 w-auto" />
      <span>PixelUtils</span>
    </Link>
  );
}
