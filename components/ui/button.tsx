import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

import type { ActionIconId } from "@/lib/icons/types";

import { Icon } from "./icon";

export type ButtonTone =
  "default" | "panel" | "primary" | "quiet" | "danger" | "mint" | "white";

const tones: Record<ButtonTone, string> = {
  default: "bg-panel-muted text-ink hover:bg-line",
  // For buttons that sit on the page or an inset panel instead of a card.
  panel: "bg-panel text-ink hover:bg-panel-muted",
  primary:
    "bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent-pressed",
  quiet: "bg-transparent text-ink hover:bg-panel-muted",
  danger: "bg-danger-soft text-danger hover:bg-danger-line",
  mint: "bg-mint text-mint-ink hover:opacity-90",
  white: "bg-white text-mint-ink hover:opacity-90",
};

/** Shared look for anything that acts as a button, including links. */
export function buttonClass(
  tone: ButtonTone = "default",
  size: "medium" | "large" = tone === "primary" ? "large" : "medium",
  className = "",
) {
  return `pressable relative inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-medium whitespace-nowrap select-none disabled:cursor-not-allowed disabled:opacity-45 ${
    size === "large" ? "min-h-13 px-6 text-base" : "min-h-11 px-4 text-sm"
  } ${tones[tone]} ${className}`;
}

interface ButtonProps extends ComponentProps<"button"> {
  icon?: ActionIconId;
  tone?: ButtonTone;
  size?: "medium" | "large";
  loading?: boolean;
  /** On phones, show only the icon inside an action bar. */
  collapse?: boolean;
  children: ReactNode;
}

export function Button({
  icon,
  tone = "default",
  size,
  loading = false,
  collapse = false,
  className = "",
  type = "button",
  disabled,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      aria-busy={loading || undefined}
      className={buttonClass(tone, size, className)}
      data-collapse={collapse || undefined}
      data-tone={tone}
      disabled={disabled || loading}
      type={type}
      {...props}
    >
      {loading ? (
        <Icon
          className="size-4 animate-spin motion-reduce:animate-none"
          name="loader-circle"
        />
      ) : icon ? (
        <Icon className="size-4 shrink-0" name={icon} />
      ) : null}
      <span className="button-label">{children}</span>
    </button>
  );
}

interface IconButtonProps extends ComponentProps<"button"> {
  icon: ActionIconId;
  label: string;
  tone?: ButtonTone;
  iconClassName?: string;
}

export function IconButton({
  icon,
  label,
  tone = "default",
  className = "",
  iconClassName = "",
  type = "button",
  ...props
}: IconButtonProps) {
  return (
    <button
      aria-label={label}
      className={`pressable inline-grid size-11 shrink-0 place-items-center rounded-full disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${className}`}
      type={type}
      {...props}
    >
      <Icon className={`size-5 ${iconClassName}`} name={icon} />
    </button>
  );
}

interface ArrowLinkProps extends ComponentProps<typeof Link> {
  tone?: "primary" | "white";
  children: ReactNode;
}

/** Pill link with a round arrow at its end. */
export function ArrowLink({
  tone = "primary",
  className = "",
  children,
  ...props
}: ArrowLinkProps) {
  return (
    <Link
      className={`${buttonClass(tone, "large", className)} group justify-between pr-1.5 pl-6`}
      {...props}
    >
      <span className="flex-1">{children}</span>
      <span
        className={`grid size-10 shrink-0 place-items-center rounded-full transition-transform group-hover:translate-x-0.5 ${
          tone === "white" ? "bg-feature text-feature-ink" : "bg-panel text-ink"
        }`}
      >
        <Icon className="size-4" name="arrow-right" />
      </span>
    </Link>
  );
}
