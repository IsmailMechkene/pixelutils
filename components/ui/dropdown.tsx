"use client";

import { useRef, useState, type ReactNode } from "react";

import type { ActionIconId } from "@/lib/icons/types";

import { Button, IconButton, type ButtonTone } from "./button";
import { Icon } from "./icon";
import { Popup } from "./popup";

interface DropdownProps {
  label: string;
  /** Shows only this icon on the trigger. */
  icon?: ActionIconId;
  className?: string;
  triggerClassName?: string;
  tone?: ButtonTone;
  children: (close: () => void) => ReactNode;
}

/** A button that reveals links or controls. Escape and outside clicks close it. */
export function Dropdown({
  label,
  icon,
  className = "right-0 w-64",
  triggerClassName,
  tone,
  children,
}: DropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const trigger = {
    "aria-expanded": isOpen,
    className: triggerClassName,
    onClick: () => setIsOpen((open) => !open),
    ref: triggerRef,
  };

  return (
    <div className="relative">
      {icon ? (
        <IconButton icon={icon} label={label} tone={tone} {...trigger} />
      ) : (
        <Button tone="quiet" {...trigger}>
          <span className="flex items-center gap-1.5">
            {label}
            <Icon
              className={`size-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
              name="chevron-down"
            />
          </span>
        </Button>
      )}
      <Popup
        className={className}
        onClose={() => setIsOpen(false)}
        open={isOpen}
        title={label}
        triggerRef={triggerRef}
      >
        {children(() => setIsOpen(false))}
      </Popup>
    </div>
  );
}
