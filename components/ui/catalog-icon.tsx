import type { ComponentProps } from "react";

import { categoryIcons } from "@/lib/icons/category-icons";
import { toolIcons } from "@/lib/icons/tool-icons";
import type { CategoryIconId, ToolIconId } from "@/lib/icons/types";

import { sharedIconProps } from "./icon";

// Kept apart from Icon so that a client component with one small control does
// not pull the icon of every tool into the shared bundle.
type LucideProps = Omit<
  ComponentProps<(typeof toolIcons)[ToolIconId]>,
  "ref" | "name"
>;

export function ToolIcon({
  name,
  ...props
}: LucideProps & { name: ToolIconId }) {
  const LucideIcon = toolIcons[name];
  return <LucideIcon {...sharedIconProps} {...props} />;
}

export function CategoryIcon({
  name,
  ...props
}: LucideProps & { name: CategoryIconId }) {
  const LucideIcon = categoryIcons[name];
  return <LucideIcon {...sharedIconProps} {...props} />;
}
