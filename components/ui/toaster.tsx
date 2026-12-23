"use client";

import { useSyncExternalStore } from "react";

import { getToast, subscribeToToasts } from "@/lib/ui/toast";

import { Icon } from "./icon";

export function Toaster() {
  const toast = useSyncExternalStore(
    subscribeToToasts,
    getToast,
    () => undefined,
  );
  return (
    <div
      aria-atomic="true"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(var(--tab-bar-height)+1.5rem+var(--safe-bottom)+var(--keyboard-inset))] z-(--layer-toast) flex justify-center lg:bottom-8"
      role="status"
    >
      {toast ? (
        <p
          className="flex min-h-11 animate-[modal-in_var(--motion-standard)_var(--ease-standard)] items-center gap-2 rounded-full bg-mint py-2 pr-5 pl-2 text-sm font-medium text-mint-ink"
          key={toast.id}
        >
          <span className="grid size-7 place-items-center rounded-full bg-feature text-feature-ink">
            <Icon className="size-4" name="check" strokeWidth={2.5} />
          </span>
          {toast.text}
        </p>
      ) : null}
    </div>
  );
}
