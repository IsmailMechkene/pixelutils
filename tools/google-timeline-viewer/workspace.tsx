"use client";

import { useMemo, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { DateField } from "@/components/ui/date-field";
import { SegmentedControl } from "@/components/ui/fields";
import { Tabs } from "@/components/ui/tabs";
import { downloadBlob } from "@/lib/file-tools/download";
import type { FileToolStatus } from "@/lib/file-tools/types";

import { createCsv, createGpx, createKml, selectDays } from "./export";
import {
  dayMs,
  formatClock,
  formatDay,
  formatDistance,
  formatDuration,
  getLocalDay,
  getMonthTotals,
  getPlaceName,
  getRoute,
  parseDay,
  summarizeDay,
  TimelineError,
  type Day,
  type DistanceUnit,
  type Timeline,
  type TimelineItem,
} from "./logic";
import { openTimeline, type OpenedTimeline } from "./reader";
import { RouteDrawing } from "./route-drawing";

const maxFileBytes = 4 * 1024 * 1024 * 1024;
/** More positions than this do not fit in one text in every browser. */
const maxExportPoints = 2_000_000;

const longDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "full",
  timeZone: "UTC",
});
const monthName = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function getMonthName(month: string) {
  return monthName.format(new Date(`${month}-01T00:00:00Z`));
}

function plural(count: number, word: string) {
  return `${count.toLocaleString("en")} ${word}${count === 1 ? "" : "s"}`;
}

function describeDay(timeline: Timeline, day: Day, unit: DistanceUnit) {
  const { visits, trips, meters } = summarizeDay(timeline, day);
  if (timeline.pointsOnly) return `About ${formatDistance(meters, unit)}`;
  return [
    plural(visits, "place"),
    plural(trips, "trip"),
    ...(trips > 0 ? [formatDistance(meters, unit)] : []),
  ].join(", ");
}

function describeTimes(item: TimelineItem, day: number) {
  const start =
    getLocalDay(item.start, item.startOffset) < day
      ? "Earlier day"
      : formatClock(item.start, item.startOffset);
  const end =
    getLocalDay(item.end, item.endOffset) > day
      ? "next day"
      : formatClock(item.end, item.endOffset);
  return `${start} to ${end}`;
}

function DayItem({
  item,
  day,
  unit,
}: {
  item: TimelineItem;
  day: number;
  unit: DistanceUnit;
}) {
  const isVisit = item.kind === "visit";
  const details = isVisit
    ? [
        item.name && item.address,
        item.nested && "Inside the place above",
        !item.name && item.placeId && `Google place ID ${item.placeId}`,
      ]
    : [`${item.estimated ? "About " : ""}${formatDistance(item.meters, unit)}`];
  return (
    <li className="rounded-control bg-canvas p-3 pl-4">
      <p className="text-sm text-ink-muted tabular-nums">
        {describeTimes(item, day)} · {formatDuration(item.end - item.start)}
      </p>
      <p className="mt-0.5 text-base font-medium wrap-anywhere">
        {isVisit ? getPlaceName(item) : item.mode}
      </p>
      <p className="mt-0.5 text-sm wrap-anywhere text-ink-muted">
        {details.filter(Boolean).join(" · ")}
      </p>
    </li>
  );
}

interface ViewProps {
  timeline: Timeline;
  unit: DistanceUnit;
}

function DaysView({
  timeline,
  unit,
  chosen,
  onChoose,
}: ViewProps & { chosen: number; onChoose: (day: number) => void }) {
  const { days } = timeline;
  const current = days.find(({ day }) => day === chosen);
  const before = days.findLast(({ day }) => day < chosen);
  const after = days.find(({ day }) => day > chosen);
  const month = formatDay(chosen).slice(0, 7);
  const inMonth = useMemo(
    () => days.filter(({ day }) => formatDay(day).startsWith(month)),
    [days, month],
  );
  const route = useMemo(
    () => (current ? getRoute(timeline, current) : []),
    [timeline, current],
  );
  const places =
    current?.items.flatMap((item) =>
      item.kind === "visit" && item.point ? [item.point] : [],
    ) ?? [];

  return (
    <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <DateField
          id="timeline-day"
          label="Go to a date"
          onChange={(value) => {
            const day = parseDay(value);
            if (day !== undefined) onChoose(day);
          }}
          value={formatDay(chosen)}
        />
        <div className="mt-3">
          <ToolActions label="Move between days">
            <ActionButton
              disabled={!before}
              onClick={() => before && onChoose(before.day)}
            >
              Previous day
            </ActionButton>
            <ActionButton
              disabled={!after}
              onClick={() => after && onChoose(after.day)}
            >
              Next day
            </ActionButton>
          </ToolActions>
        </div>
      </div>

      <section aria-labelledby="timeline-day-title">
        <h2 className="content-title" id="timeline-day-title">
          {longDate.format(new Date(chosen * dayMs))}
        </h2>
        <p aria-live="polite" className="mt-1 text-sm text-ink-muted">
          {current
            ? describeDay(timeline, current, unit)
            : "Your export has nothing for this day."}
        </p>
        {current ? (
          <>
            <RouteDrawing
              label={`Line drawing of the route on ${longDate.format(new Date(chosen * dayMs))}`}
              places={places}
              route={route}
            />
            <ul className="mt-3 grid gap-2">
              {current.items.map((item, index) => (
                <DayItem day={chosen} item={item} key={index} unit={unit} />
              ))}
            </ul>
          </>
        ) : null}
      </section>

      {inMonth.length > 1 ? (
        <section aria-labelledby="timeline-month-title">
          <h2 className="content-title" id="timeline-month-title">
            All days in {getMonthName(month)}
          </h2>
          <ul className="mt-3 grid gap-2">
            {inMonth.map((day) => (
              <li key={day.day}>
                <button
                  aria-current={day.day === chosen ? "date" : undefined}
                  className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-4 rounded-control bg-canvas px-4 py-2 text-left aria-[current=date]:bg-panel-muted"
                  onClick={() => onChoose(day.day)}
                  type="button"
                >
                  <span className="font-medium">
                    {longDate.format(new Date(day.day * dayMs))}
                  </span>
                  <span className="text-sm text-ink-muted">
                    {describeDay(timeline, day, unit)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function MonthsView({ timeline, unit }: ViewProps) {
  const { months, modes } = useMemo(() => getMonthTotals(timeline), [timeline]);
  const cell = "px-3 py-2 text-right whitespace-nowrap tabular-nums";
  return (
    <section aria-labelledby="timeline-totals-title" className="mt-6">
      <h2 className="content-title" id="timeline-totals-title">
        Distance per month
      </h2>
      <div
        aria-label="Distance per month and travel mode"
        className="mt-3 max-h-112 overflow-auto rounded-control bg-canvas"
        role="region"
        // Keyboard users need focus to scroll wide tables.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      >
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              <th className="px-3 py-2 text-left font-medium" scope="col">
                Month
              </th>
              {["All", ...modes].map((heading) => (
                <th className={`${cell} font-medium`} key={heading} scope="col">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map(({ month, meters, byMode }) => (
              <tr className="border-t border-line" key={month}>
                <th
                  className="px-3 py-2 text-left font-normal whitespace-nowrap"
                  scope="row"
                >
                  {getMonthName(month)}
                </th>
                <td className={cell}>{formatDistance(meters, unit)}</td>
                {modes.map((mode) => {
                  const value = byMode.get(mode);
                  return (
                    <td className={cell} key={mode}>
                      {value === undefined ? "" : formatDistance(value, unit)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        Google measures these distances with a phone and guesses the travel
        mode. Check them before you use them for taxes or expenses.
      </p>
    </section>
  );
}

function DownloadsView({ timeline, unit }: ViewProps) {
  const { days } = timeline;
  const [from, setFrom] = useState(() => formatDay(days[0].day));
  const [to, setTo] = useState(() => formatDay(days[days.length - 1].day));
  const [error, setError] = useState("");

  function download(kind: "csv" | "gpx" | "kml") {
    const first = parseDay(from);
    const last = parseDay(to);
    if (first === undefined || last === undefined || first > last) {
      setError("Choose a first date that is not after the last date.");
      return;
    }
    const chosen = selectDays(timeline, first, last);
    if (chosen.length === 0) {
      setError("Your export has nothing between these dates.");
      return;
    }
    const points = chosen.reduce(
      (sum, { ranges }) =>
        sum + ranges.reduce((total, [start, end]) => total + end - start, 0),
      0,
    );
    if (points > maxExportPoints) {
      setError(
        "This range has too many positions for one file. Choose a shorter range, for example one year.",
      );
      return;
    }
    setError("");
    const text =
      kind === "csv"
        ? createCsv(timeline, first, last, unit)
        : kind === "gpx"
          ? createGpx(timeline, first, last)
          : createKml(timeline, first, last);
    const type = {
      csv: "text/csv;charset=utf-8",
      gpx: "application/gpx+xml",
      kml: "application/vnd.google-earth.kml+xml",
    }[kind];
    downloadBlob(new Blob([text], { type }), `timeline-${from}-${to}.${kind}`);
  }

  return (
    <section aria-labelledby="timeline-download-title" className="mt-6">
      <h2 className="content-title" id="timeline-download-title">
        Download a range
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <DateField
          id="timeline-from"
          label="First day"
          onChange={setFrom}
          value={from}
        />
        <DateField
          id="timeline-to"
          label="Last day"
          onChange={setTo}
          value={to}
        />
      </div>
      <div className="mt-4">
        <ToolActions label="Download the range">
          <ActionButton onClick={() => download("csv")} tone="primary">
            Download CSV
          </ActionButton>
          <ActionButton onClick={() => download("gpx")}>
            Download GPX
          </ActionButton>
          <ActionButton onClick={() => download("kml")}>
            Download KML
          </ActionButton>
        </ToolActions>
      </div>
      {error ? (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      ) : null}
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        CSV opens in Excel and suits a mileage log. GPX and KML hold the routes
        for map apps such as Google Earth. These files show where you have been,
        so take care where you upload them.
      </p>
    </section>
  );
}

function OpenedView({ opened }: { opened: OpenedTimeline }) {
  const { timeline, damaged } = opened;
  const [unit, setUnit] = useState<DistanceUnit>(() =>
    /^en-(US|GB|LR)/i.test(navigator.language) ? "mi" : "km",
  );
  const [chosen, setChosen] = useState(
    () => timeline.days[timeline.days.length - 1].day,
  );
  const view = { timeline, unit };
  return (
    <>
      {damaged ? (
        <ToolNotice title="Part of the file could not be read" tone="warning">
          The end is missing or some entries are damaged. Export or download the
          file again if you miss something here.
        </ToolNotice>
      ) : null}
      {timeline.pointsOnly ? (
        <ToolNotice title="Only positions, no visits or trips">
          This file holds raw positions. The tool can draw each day and estimate
          the distance, but it cannot name places or travel modes.
        </ToolNotice>
      ) : null}
      {timeline.usedDeviceZone ? (
        <ToolNotice title="Times are in the zone of this device">
          This export gives times without a time zone. Days in other countries
          may therefore be off by some hours.
        </ToolNotice>
      ) : null}
      <SegmentedControl
        label="Distances in"
        onChange={setUnit}
        options={[
          { value: "km", label: "Kilometers" },
          { value: "mi", label: "Miles" },
        ]}
        value={unit}
      />
      <Tabs
        label="Views of your timeline"
        tabs={[
          {
            label: "Days",
            content: (
              <DaysView {...view} chosen={chosen} onChoose={setChosen} />
            ),
          },
          { label: "Months", content: <MonthsView {...view} /> },
          { label: "Download", content: <DownloadsView {...view} /> },
        ]}
      />
    </>
  );
}

// Where a person has been is private, so this tool keeps no history.
export default function GoogleTimelineViewerWorkspace() {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [opened, setOpened] = useState<OpenedTimeline>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<number>();
  const latestRequest = useRef(0);

  function reset(nextFiles: readonly File[] = []) {
    latestRequest.current += 1;
    setFiles(nextFiles);
    setOpened(undefined);
    setError("");
    setProgress(undefined);
    setStatus(nextFiles.length > 0 ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFiles(nextFiles: readonly File[]) {
    const request = reset(nextFiles);
    if (nextFiles.length === 0) return;
    const isCancelled = () => request !== latestRequest.current;
    try {
      const next = await openTimeline(
        nextFiles,
        (percent) => {
          if (!isCancelled()) setProgress(percent);
        },
        isCancelled,
      );
      if (isCancelled()) return;
      setOpened(next);
      setStatus("success");
    } catch (cause) {
      if (isCancelled()) return;
      setError(
        cause instanceof TimelineError
          ? cause.message
          : "This file could not be read. Save it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  const timeline = opened?.timeline;

  return (
    <div>
      <FilePicker
        description="Timeline.json, location-history.json, or older Google Takeout files, also as a ZIP."
        disabled={status === "processing"}
        expectedOutput="A list of your days, distances per month, and downloads."
        files={files}
        label="Choose a Timeline export or drop it here"
        maxSizeBytes={maxFileBytes}
        multiple
        onFilesChange={openFiles}
      />
      <ProcessingStatus
        message={
          error ||
          (timeline
            ? `Opened ${timeline.format} with ${plural(timeline.days.length, "day")}${
                timeline.pointsOnly
                  ? ""
                  : ` and ${timeline.itemCount.toLocaleString("en")} visits and trips`
              }.`
            : status === "processing"
              ? "Reading your timeline"
              : undefined)
        }
        progress={progress}
        status={status}
      />

      {opened ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <OpenedView opened={opened} />
          <ToolActions label="Timeline actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
