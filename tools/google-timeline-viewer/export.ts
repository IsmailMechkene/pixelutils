/** Files that can be downloaded for a range of days. */

import {
  formatClock,
  formatDay,
  getLocalDay,
  getPlaceName,
  getRoute,
  toUnit,
  type DistanceUnit,
  type Timeline,
  type TimelineItem,
} from "./logic";

export function selectDays({ days }: Timeline, from: number, to: number) {
  return days.filter(({ day }) => day >= from && day <= to);
}

function escapeCsv(value: string) {
  // Spreadsheets would run text that starts like this as a formula.
  const safe = /^[=@\t\r]|^[+-](?![\d.])/.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function toCsv(lines: readonly (readonly string[])[]) {
  // The first character tells Excel that the file is UTF-8.
  return `\ufeff${lines.map((line) => line.map(escapeCsv).join(",")).join("\r\n")}\r\n`;
}

/** Each entry once, although long visits show up on several days. */
function* eachItem(timeline: Timeline, from: number, to: number) {
  for (const { day, items } of selectDays(timeline, from, to)) {
    for (const item of items) {
      const first = getLocalDay(item.start, item.startOffset);
      if (first === day || (day === from && first < from)) yield item;
    }
  }
}

function getEnds(item: TimelineItem) {
  if (item.kind === "visit") return [item.point, undefined];
  return [item.path[0], item.path.length > 1 ? item.path.at(-1) : undefined];
}

export function createCsv(
  timeline: Timeline,
  from: number,
  to: number,
  unit: DistanceUnit,
) {
  if (timeline.pointsOnly) {
    const lines = [["Time (UTC)", "Latitude", "Longitude"]];
    for (const { ranges } of selectDays(timeline, from, to)) {
      for (const [start, end] of ranges) {
        for (let index = start; index < end; index += 1) {
          const { time, lat, lng } = timeline.points.get(index);
          lines.push([new Date(time).toISOString(), `${lat}`, `${lng}`]);
        }
      }
    }
    return toCsv(lines);
  }
  const lines = [
    [
      "Type",
      "Start date",
      "Start time",
      "End date",
      "End time",
      "Minutes",
      "Travel mode",
      `Distance (${unit})`,
      "Place",
      "Address",
      "Start latitude",
      "Start longitude",
      "End latitude",
      "End longitude",
      "Google place ID",
    ],
  ];
  for (const item of eachItem(timeline, from, to)) {
    const [start, end] = getEnds(item);
    lines.push([
      item.kind === "visit" ? "Visit" : "Trip",
      formatDay(getLocalDay(item.start, item.startOffset)),
      formatClock(item.start, item.startOffset),
      formatDay(getLocalDay(item.end, item.endOffset)),
      formatClock(item.end, item.endOffset),
      String(Math.round((item.end - item.start) / 60_000)),
      item.kind === "trip" ? item.mode : "",
      item.kind === "trip" ? toUnit(item.meters, unit).toFixed(2) : "",
      item.kind === "visit" ? getPlaceName(item) : "",
      item.kind === "visit" ? item.address : "",
      start ? `${start.lat}` : "",
      start ? `${start.lng}` : "",
      end ? `${end.lat}` : "",
      end ? `${end.lng}` : "",
      item.kind === "visit" ? item.placeId : "",
    ]);
  }
  return toCsv(lines);
}

function escapeXml(text: string) {
  return text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const xmlStart = '<?xml version="1.0" encoding="UTF-8"?>\n';

export function createGpx(timeline: Timeline, from: number, to: number) {
  const parts = [
    `${xmlStart}<gpx version="1.1" creator="PixelUtils" xmlns="http://www.topografix.com/GPX/1/1">`,
  ];
  for (const item of eachItem(timeline, from, to)) {
    if (item.kind !== "visit" || !item.point) continue;
    const { lat, lng } = item.point;
    parts.push(
      `<wpt lat="${lat}" lon="${lng}"><time>${new Date(item.start).toISOString()}</time><name>${escapeXml(getPlaceName(item))}</name></wpt>`,
    );
  }
  for (const day of selectDays(timeline, from, to)) {
    const route = getRoute(timeline, day);
    if (route.length < 2) continue;
    parts.push(`<trk><name>${formatDay(day.day)}</name><trkseg>`);
    for (const { lat, lng, time } of route) {
      parts.push(
        `<trkpt lat="${lat}" lon="${lng}"><time>${new Date(time).toISOString()}</time></trkpt>`,
      );
    }
    parts.push("</trkseg></trk>");
  }
  parts.push("</gpx>\n");
  return parts.join("\n");
}

export function createKml(timeline: Timeline, from: number, to: number) {
  const parts = [
    `${xmlStart}<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Timeline ${formatDay(from)} to ${formatDay(to)}</name>`,
  ];
  for (const item of eachItem(timeline, from, to)) {
    if (item.kind !== "visit" || !item.point) continue;
    const { lat, lng } = item.point;
    parts.push(
      `<Placemark><name>${escapeXml(getPlaceName(item))}</name><TimeSpan><begin>${new Date(item.start).toISOString()}</begin><end>${new Date(item.end).toISOString()}</end></TimeSpan><Point><coordinates>${lng},${lat}</coordinates></Point></Placemark>`,
    );
  }
  for (const day of selectDays(timeline, from, to)) {
    const route = getRoute(timeline, day);
    if (route.length < 2) continue;
    parts.push(
      `<Placemark><name>${formatDay(day.day)}</name><LineString><tessellate>1</tessellate><coordinates>${route.map(({ lat, lng }) => `${lng},${lat}`).join(" ")}</coordinates></LineString></Placemark>`,
    );
  }
  parts.push("</Document></kml>\n");
  return parts.join("\n");
}
