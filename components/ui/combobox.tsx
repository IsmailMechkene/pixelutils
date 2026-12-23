"use client";

import {
  useEffect,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type RefObject,
} from "react";

import {
  getNextSelectIndex,
  type SelectNavigationKey,
} from "@/lib/ui/select-navigation";

/**
 * A text input that drives a list of options. The two halves are separate so
 * that the list, with everything it needs to render, can load on demand while
 * the input is ready at once.
 */
export type ComboboxKeyHandler = (event: KeyboardEvent) => void;

interface ComboboxInputProps extends Omit<
  ComponentProps<"input">,
  "onChange" | "value" | "list"
> {
  label: string;
  listId: string;
  activeOptionId?: string;
  keyHandlerRef: RefObject<ComboboxKeyHandler | undefined>;
  value: string;
  onChange: (value: string) => void;
}

export function ComboboxInput({
  label,
  listId,
  activeOptionId,
  keyHandlerRef,
  value,
  onChange,
  ...props
}: ComboboxInputProps) {
  return (
    <input
      aria-activedescendant={activeOptionId}
      aria-autocomplete="list"
      aria-controls={listId}
      aria-expanded="true"
      aria-label={label}
      autoCapitalize="none"
      autoComplete="off"
      autoCorrect="off"
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => keyHandlerRef.current?.(event)}
      role="combobox"
      spellCheck={false}
      type="search"
      value={value}
      {...props}
    />
  );
}

interface ComboboxOptions {
  count: number;
  /** The first option becomes active again whenever this changes. */
  resetKey: string;
  getOptionId: (index: number) => string;
  keyHandlerRef: RefObject<ComboboxKeyHandler | undefined>;
  onSelect: (index: number) => void;
  onActiveChange: (optionId: string | undefined) => void;
}

export function useComboboxOptions({
  count,
  resetKey,
  getOptionId,
  keyHandlerRef,
  onSelect,
  onActiveChange,
}: ComboboxOptions) {
  const [position, setPosition] = useState({ key: resetKey, index: 0 });
  const activeIndex =
    count === 0 ? -1 : position.key === resetKey ? position.index : 0;
  const activeId = activeIndex >= 0 ? getOptionId(activeIndex) : undefined;

  useEffect(() => {
    keyHandlerRef.current = (event) => {
      if (["ArrowDown", "ArrowUp"].includes(event.key)) {
        event.preventDefault();
        const index = getNextSelectIndex(
          activeIndex,
          count,
          event.key as SelectNavigationKey,
        );
        setPosition({ key: resetKey, index });
        document
          .getElementById(getOptionId(index))
          ?.scrollIntoView({ block: "nearest" });
      } else if (event.key === "Enter" && activeIndex >= 0) {
        event.preventDefault();
        onSelect(activeIndex);
      }
    };
    return () => {
      keyHandlerRef.current = undefined;
    };
  });

  useEffect(() => {
    onActiveChange(activeId);
  }, [activeId, onActiveChange]);

  return {
    activeIndex,
    setActiveIndex: (index: number) => setPosition({ key: resetKey, index }),
  };
}
