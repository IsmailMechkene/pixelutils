import { describe, expect, it } from "vitest";

import { getKeyboardArea } from "./viewport";

describe("getKeyboardArea", () => {
  it("reports the free area above an open keyboard", () => {
    expect(
      getKeyboardArea({ offsetTop: 0, height: 400, scale: 1 }, 768),
    ).toEqual({ inset: 368, top: 0, height: 400 });
  });

  it("follows the page when iOS shifts it up", () => {
    expect(
      getKeyboardArea({ offsetTop: 120.4, height: 400, scale: 1 }, 768),
    ).toEqual({ inset: 248, top: 120, height: 400 });
  });

  it("ignores browser bars and the offset iOS leaves behind", () => {
    expect(
      getKeyboardArea({ offsetTop: 24, height: 700, scale: 1 }, 768),
    ).toBeUndefined();
  });

  it("ignores pinch zoom", () => {
    expect(
      getKeyboardArea({ offsetTop: 100, height: 300, scale: 2 }, 768),
    ).toBeUndefined();
  });
});
