/** Turns the entries of all Google location exports into one timeline. */

import { asObject, getDistance, getLength, readPoint, type Point } from "./geo";

export class TimelineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TimelineError";
  }
}

export interface Visit {
  readonly kind: "visit";
  readonly start: number;
  readonly end: number;
  /** Minutes that local time is ahead of UTC. */
  readonly startOffset: number;
  readonly endOffset: number;
  /** Empty in the newer exports, which leave out the names of places. */
  readonly name: string;
  readonly address: string;
  readonly placeId: string;
  readonly point?: Point;
  /** A stop inside a larger place, such as a shop in a shopping centre. */
  readonly nested: boolean;
}

export interface Trip {
  readonly kind: "trip";
  readonly start: number;
  readonly end: number;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly mode: string;
  readonly meters: number;
  /** The file had no distance, so it was measured along the known points. */
  readonly estimated: boolean;
  readonly path: readonly Point[];
}

export type TimelineItem = Visit | Trip;

export interface TimedPoint extends Point {
  readonly time: number;
}

export interface Day {
  /** Days since 1 January 1970, in local time. */
  readonly day: number;
  readonly items: readonly TimelineItem[];
  /** Ranges in the list of points, end not included. */
  readonly ranges: readonly (readonly [from: number, to: number])[];
}

export interface Timeline {
  readonly format: string;
  readonly days: readonly Day[];
  readonly points: PointList;
  readonly itemCount: number;
  /** Some times had no time zone, so the one of this device was used. */
  readonly usedDeviceZone: boolean;
  /** True for exports that hold positions, but no visits or trips. */
  readonly pointsOnly: boolean;
}

export const timelineLists = {
  ios: "",
  android: "semanticSegments",
  takeout: "timelineObjects",
  records: "locations",
  signals: "rawSignals",
} as const;

export const wantedLists: ReadonlySet<string> = new Set(
  Object.values(timelineLists),
);

const formats: Readonly<Record<string, string>> = {
  [timelineLists.ios]: "a Timeline export from an iPhone",
  [timelineLists.android]: "a Timeline export from an Android phone",
  [timelineLists.takeout]:
    "an older Google Takeout export with visits and trips",
  [timelineLists.records]: "an older Google Takeout export with raw positions",
  [timelineLists.signals]: "a Timeline export with raw positions only",
};

export const dayMs = 86_400_000;
const minuteMs = 60_000;
/** The year 2100. Later times are damaged and would break date functions. */
const maxTime = 4_102_444_800_000;
const maxItems = 3_000_000;
const maxPoints = 10_000_000;
/** Nobody stays longer in one entry. Longer ones come from damaged times. */
const maxItemDays = 400;

/** Positions in number arrays, because objects would need too much memory. */
export class PointList {
  length = 0;
  times = new Float64Array(1024);
  lats = new Float64Array(1024);
  lngs = new Float64Array(1024);

  add(time: number, { lat, lng }: Point) {
    if (this.length >= maxPoints) return;
    if (this.length === this.times.length) {
      for (const key of ["times", "lats", "lngs"] as const) {
        const larger = new Float64Array(this.length * 2);
        larger.set(this[key]);
        this[key] = larger;
      }
    }
    this.times[this.length] = time;
    this.lats[this.length] = lat;
    this.lngs[this.length] = lng;
    this.length += 1;
  }

  get(index: number): TimedPoint {
    return {
      time: this.times[index],
      lat: this.lats[index],
      lng: this.lngs[index],
    };
  }

  sort() {
    let isSorted = true;
    for (let index = 1; index < this.length && isSorted; index += 1) {
      isSorted = this.times[index] >= this.times[index - 1];
    }
    if (isSorted) return;
    const { times } = this;
    const order = Uint32Array.from(
      { length: this.length },
      (_, index) => index,
    );
    order.sort((a, b) => times[a] - times[b]);
    for (const key of ["times", "lats", "lngs"] as const) {
      const old = this[key];
      this[key] = Float64Array.from(order, (index) => old[index]);
    }
  }
}

interface Moment {
  readonly time: number;
  readonly offset?: number;
}

function readNumber(value: unknown): number | undefined {
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number)
    ? number
    : undefined;
}

/** Reads ISO times and counts of seconds or milliseconds. */
export function readMoment(value: unknown): Moment | undefined {
  const count = readNumber(value);
  if (count !== undefined) {
    const time = count < 1e11 ? count * 1000 : count;
    return time > 0 && time < maxTime ? { time } : undefined;
  }
  if (typeof value !== "string") return undefined;
  const time = Date.parse(value);
  if (!(time > 0 && time < maxTime)) return undefined;
  const zone = /([+-])(\d{2}):?(\d{2})$/.exec(value);
  if (!zone) return { time };
  const minutes = Number(zone[2]) * 60 + Number(zone[3]);
  return { time, offset: zone[1] === "-" ? -minutes : minutes };
}

function readText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

const modes: Readonly<Record<string, string>> = {
  IN_PASSENGER_VEHICLE: "Car",
  IN_CAR: "Car",
  DRIVE: "Car",
  IN_ROAD_VEHICLE: "Car",
  IN_VEHICLE: "Vehicle",
  WALK: "Walking",
  WALKING: "Walking",
  ON_FOOT: "Walking",
  RUNNING: "Running",
  BICYCLE: "Cycling",
  CYCLING: "Cycling",
  ON_BICYCLE: "Cycling",
  MOTORCYCLING: "Motorcycle",
  IN_BUS: "Bus",
  IN_TRAIN: "Train",
  IN_RAIL_VEHICLE: "Train",
  IN_SUBWAY: "Subway",
  IN_TRAM: "Tram",
  IN_FERRY: "Ferry",
  IN_TAXI: "Taxi",
  FLYING: "Flight",
  UNKNOWN: "Unknown",
  UNKNOWN_ACTIVITY_TYPE: "Unknown",
};

/** "IN_PASSENGER_VEHICLE" and "in passenger vehicle" both mean a car. */
export function readMode(value: unknown) {
  const key = readText(value)
    .toUpperCase()
    .replace(/[^A-Z]+/g, "_");
  if (!key) return "Unknown";
  const known = modes[key];
  if (known) return known;
  const words = key.replace(/^IN_/, "").replace(/_/g, " ").toLowerCase();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 40);
}

function readPlaceLabel(value: unknown) {
  const type = readText(value)
    .toUpperCase()
    .replace(/^TYPE_/, "");
  if (type === "HOME" || type === "WORK") {
    return type === "HOME" ? "Home" : "Work";
  }
  if (type === "INFERRED_HOME") return "Home (Google's guess)";
  return type === "INFERRED_WORK" ? "Work (Google's guess)" : "";
}

/** Collects the entries of one or more files. */
export class TimelineBuilder {
  private readonly items: TimelineItem[] = [];
  private readonly known = new Set<string>();
  private readonly points = new PointList();
  private readonly signals = new PointList();
  private readonly seenLists = new Set<string>();
  private last?: TimedPoint;
  private usedDeviceZone = false;
  /** Entries that could not be read. */
  damaged = 0;

  constructor(
    /** Minutes that this device's clock is ahead of UTC at a time. */
    private readonly getDeviceOffset: (time: number) => number,
  ) {}

  get hasItems() {
    return this.items.length > 0;
  }

  add(list: string, json: string) {
    let entry: Readonly<Record<string, unknown>>;
    try {
      entry = asObject(JSON.parse(json));
    } catch {
      this.damaged += 1;
      return;
    }
    if (list === timelineLists.records) this.addRecord(entry);
    else if (list === timelineLists.signals) this.addSignal(entry);
    else if (list === timelineLists.takeout) {
      this.addTakeoutVisit(asObject(entry.placeVisit), false);
      this.addTakeoutTrip(asObject(entry.activitySegment));
    } else this.addSegment(list, entry);
  }

  private addItem(
    start: Moment | undefined,
    end: Moment | undefined,
    create: (
      times: Pick<Visit, "start" | "end" | "startOffset" | "endOffset">,
    ) => TimelineItem,
    list: string,
  ) {
    if (!start || this.items.length >= maxItems) return;
    const last = end && end.time >= start.time ? end : start;
    if (last.time - start.time > maxItemDays * dayMs) return;
    if (start.offset === undefined) this.usedDeviceZone = true;
    const startOffset = start.offset ?? this.getDeviceOffset(start.time);
    const item = create({
      start: start.time,
      end: last.time,
      startOffset,
      endOffset:
        last.offset ??
        (start.offset === undefined
          ? this.getDeviceOffset(last.time)
          : startOffset),
    });
    // The same month is often in two files.
    const key = `${item.kind}${item.start}/${item.end}${item.kind === "visit" ? item.placeId : ""}`;
    if (this.known.has(key)) return;
    this.known.add(key);
    this.seenLists.add(list);
    this.items.push(item);
  }

  /** The formats that phones write now, for Android and iPhone. */
  private addSegment(list: string, entry: Readonly<Record<string, unknown>>) {
    const withZone = (value: unknown, minutes: unknown) => {
      const moment = readMoment(value);
      const offset = readNumber(minutes);
      // Android gives the zone of the place apart from the time.
      return moment && offset !== undefined && Math.abs(offset) <= 15 * 60
        ? { ...moment, offset }
        : moment;
    };
    const start = withZone(
      entry.startTime,
      entry.startTimeTimezoneUtcOffsetMinutes,
    );
    const end = withZone(entry.endTime, entry.endTimeTimezoneUtcOffsetMinutes);

    if (Array.isArray(entry.timelinePath)) {
      this.seenLists.add(list);
      for (const value of entry.timelinePath) {
        const step = asObject(value);
        const point = readPoint(step.point);
        const minutes = readNumber(step.durationMinutesOffsetFromStartTime);
        const time =
          readMoment(step.time)?.time ??
          (start && minutes !== undefined
            ? start.time + minutes * minuteMs
            : undefined);
        if (point && time !== undefined) this.points.add(time, point);
      }
    } else if (entry.visit) {
      const visit = asObject(entry.visit);
      const place = asObject(visit.topCandidate);
      this.addItem(
        start,
        end,
        (times) => ({
          kind: "visit",
          ...times,
          name: readText(place.name) || readPlaceLabel(place.semanticType),
          address: "",
          placeId: readText(place.placeId) || readText(place.placeID),
          point: readPoint(place.placeLocation),
          nested: (readNumber(visit.hierarchyLevel) ?? 0) > 0,
        }),
        list,
      );
    } else if (entry.activity) {
      const activity = asObject(entry.activity);
      const path = [readPoint(activity.start), readPoint(activity.end)].filter(
        (point) => point !== undefined,
      );
      this.addTrip(
        start,
        end,
        asObject(activity.topCandidate).type,
        activity.distanceMeters,
        path,
        list,
      );
    }
  }

  private addTrip(
    start: Moment | undefined,
    end: Moment | undefined,
    mode: unknown,
    distance: unknown,
    path: readonly Point[],
    list: string,
  ) {
    const meters = readNumber(distance);
    this.addItem(
      start,
      end,
      (times) => ({
        kind: "trip",
        ...times,
        mode: readMode(mode),
        meters: meters !== undefined && meters >= 0 ? meters : getLength(path),
        estimated: meters === undefined || meters < 0,
        path,
      }),
      list,
    );
  }

  private addTakeoutVisit(
    visit: Readonly<Record<string, unknown>>,
    nested: boolean,
  ) {
    const duration = asObject(visit.duration);
    const location = asObject(visit.location);
    this.addItem(
      readMoment(duration.startTimestamp ?? duration.startTimestampMs),
      readMoment(duration.endTimestamp ?? duration.endTimestampMs),
      (times) => ({
        kind: "visit",
        ...times,
        name: readText(location.name) || readPlaceLabel(location.semanticType),
        address: readText(location.address).replace(/\s*\n\s*/g, ", "),
        placeId: readText(location.placeId),
        point:
          readPoint(location) ??
          readPoint({
            latitudeE7: visit.centerLatE7,
            longitudeE7: visit.centerLngE7,
          }),
        nested,
      }),
      timelineLists.takeout,
    );
    if (!nested && Array.isArray(visit.childVisits)) {
      for (const child of visit.childVisits) {
        this.addTakeoutVisit(asObject(child), true);
      }
    }
  }

  private addTakeoutTrip(trip: Readonly<Record<string, unknown>>) {
    const duration = asObject(trip.duration);
    const waypoints = asObject(trip.waypointPath);
    const raw = asObject(trip.simplifiedRawPath);
    const transit = asObject(trip.transitPath);
    const middle = [waypoints.waypoints, raw.points, transit.transitStops].find(
      (list) => Array.isArray(list) && list.length > 0,
    ) as readonly unknown[] | undefined;
    const path = [trip.startLocation, ...(middle ?? []), trip.endLocation]
      .map(readPoint)
      .filter((point) => point !== undefined);
    this.addTrip(
      readMoment(duration.startTimestamp ?? duration.startTimestampMs),
      readMoment(duration.endTimestamp ?? duration.endTimestampMs),
      trip.activityType ?? waypoints.travelMode,
      trip.distance ?? waypoints.distanceMeters,
      path,
      timelineLists.takeout,
    );
  }

  /** Raw positions come every few seconds, so close ones are left out. */
  private addThinned(target: PointList, time: number, point: Point) {
    const { last } = this;
    if (
      last &&
      Math.abs(time - last.time) < 10 * minuteMs &&
      getDistance(last, point) < 30
    ) {
      return;
    }
    this.last = { ...point, time };
    target.add(time, point);
  }

  private addRecord(entry: Readonly<Record<string, unknown>>) {
    const moment = readMoment(entry.timestamp ?? entry.timestampMs);
    const point = readPoint(entry);
    // Positions this rough come from a phone mast and are kilometres off.
    if (!moment || !point || (readNumber(entry.accuracy) ?? 0) > 1000) return;
    this.seenLists.add(timelineLists.records);
    this.usedDeviceZone = true;
    this.addThinned(this.points, moment.time, point);
  }

  private addSignal(entry: Readonly<Record<string, unknown>>) {
    const position = asObject(entry.position);
    const moment = readMoment(position.timestamp);
    const point = readPoint(position.LatLng ?? position.latLng);
    if (
      !moment ||
      !point ||
      (readNumber(position.accuracyMeters) ?? 0) > 1000
    ) {
      return;
    }
    this.addThinned(this.signals, moment.time, point);
  }

  finish(): Timeline {
    const items = this.items.sort((a, b) => a.start - b.start || b.end - a.end);
    let { points } = this;
    if (items.length === 0 && points.length === 0 && this.signals.length > 0) {
      points = this.signals;
      this.seenLists.add(timelineLists.signals);
      this.usedDeviceZone = true;
    }
    points.sort();

    const days = new Map<
      number,
      { items: TimelineItem[]; ranges: [number, number][] }
    >();
    const getDay = (day: number) => {
      let entry = days.get(day);
      if (!entry) days.set(day, (entry = { items: [], ranges: [] }));
      return entry;
    };
    for (const item of items) {
      const last = getLocalDay(item.end, item.endOffset);
      let day = getLocalDay(item.start, item.startOffset);
      do getDay(day).items.push(item);
      while (++day <= last);
    }
    // A position has no zone of its own, so it gets the one of the entry
    // before it.
    let next = 0;
    for (let index = 0; index < points.length; index += 1) {
      const time = points.times[index];
      while (next < items.length && items[next].start <= time) next += 1;
      const item = items[Math.max(0, next - 1)];
      const offset = item ? item.startOffset : this.getDeviceOffset(time);
      const { ranges } = getDay(getLocalDay(time, offset));
      const range = ranges.at(-1);
      if (range?.[1] === index) range[1] = index + 1;
      else ranges.push([index, index + 1]);
    }

    return {
      format:
        this.seenLists.size === 1
          ? formats[[...this.seenLists][0]]
          : "several Google location exports",
      days: [...days]
        .map(([day, entry]) => ({ day, ...entry }))
        .sort((a, b) => a.day - b.day),
      points,
      itemCount: items.length,
      usedDeviceZone: this.usedDeviceZone,
      pointsOnly: items.length === 0,
    };
  }
}

export function getLocalDay(time: number, offset: number) {
  return Math.floor((time + offset * minuteMs) / dayMs);
}

/** All positions of a day in order: visits, trips and the line between them. */
export function getRoute(timeline: Timeline, { items, ranges }: Day) {
  const route: TimedPoint[] = [];
  for (const [from, to] of ranges) {
    for (let index = from; index < to; index += 1) {
      route.push(timeline.points.get(index));
    }
  }
  for (const item of items) {
    if (item.kind === "visit") {
      if (item.point) route.push({ ...item.point, time: item.start });
      continue;
    }
    // Points without a time are spread evenly over the trip.
    const steps = Math.max(1, item.path.length - 1);
    item.path.forEach((point, index) =>
      route.push({
        ...point,
        time: Math.round(
          item.start + ((item.end - item.start) * index) / steps,
        ),
      }),
    );
  }
  return route.sort((a, b) => a.time - b.time);
}

export interface DaySummary {
  readonly visits: number;
  readonly trips: number;
  readonly meters: number;
}

export function summarizeDay(timeline: Timeline, day: Day): DaySummary {
  if (timeline.pointsOnly) {
    return { visits: 0, trips: 0, meters: getLength(getRoute(timeline, day)) };
  }
  // A trip over midnight counts for the day on which it starts.
  const trips = day.items.filter(
    (item) =>
      item.kind === "trip" &&
      getLocalDay(item.start, item.startOffset) === day.day,
  ) as readonly Trip[];
  return {
    visits: day.items.filter((item) => item.kind === "visit" && !item.nested)
      .length,
    trips: trips.length,
    meters: trips.reduce((sum, { meters }) => sum + meters, 0),
  };
}

export interface MonthTotals {
  /** For example "2023-05". */
  readonly month: string;
  readonly meters: number;
  readonly byMode: ReadonlyMap<string, number>;
}

/** Distance per month and travel mode, newest month first. */
export function getMonthTotals(timeline: Timeline) {
  const months = new Map<
    string,
    { month: string; meters: number; byMode: Map<string, number> }
  >();
  const modeTotals = new Map<string, number>();
  for (const day of timeline.days) {
    const month = formatDay(day.day).slice(0, 7);
    let entry = months.get(month);
    if (!entry) {
      months.set(month, (entry = { month, meters: 0, byMode: new Map() }));
    }
    if (timeline.pointsOnly) {
      entry.meters += summarizeDay(timeline, day).meters;
      continue;
    }
    for (const item of day.items) {
      if (
        item.kind !== "trip" ||
        getLocalDay(item.start, item.startOffset) !== day.day
      ) {
        continue;
      }
      entry.meters += item.meters;
      for (const totals of [entry.byMode, modeTotals]) {
        totals.set(item.mode, (totals.get(item.mode) ?? 0) + item.meters);
      }
    }
  }
  return {
    months: [...months.values()].reverse() as readonly MonthTotals[],
    modes: [...modeTotals].sort((a, b) => b[1] - a[1]).map(([mode]) => mode),
  };
}

/** The date as YYYY-MM-DD. */
export function formatDay(day: number) {
  return new Date(day * dayMs).toISOString().slice(0, 10);
}

export function parseDay(value: string) {
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) ? undefined : time / dayMs;
}

/** The time on the clock at the place itself, as HH:MM. */
export function formatClock(time: number, offset: number) {
  return new Date(time + offset * minuteMs).toISOString().slice(11, 16);
}

export function formatDuration(milliseconds: number) {
  const minutes = Math.round(milliseconds / minuteMs);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

export function getPlaceName({ name, address, point }: Visit) {
  if (name || address) return name || address;
  return point
    ? `Place at ${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`
    : "Unknown place";
}

export type DistanceUnit = "km" | "mi";

export function toUnit(meters: number, unit: DistanceUnit) {
  return meters / (unit === "km" ? 1000 : 1609.344);
}

export function formatDistance(meters: number, unit: DistanceUnit) {
  const value = toUnit(meters, unit);
  return `${value.toLocaleString("en", {
    maximumFractionDigits: value < 10 ? 2 : value < 100 ? 1 : 0,
  })} ${unit}`;
}
