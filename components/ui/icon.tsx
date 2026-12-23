import type { ComponentProps } from "react";

import { actionIcons } from "@/lib/icons/action-icons";
import type { ActionIconId } from "@/lib/icons/types";

interface IconProps extends Omit<
  ComponentProps<(typeof actionIcons)[ActionIconId]>,
  "ref"
> {
  name: ActionIconId;
}

export const sharedIconProps = {
  "aria-hidden": true,
  focusable: false,
  strokeWidth: 1.8,
} as const;

export function Icon({ name, ...props }: IconProps) {
  const LucideIcon = actionIcons[name];
  return <LucideIcon {...sharedIconProps} {...props} />;
}
