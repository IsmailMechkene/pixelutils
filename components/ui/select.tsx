"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

import { Icon } from "@/components/ui/icon";
import {
  findSelectOptionByPrefix,
  getNextSelectIndex,
  type SelectNavigationKey,
} from "@/lib/ui/select-navigation";

import { Popup } from "./popup";

export interface SelectOption<Value extends string> {
  readonly value: Value;
  readonly label: string;
  readonly description?: string;
}

interface SelectProps<Value extends string> {
  id: string;
  label: string;
  value: Value;
  options: readonly SelectOption<Value>[];
  onChange: (value: Value) => void;
  className?: string;
  description?: string;
  disabled?: boolean;
}

const navigationKeys: readonly SelectNavigationKey[] = [
  "ArrowDown",
  "ArrowUp",
  "Home",
  "End",
];

export function Select<Value extends string>({
  id,
  label,
  value,
  options,
  onChange,
  className = "",
  description,
  disabled = false,
}: SelectProps<Value>) {
  const optionId = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;
  const descriptionId = description ? `${id}-description` : undefined;
  const listboxId = `${id}-listbox`;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const typeaheadRef = useRef("");
  const typeaheadTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(selectedIndex);

  useEffect(() => () => clearTimeout(typeaheadTimerRef.current), []);

  useEffect(() => {
    if (!isOpen) return;
    document
      .getElementById(`${optionId}-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen, optionId]);

  function open(index: number) {
    setActiveIndex(index);
    setIsOpen(true);
  }

  function commit(index: number) {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setIsOpen(false);
    buttonRef.current?.focus();
  }

  function findByTyping(key: string, from: number) {
    typeaheadRef.current += key;
    clearTimeout(typeaheadTimerRef.current);
    typeaheadTimerRef.current = setTimeout(() => {
      typeaheadRef.current = "";
    }, 650);
    return findSelectOptionByPrefix(
      options.map((option) => option.label),
      typeaheadRef.current,
      from,
    );
  }

  function handleKeyDown(event: KeyboardEvent) {
    const from = isOpen ? activeIndex : selectedIndex;
    const isTyping =
      event.key.length === 1 &&
      event.key !== " " &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey;

    if (navigationKeys.includes(event.key as SelectNavigationKey)) {
      event.preventDefault();
      open(
        isOpen
          ? getNextSelectIndex(
              from,
              options.length,
              event.key as SelectNavigationKey,
            )
          : from,
      );
    } else if (isTyping) {
      const match = findByTyping(event.key, from);
      if (match >= 0) open(match);
    } else if (isOpen && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      commit(activeIndex);
    } else if (isOpen && event.key === "Tab") {
      setIsOpen(false);
    }
  }

  return (
    <div className={`relative min-w-0 ${className}`}>
      <span className="field-label" id={labelId}>
        {label}
      </span>
      <button
        aria-controls={isOpen ? listboxId : undefined}
        aria-describedby={descriptionId}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-labelledby={`${labelId} ${valueId}`}
        className="field mt-2 flex items-center justify-between gap-3 text-left"
        disabled={disabled}
        id={id}
        onClick={() => (isOpen ? setIsOpen(false) : open(selectedIndex))}
        onKeyDown={handleKeyDown}
        ref={buttonRef}
        type="button"
      >
        <span className="truncate" id={valueId}>
          {options[selectedIndex]?.label}
        </span>
        <Icon
          className={`size-5 shrink-0 text-ink-subtle transition-transform ${isOpen ? "rotate-180" : ""}`}
          name="chevron-down"
        />
      </button>
      {description ? (
        <p className="field-help" id={descriptionId}>
          {description}
        </p>
      ) : null}

      <Popup
        onClose={() => setIsOpen(false)}
        open={isOpen}
        title={label}
        triggerRef={buttonRef}
      >
        <div
          aria-activedescendant={`${optionId}-${activeIndex}`}
          aria-labelledby={labelId}
          className="outline-none"
          data-autofocus
          id={listboxId}
          onKeyDown={handleKeyDown}
          role="listbox"
          tabIndex={0}
        >
          {options.map((option, index) => {
            const selected = option.value === value;
            return (
              <button
                aria-selected={selected}
                className={`flex min-h-13 w-full items-center justify-between gap-3 rounded-control px-4 py-2.5 text-left text-base sm:min-h-11 sm:text-sm ${
                  index === activeIndex ? "bg-panel-muted" : ""
                } ${selected ? "font-medium" : ""}`}
                id={`${optionId}-${index}`}
                key={option.value}
                onClick={() => commit(index)}
                onMouseEnter={() => setActiveIndex(index)}
                role="option"
                tabIndex={-1}
                type="button"
              >
                <span className="min-w-0">
                  <span className="block">{option.label}</span>
                  {option.description ? (
                    <span className="mt-0.5 block text-sm font-normal text-ink-subtle">
                      {option.description}
                    </span>
                  ) : null}
                </span>
                {selected ? (
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-mint text-mint-ink">
                    <Icon className="size-3.5" name="check" strokeWidth={3} />
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </Popup>
    </div>
  );
}
