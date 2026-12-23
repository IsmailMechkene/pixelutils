/** Which app-wide window is open. Triggers live all over the page. */
export type OverlayName = "search" | "saved" | "more";
export type SearchSurface = "header" | "homepage";

interface OverlayState {
  readonly name?: OverlayName;
  readonly surface: SearchSurface;
}

const closed: OverlayState = { surface: "header" };
let state = closed;
const listeners = new Set<() => void>();

function publish(next: OverlayState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function setOverlay(
  name: OverlayName,
  surface: SearchSurface = "header",
) {
  publish({ name, surface });
}

export function closeOverlay() {
  publish(closed);
}

export function getOverlay() {
  return state;
}

export function subscribeToOverlay(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
