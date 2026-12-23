import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getToast, showToast, subscribeToToasts, toastDuration } from "./toast";

describe("toast store", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("shows one message at a time and clears it", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToToasts(listener);

    showToast("Copied");
    vi.advanceTimersByTime(toastDuration - 100);
    showToast("Saved");
    vi.advanceTimersByTime(200);
    expect(getToast()?.text).toBe("Saved");

    vi.advanceTimersByTime(toastDuration);
    expect(getToast()).toBeUndefined();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
  });
});
