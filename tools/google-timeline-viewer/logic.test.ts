import { describe, expect, it } from "vitest";

import { createStoredZip } from "@/lib/file-tools/zip";

import { createCsv, createGpx, createKml } from "./export";
import { getDistance, readPoint } from "./geo";
import {
  formatDay,
  formatDistance,
  formatDuration,
  getMonthTotals,
  getPlaceName,
  getRoute,
  parseDay,
  readMode,
  readMoment,
  summarizeDay,
  TimelineBuilder,
  timelineLists,
  wantedLists,
  type Visit,
} from "./logic";
import { openTimeline } from "./reader";
import { ElementScanner } from "./scanner";

const android = {
  semanticSegments: [
    {
      startTime: "2024-05-01T23:30:00.000+02:00",
      endTime: "2024-05-02T01:00:00.000+02:00",
      timelinePath: [
        { point: "52.1000°, 4.3000°", time: "2024-05-01T23:40:00.000+02:00" },
        { point: "52.1100°, 4.3000°", time: "2024-05-02T00:10:00.000+02:00" },
      ],
    },
    {
      startTime: "2024-05-01T20:00:00.000+02:00",
      endTime: "2024-05-01T23:30:00.000+02:00",
      // The phone was in another zone than the clock in the text.
      startTimeTimezoneUtcOffsetMinutes: 60,
      endTimeTimezoneUtcOffsetMinutes: 60,
      visit: {
        hierarchyLevel: 0,
        topCandidate: {
          placeId: "abc",
          semanticType: "INFERRED_HOME",
          placeLocation: { latLng: "52.1000°, 4.3000°" },
        },
      },
    },
    {
      startTime: "2024-05-01T23:30:00.000+02:00",
      endTime: "2024-05-02T00:30:00.000+02:00",
      activity: {
        start: { latLng: "52.1000°, 4.3000°" },
        end: { latLng: "52.2000°, 4.3000°" },
        distanceMeters: 12000.5,
        topCandidate: { type: "IN_PASSENGER_VEHICLE", probability: 0.8 },
      },
    },
  ],
  rawSignals: [
    {
      position: {
        LatLng: "1.0°, 1.0°",
        accuracyMeters: 10,
        timestamp: "2024-05-03T10:00:00.000+02:00",
      },
    },
  ],
  userLocationProfile: { frequentPlaces: [{ label: "HOME" }] },
};

const iphone = [
  {
    startTime: "2023-08-27T15:00:00.000-05:00",
    endTime: "2023-08-27T17:04:26.999-05:00",
    visit: {
      hierarchyLevel: "0",
      topCandidate: {
        semanticType: "Unknown",
        placeID: "ChIJ",
        placeLocation: "geo:27.720022,-97.347951",
      },
    },
  },
  {
    startTime: "2023-08-27T17:05:00.000-05:00",
    endTime: "2023-08-27T17:15:00.000-05:00",
    activity: {
      start: "geo:27.720022,-97.347951",
      end: "geo:27.7,-97.36",
      distanceMeters: "2500.25",
      topCandidate: { type: "in passenger vehicle" },
    },
  },
  {
    startTime: "2023-08-27T22:00:00.000Z",
    endTime: "2023-08-28T00:00:00.000Z",
    timelinePath: [
      {
        point: "geo:27.710007,-97.35",
        durationMinutesOffsetFromStartTime: "10",
      },
    ],
  },
  { startTime: "2023-08-27T14:48:56.000-06:00", timelineMemory: {} },
];

const takeout = {
  timelineObjects: [
    {
      placeVisit: {
        location: {
          latitudeE7: 407588950,
          longitudeE7: -739851310,
          placeId: "x",
          name: "Café = Müller",
          address: "1 Main St\nNew York",
        },
        duration: {
          startTimestamp: "2022-07-07T17:30:00Z",
          endTimestamp: "2022-07-07T18:45:10Z",
        },
        childVisits: [
          {
            location: {
              latitudeE7: 407588950,
              longitudeE7: 3555116096,
              name: "Shop",
            },
            duration: {
              startTimestampMs: "1657215600000",
              endTimestampMs: "1657216200000",
            },
          },
        ],
      },
    },
    {
      activitySegment: {
        startLocation: { latitudeE7: 407588950, longitudeE7: -739851310 },
        endLocation: { latitudeE7: 407547380, longitudeE7: -739837930 },
        duration: {
          startTimestamp: "2022-07-07T18:45:10Z",
          endTimestamp: "2022-07-07T19:00:10Z",
        },
        activityType: "WALKING",
        waypointPath: { waypoints: [{ latE7: 407568300, lngE7: -739866000 }] },
      },
    },
  ],
};

const encode = (value: unknown) =>
  new TextEncoder().encode(
    typeof value === "string" ? value : JSON.stringify(value),
  );

function build(value: unknown, chunkSize = 1e6, deviceOffset = 0) {
  const builder = new TimelineBuilder(() => deviceOffset);
  const scanner = new ElementScanner(wantedLists, (list, json) =>
    builder.add(list, json),
  );
  const bytes = encode(value);
  for (let at = 0; at < bytes.length; at += chunkSize) {
    scanner.push(bytes.subarray(at, at + chunkSize));
  }
  return { timeline: builder.finish(), scanner, builder };
}

describe("the scanner", () => {
  it.each([1, 2, 7, 1000])("finds entries in steps of %s bytes", (size) => {
    const found: [string, unknown][] = [];
    const scanner = new ElementScanner(new Set(["a", ""]), (list, json) =>
      found.push([list, JSON.parse(json)]),
    );
    const bytes = encode(
      '\ufeff{"x":[{"no":1}],"y":{"a":[{"no":2}]},"t":"\\"a\\":[{","a" : [ {"t":"} ] é \\\\"}, {"n":[[{}],{"a":[{}]}]} ],"z":1}',
    );
    for (let at = 0; at < bytes.length; at += size) {
      scanner.push(bytes.subarray(at, at + size));
    }
    expect(found).toEqual([
      ["a", { t: "} ] é \\" }],
      ["a", { n: [[{}], { a: [{}] }] }],
    ]);
    expect(scanner.isComplete).toBe(true);
    expect([...scanner.lists]).toEqual(["x", "a"]);
  });

  it("notices files that end too early and other content", () => {
    expect(build('[{"a":1},{"b"').scanner.isComplete).toBe(false);
    const { scanner } = build("  hello [{}]");
    expect(scanner.started).toBe(true);
    expect(scanner.looksLikeJson).toBe(false);
  });
});

describe("values", () => {
  it.each([
    ["52.1°, 4.3°", { lat: 52.1, lng: 4.3 }],
    ["geo:-27.5,97", { lat: -27.5, lng: 97 }],
    [{ latLng: "1.5°, -2°" }, { lat: 1.5, lng: -2 }],
    [
      { latE7: 407547380, lngE7: -739837930 },
      { lat: 40.754738, lng: -73.983793 },
    ],
    [
      { latitudeE7: 10, longitudeE7: 3555116096 },
      { lat: 1e-6, lng: -73.98512 },
    ],
    ["91,0", undefined],
    [{}, undefined],
    [null, undefined],
  ])("reads the place %o", (value, expected) => {
    expect(readPoint(value)).toEqual(expected);
  });

  it("reads times, modes and distances", () => {
    expect(readMoment("2024-05-01T10:00:00.000-05:30")).toEqual({
      time: Date.UTC(2024, 4, 1, 15, 30),
      offset: -330,
    });
    expect(readMoment("1657215600")).toEqual({ time: 1657215600000 });
    expect(readMoment("1657215600000")).toEqual({ time: 1657215600000 });
    for (const value of ["", "x", null, 0, -5, 1e300]) {
      expect(readMoment(value)).toBeUndefined();
    }
    expect(readMode("in passenger vehicle")).toBe("Car");
    expect(readMode("IN_CABLECAR")).toBe("Cablecar");
    expect(readMode(undefined)).toBe("Unknown");
    expect(
      getDistance({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) / 1000,
    ).toBeCloseTo(111.19, 1);
    expect(formatDistance(1609.344, "mi")).toBe("1 mi");
    expect(formatDuration(3_900_000)).toBe("1 h 5 min");
    expect(parseDay("nonsense")).toBeUndefined();
  });
});

describe("exports from Android", () => {
  it("uses the zone of the place and splits days at local midnight", () => {
    const { timeline } = build(android);
    expect(timeline).toMatchObject({
      format: "a Timeline export from an Android phone",
      usedDeviceZone: false,
      pointsOnly: false,
      itemCount: 2,
    });
    expect(timeline.days.map(({ day }) => formatDay(day))).toEqual([
      "2024-05-01",
      "2024-05-02",
    ]);
    const [first, second] = timeline.days;
    expect(first.items.map(({ kind }) => kind)).toEqual(["visit", "trip"]);
    expect(first.items[0]).toMatchObject({
      name: "Home (Google's guess)",
      startOffset: 60,
    });
    expect(second.items).toHaveLength(1);
    // The trip counts once, for the day on which it started.
    expect(summarizeDay(timeline, first)).toEqual({
      visits: 1,
      trips: 1,
      meters: 12000.5,
    });
    expect(summarizeDay(timeline, second)).toEqual({
      visits: 0,
      trips: 0,
      meters: 0,
    });
    expect(getRoute(timeline, first).map(({ lat }) => lat)).toEqual([
      52.1, 52.1, 52.1, 52.2,
    ]);
  });

  it("falls back to raw positions when there is nothing else", () => {
    const { timeline } = build({ ...android, semanticSegments: [] });
    expect(timeline.pointsOnly).toBe(true);
    expect(timeline.points.length).toBe(1);
  });
});

describe("exports from an iPhone", () => {
  it("reads visits, trips and paths", () => {
    const { timeline } = build(iphone, 5);
    expect(timeline.format).toBe("a Timeline export from an iPhone");
    expect(timeline.usedDeviceZone).toBe(false);
    expect(timeline.days).toHaveLength(1);
    const [day] = timeline.days;
    expect(day.items).toMatchObject([
      { kind: "visit", startOffset: -300, name: "" },
      { kind: "trip", mode: "Car", meters: 2500.25, estimated: false },
    ]);
    expect(getPlaceName(day.items[0] as Visit)).toBe(
      "Place at 27.7200, -97.3480",
    );
    expect(timeline.points.length).toBe(1);
  });
});

describe("older Takeout exports", () => {
  it("reads names, stops inside places and measures missing distances", () => {
    const { timeline } = build(takeout, 1e6, -240);
    expect(timeline.usedDeviceZone).toBe(true);
    const [day] = timeline.days;
    expect(day.items).toMatchObject([
      {
        name: "Café = Müller",
        address: "1 Main St, New York",
        startOffset: -240,
      },
      { name: "Shop", nested: true, point: { lng: -73.98512 } },
      { kind: "trip", estimated: true },
    ]);
    const trip = day.items[2];
    expect(trip.kind === "trip" && trip.meters).toBeGreaterThan(480);
    const { months, modes } = getMonthTotals(timeline);
    expect(months[0].month).toBe("2022-07");
    expect(modes).toEqual(["Walking"]);
  });

  it("reads raw positions and leaves out rough and repeated ones", () => {
    const at = (minute: number, latitudeE7: number, accuracy = 10) => ({
      latitudeE7,
      longitudeE7: 0,
      accuracy,
      timestamp: new Date(Date.UTC(2020, 0, 1, 12, minute)).toISOString(),
    });
    const { timeline } = build({
      locations: [
        at(30, 100000),
        at(0, 0),
        at(1, 10),
        at(2, 900000, 5000),
        at(3, 50000),
      ],
    });
    expect(timeline.pointsOnly).toBe(true);
    const [day] = timeline.days;
    expect(getRoute(timeline, day).map(({ lat }) => lat)).toEqual([
      0, 0.005, 0.01,
    ]);
    expect(summarizeDay(timeline, day).meters / 1000).toBeCloseTo(1.11, 1);
    expect(createCsv(timeline, 0, 1e5, "km").split("\r\n")).toHaveLength(5);
  });

  it("keeps an entry once when two files hold it", () => {
    const builder = new TimelineBuilder(() => 0);
    const json = JSON.stringify(takeout.timelineObjects[0]);
    builder.add(timelineLists.takeout, json);
    builder.add(timelineLists.takeout, json);
    builder.add(timelineLists.takeout, "{broken");
    expect(builder.damaged).toBe(1);
    expect(builder.finish().itemCount).toBe(2);
  });

  it("survives values of the wrong type", () => {
    for (const list of wantedLists) {
      const builder = new TimelineBuilder(() => 0);
      for (const json of [
        "{}",
        '{"visit":1,"startTime":[],"activity":{}}',
        '{"startTime":"2020-01-01T00:00:00Z","timelinePath":[1,null,{"point":5}]}',
        '{"startTime":"2020-01-01T00:00:00Z","endTime":"2090-01-01T00:00:00Z","visit":{}}',
        '{"placeVisit":{"childVisits":[1,null],"duration":"x"},"activitySegment":[]}',
      ]) {
        builder.add(list, json);
      }
      expect(builder.finish().itemCount).toBe(0);
    }
  });
});

describe("downloads", () => {
  const { timeline } = build(android);
  const from = timeline.days[0].day;

  it("writes one CSV line for each visit and trip", () => {
    const lines = createCsv(timeline, from, from + 1, "km")
      .trim()
      .split("\r\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe(
      "Visit,2024-05-01,19:00,2024-05-01,22:30,210,,,Home (Google's guess),,52.1,4.3,,,abc",
    );
    expect(lines[2]).toBe(
      "Trip,2024-05-01,23:30,2024-05-02,00:30,60,Car,12.00,,,52.1,4.3,52.2,4.3,",
    );
    // A range that starts in the middle of a trip still has the trip.
    expect(
      createCsv(timeline, from + 1, from + 1, "mi")
        .trim()
        .split("\r\n"),
    ).toHaveLength(2);
  });

  it("writes GPX and KML with safe names", () => {
    const { timeline: old } = build(
      JSON.stringify(takeout).replace("Café =", "<b> &"),
    );
    const day = old.days[0].day;
    const gpx = createGpx(old, day, day);
    expect(gpx).toContain("<name>&lt;b&gt; &amp; Müller</name>");
    expect(gpx.match(/<trkpt /g)).toHaveLength(5);
    const kml = createKml(old, day, day);
    expect(kml).toContain("<coordinates>-73.985131,40.758895</coordinates>");
    expect(kml).toContain("<LineString>");
    expect(createGpx(old, day + 1, day + 9)).not.toContain("<trk>");
  });
});

describe("files", () => {
  const open = (name: string, content: Uint8Array) =>
    openTimeline(
      [new File([content as BlobPart], name)],
      () => undefined,
      () => false,
    );

  it("opens a Takeout ZIP and prefers visits to raw positions", async () => {
    const position = {
      latitudeE7: 1,
      longitudeE7: 1,
      timestamp: "2020-01-01T00:00:00Z",
    };
    const zip = createStoredZip([
      {
        name: "Takeout/L/Records.json",
        data: encode({ locations: new Array(200).fill(position) }),
      },
      { name: "Takeout/L/2022/2022_JULI.json", data: encode(takeout) },
      { name: "Takeout/L/Settings.json", data: encode({}) },
    ]);
    const { timeline, damaged } = await open("takeout.zip", zip);
    expect(damaged).toBe(false);
    expect(timeline.itemCount).toBe(3);
    expect(timeline.points.length).toBe(0);
  });

  it("keeps what comes before the end of a cut-off file", async () => {
    const { timeline, damaged } = await open(
      "Timeline.json",
      encode(JSON.stringify(android).slice(0, 900)),
    );
    expect(damaged).toBe(true);
    expect(timeline.itemCount).toBeGreaterThan(0);
  });

  it.each([
    ["a.json", "", /empty/],
    ["a.json", "hello", /not a JSON/],
    ["a.pdf", "%PDF-1.4", /PDF/],
    ["a.json", '{"name":"x"}', /does not come from/],
    ["a.json", '{"timelineEdits":[{}]}', /corrections/],
    ["a.json", '{"semanticSegments":[]}', /no visits/],
    ["a.json", '{"semanticSegments":[{"st', /cut off/],
    ["a.zip", "PK\u0003\u0004 nothing", /damaged/],
  ])("explains %s with %s", async (name, text, message) => {
    await expect(open(name, encode(text))).rejects.toThrow(message);
  });
});
