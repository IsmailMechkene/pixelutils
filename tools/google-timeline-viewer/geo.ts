export interface Point {
  readonly lat: number;
  readonly lng: number;
}

type Json = Readonly<Record<string, unknown>>;

export function asObject(value: unknown): Json {
  return typeof value === "object" && value !== null ? (value as Json) : {};
}

function toPoint(lat: number, lng: number): Point | undefined {
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}

/** Some old exports counted degrees past the largest 32-bit number. */
function fromE7(value: number) {
  return (value > 1_800_000_000 ? value - 4_294_967_296 : value) / 1e7;
}

const coordinatePattern =
  /^(?:geo:)?\s*(-?\d+(?:\.\d+)?)\s*°?\s*,\s*(-?\d+(?:\.\d+)?)\s*°?/;

/**
 * Reads a place on the map in any of the forms that the exports use:
 * "52.1°, 4.3°", "geo:52.1,4.3", { latLng }, { latitudeE7 } and { latE7 }.
 */
export function readPoint(value: unknown): Point | undefined {
  if (typeof value === "string") {
    const match = coordinatePattern.exec(value);
    return match ? toPoint(Number(match[1]), Number(match[2])) : undefined;
  }
  const object = asObject(value);
  if (typeof object.latLng === "string") return readPoint(object.latLng);
  const lat = object.latitudeE7 ?? object.latE7;
  const lng = object.longitudeE7 ?? object.lngE7;
  return typeof lat === "number" && typeof lng === "number"
    ? toPoint(fromE7(lat), fromE7(lng))
    : undefined;
}

/** Metres along the surface of the earth. */
export function getDistance(a: Point, b: Point) {
  const radians = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * radians) / 2) ** 2 +
    Math.cos(a.lat * radians) *
      Math.cos(b.lat * radians) *
      Math.sin(((b.lng - a.lng) * radians) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function getLength(points: readonly Point[]) {
  let length = 0;
  for (let index = 1; index < points.length; index += 1) {
    length += getDistance(points[index - 1], points[index]);
  }
  return length;
}
