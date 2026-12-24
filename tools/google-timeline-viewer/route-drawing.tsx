import type { Point } from "./geo";

const width = 600;
const height = 400;
const margin = 24;
/** More corners than this cannot be seen at this size. */
const maxCorners = 2000;

/** Draws positions without a map, because map images come from a server. */
export function RouteDrawing({
  route,
  places,
  label,
}: {
  route: readonly Point[];
  places: readonly Point[];
  label: string;
}) {
  const all = [...route, ...places];
  if (all.length === 0) return null;

  const firstLng = all[0].lng;
  // Keeps a flight over the date line in one piece.
  const unwrap = (lng: number) =>
    lng - firstLng > 180 ? lng - 360 : lng - firstLng < -180 ? lng + 360 : lng;
  let [west, east, south, north] = [Infinity, -Infinity, 90, -90];
  for (const { lat, lng } of all) {
    west = Math.min(west, unwrap(lng));
    east = Math.max(east, unwrap(lng));
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  // A degree of longitude gets shorter towards the poles.
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  // At least about 200 metres, so that one place is not a huge blot.
  const scale = Math.min(
    (width - 2 * margin) / Math.max(0.002, (east - west) * squeeze),
    (height - 2 * margin) / Math.max(0.002, north - south),
  );
  const toX = (lng: number) =>
    width / 2 + (unwrap(lng) - (west + east) / 2) * squeeze * scale;
  const toY = (lat: number) => height / 2 - (lat - (south + north) / 2) * scale;

  const step = Math.ceil(route.length / maxCorners);
  const line = route
    .filter((_, index) => index % step === 0 || index === route.length - 1)
    .map(({ lat, lng }) => `${toX(lng).toFixed(1)},${toY(lat).toFixed(1)}`)
    .join(" ");

  return (
    <svg
      aria-label={label}
      className="mt-3 h-auto w-full rounded-control bg-canvas text-accent"
      role="img"
      viewBox={`0 0 ${width} ${height}`}
    >
      <polyline
        fill="none"
        points={line}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="3"
      />
      {places.slice(0, 200).map(({ lat, lng }, index) => (
        <circle
          cx={toX(lng)}
          cy={toY(lat)}
          fill="currentColor"
          key={index}
          r="6"
        />
      ))}
    </svg>
  );
}
