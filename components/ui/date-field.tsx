"use client";

/* eslint-disable jsx-a11y/no-noninteractive-element-to-interactive-role -- The ARIA date picker pattern gives the calendar table the grid role. */

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import {
  addDays,
  addMonths,
  formatDate,
  formatDateInput,
  formatTimeInput,
  maximumYear,
  minimumYear,
  monthGrid,
  monthNames,
  parseDate,
  splitDateTime,
  weekdayNames,
  type CalendarDate,
} from "@/lib/ui/calendar";

import { Button, IconButton } from "./button";
import { Popup } from "./popup";

interface DateFieldProps {
  id: string;
  label: string;
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with `withTime`. */
  value: string;
  onChange: (value: string) => void;
  withTime?: boolean;
  describedBy?: string;
  invalid?: boolean;
  className?: string;
}

function localToday(): CalendarDate {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  };
}

/** A date that can be typed or picked from a calendar. */
export function DateField({
  id,
  label,
  value,
  onChange,
  withTime = false,
  describedBy,
  invalid = false,
  className = "",
}: DateFieldProps) {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { date, time } = withTime
    ? splitDateTime(value)
    : { date: value, time: "" };
  const popoverId = `${id}-calendar`;

  function change(nextDate: string, nextTime: string) {
    if (!withTime) onChange(nextDate);
    else onChange(nextDate || nextTime ? `${nextDate}T${nextTime}` : "");
  }

  return (
    <div className={`relative min-w-0 ${className}`}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div
        className="field mt-2 flex items-center gap-2 pr-1"
        data-invalid={invalid || undefined}
      >
        <input
          aria-describedby={describedBy}
          aria-invalid={invalid}
          autoComplete="off"
          className="h-12 w-full min-w-0 flex-1 bg-transparent text-base tabular-nums outline-none placeholder:text-ink-subtle"
          id={id}
          inputMode="numeric"
          onChange={(event) => {
            const text = event.target.value;
            // Leave the text alone while characters are being deleted.
            change(
              text.length < date.length ? text : formatDateInput(text),
              time,
            );
          }}
          placeholder="YYYY-MM-DD"
          value={date}
        />
        {withTime ? (
          <input
            aria-label={`${label}: time`}
            autoComplete="off"
            className="h-12 w-16 bg-transparent text-base tabular-nums outline-none placeholder:text-ink-subtle"
            inputMode="numeric"
            onChange={(event) => {
              const text = event.target.value;
              change(
                date,
                text.length < time.length ? text : formatTimeInput(text),
              );
            }}
            placeholder="HH:MM"
            value={time}
          />
        ) : null}
        <IconButton
          aria-controls={isOpen ? popoverId : undefined}
          aria-expanded={isOpen}
          aria-haspopup="dialog"
          icon="calendar"
          label={`Open calendar for ${label.toLowerCase()}`}
          onClick={() => setIsOpen((open) => !open)}
          ref={triggerRef}
          tone="quiet"
        />
      </div>
      <Popup
        className="right-0 w-88 max-w-[calc(100vw-2rem)]"
        id={popoverId}
        onClose={() => setIsOpen(false)}
        open={isOpen}
        role="dialog"
        title={label}
        triggerRef={triggerRef}
      >
        <Calendar
          onPick={(picked) => {
            change(formatDate(picked), time || (withTime ? "12:00" : ""));
            setIsOpen(false);
            triggerRef.current?.focus();
          }}
          selected={parseDate(date)}
        />
      </Popup>
    </div>
  );
}

interface CalendarProps {
  selected?: CalendarDate;
  onPick: (date: CalendarDate) => void;
}

function Calendar({ selected, onPick }: CalendarProps) {
  const [today] = useState(localToday);
  const [focused, setFocused] = useState(selected ?? today);
  const [choosingYear, setChoosingYear] = useState(false);
  const gridRef = useRef<HTMLTableElement>(null);
  const moveFocus = useRef(false);
  const focusedText = formatDate(focused);
  const selectedText = selected && formatDate(selected);
  const todayText = formatDate(today);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    gridRef.current
      ?.querySelector<HTMLElement>(`[data-date="${focusedText}"]`)
      ?.focus();
  }, [focusedText]);

  function show(date: CalendarDate) {
    if (date.year >= minimumYear && date.year <= maximumYear) setFocused(date);
  }

  function handleKeyDown(event: KeyboardEvent) {
    const weekday = new Date(
      Date.UTC(focused.year, focused.month - 1, focused.day),
    ).getUTCDay();
    const moves: Record<string, () => CalendarDate> = {
      ArrowLeft: () => addDays(focused, -1),
      ArrowRight: () => addDays(focused, 1),
      ArrowUp: () => addDays(focused, -7),
      ArrowDown: () => addDays(focused, 7),
      Home: () => addDays(focused, -((weekday + 6) % 7)),
      End: () => addDays(focused, 6 - ((weekday + 6) % 7)),
      PageUp: () => addMonths(focused, event.shiftKey ? -12 : -1),
      PageDown: () => addMonths(focused, event.shiftKey ? 12 : 1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    moveFocus.current = true;
    show(move());
  }

  return (
    <div className="p-1">
      <div className="flex items-center justify-between gap-2">
        <IconButton
          icon="chevron-left"
          label="Previous month"
          onClick={() => show(addMonths(focused, -1))}
          tone="quiet"
        />
        <Button
          aria-expanded={choosingYear}
          aria-label={`${monthNames[focused.month - 1]} ${focused.year}, choose a year`}
          className="text-base"
          onClick={() => setChoosingYear((open) => !open)}
          tone="quiet"
        >
          {monthNames[focused.month - 1]} {focused.year}
        </Button>
        <IconButton
          icon="chevron-right"
          label="Next month"
          onClick={() => show(addMonths(focused, 1))}
          tone="quiet"
        />
      </div>

      {choosingYear ? (
        <YearList
          onPick={(year) => {
            setFocused(addMonths(focused, (year - focused.year) * 12));
            setChoosingYear(false);
          }}
          year={focused.year}
        />
      ) : (
        <table
          aria-label={`${monthNames[focused.month - 1]} ${focused.year}`}
          className="mt-1 w-full table-fixed"
          onKeyDown={handleKeyDown}
          ref={gridRef}
          role="grid"
        >
          <thead>
            <tr>
              {weekdayNames.map((name) => (
                <th
                  abbr={name}
                  className="h-9 text-xs font-medium text-ink-subtle"
                  key={name}
                  scope="col"
                >
                  {name.slice(0, 2)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {monthGrid(focused.year, focused.month).map((week, weekIndex) => (
              <tr key={`${focused.month}-${weekIndex}`}>
                {week.map((day, dayIndex) => {
                  if (!day) return <td key={`blank-${dayIndex}`} />;
                  const date = {
                    year: focused.year,
                    month: focused.month,
                    day,
                  };
                  const text = formatDate(date);
                  return (
                    <td
                      aria-selected={text === selectedText}
                      className="p-0 text-center"
                      key={text}
                    >
                      <button
                        aria-current={text === todayText ? "date" : undefined}
                        aria-label={`${day} ${monthNames[focused.month - 1]} ${focused.year}`}
                        className={`pressable mx-auto grid size-11 place-items-center rounded-full text-base tabular-nums ${
                          text === selectedText
                            ? "bg-accent text-accent-ink"
                            : text === todayText
                              ? "bg-accent-soft"
                              : "hover:bg-panel-muted"
                        }`}
                        data-autofocus={text === focusedText || undefined}
                        data-date={text}
                        onClick={() => onPick(date)}
                        tabIndex={text === focusedText ? 0 : -1}
                        type="button"
                      >
                        {day}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Button
        className="mt-2 w-full"
        onClick={() => onPick(today)}
        size="large"
      >
        Today
      </Button>
    </div>
  );
}

function YearList({
  year,
  onPick,
}: {
  year: number;
  onPick: (year: number) => void;
}) {
  const currentRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    currentRef.current?.scrollIntoView({ block: "center" });
    currentRef.current?.focus();
  }, []);

  return (
    <div
      aria-label="Years"
      className="mt-1 grid max-h-72 grid-cols-4 gap-1 overflow-y-auto overscroll-contain"
      role="group"
    >
      {Array.from(
        { length: maximumYear - minimumYear + 1 },
        (_, index) => maximumYear - index,
      ).map((option) => (
        <button
          aria-pressed={option === year}
          className="pressable min-h-11 rounded-full text-base tabular-nums hover:bg-panel-muted aria-pressed:bg-accent aria-pressed:text-accent-ink"
          key={option}
          onClick={() => onPick(option)}
          ref={option === year ? currentRef : undefined}
          type="button"
        >
          {option}
        </button>
      ))}
    </div>
  );
}
