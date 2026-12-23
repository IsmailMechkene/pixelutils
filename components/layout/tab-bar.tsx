"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { Icon } from "@/components/ui/icon";
import type { ActionIconId } from "@/lib/icons/types";

import { OverlayTrigger } from "./overlay-trigger";

const itemClass =
  "pressable flex h-full w-full flex-col items-center justify-center gap-1 rounded-full text-tab font-medium aria-[current=page]:bg-mint aria-[current=page]:text-mint-ink";

function TabContent({ icon, label }: { icon: ActionIconId; label: string }) {
  return (
    <>
      <Icon className="size-5" name={icon} />
      {label}
    </>
  );
}

/** The main navigation on phones and small tablets. */
export function TabBar() {
  const pathname = usePathname() ?? "";
  const inTools =
    pathname.startsWith("/tools") || pathname.startsWith("/categories");

  return (
    <nav aria-label="Main" className="tab-bar">
      <ul className="grid h-full grid-cols-5">
        <li>
          <Link
            aria-current={pathname === "/" ? "page" : undefined}
            className={itemClass}
            href="/"
          >
            <TabContent icon="house" label="Home" />
          </Link>
        </li>
        <li>
          <Link
            aria-current={inTools ? "page" : undefined}
            className={itemClass}
            href="/tools"
          >
            <TabContent icon="layout-grid" label="Tools" />
          </Link>
        </li>
        <li>
          <OverlayTrigger className={itemClass} overlay="search">
            <TabContent icon="search" label="Search" />
          </OverlayTrigger>
        </li>
        <li>
          <OverlayTrigger className={itemClass} overlay="saved">
            <TabContent icon="star" label="Saved" />
          </OverlayTrigger>
        </li>
        <li>
          <OverlayTrigger className={itemClass} overlay="more">
            <TabContent icon="ellipsis" label="More" />
          </OverlayTrigger>
        </li>
      </ul>
    </nav>
  );
}
