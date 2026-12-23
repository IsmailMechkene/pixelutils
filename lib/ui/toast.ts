export interface ToastMessage {
  readonly id: number;
  readonly text: string;
}

export const toastDuration = 2600;

let current: ToastMessage | undefined;
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function publish(toast: ToastMessage | undefined) {
  current = toast;
  listeners.forEach((listener) => listener());
}

/** Shows a short confirmation. A new one replaces the last. */
export function showToast(text: string) {
  clearTimeout(timer);
  publish({ id: nextId++, text });
  timer = setTimeout(() => publish(undefined), toastDuration);
}

export function getToast() {
  return current;
}

export function subscribeToToasts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
