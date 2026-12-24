import { describe, expect, it } from "vitest";

import { concat, readFileBoxes } from "@/tools/mp4-repair/boxes";
import { ascii, makeVideo } from "@/tools/mp4-repair/test-video";

import { getOriginalNames, openCameraFile, PreviewFileError } from "./logic";

const blobOf = (...parts: Uint8Array[]) => new Blob([concat(parts)]);
const insta360Trailer = ascii(
  `\xff\xfe\x01gyro data\xf08db42d694ccc418790edff439fe026bf`,
);

describe("openCameraFile", () => {
  it("gives a GoPro preview its real name without changing it", async () => {
    const { data } = makeVideo();
    const opened = await openCameraFile(blobOf(data), "GL010123.LRV");
    expect(opened).toMatchObject({
      filename: "GL010123-preview.mp4",
      mimeType: "video/mp4",
      kind: "preview",
      originalNames: ["GX010123.MP4", "GH010123.MP4"],
      width: 320,
      height: 240,
      hasSound: true,
      isHevc: false,
      videoTracks: 1,
    });
    expect(opened.seconds).toBeCloseTo(1.6);
    expect(new Uint8Array(await opened.blob.arrayBuffer())).toEqual(data);
  });

  it("removes the data that Insta360 adds behind the video", async () => {
    const { data } = makeVideo({ withSound: false });
    const file = blobOf(data, insta360Trailer);
    const opened = await openCameraFile(
      file,
      "VID_20240101_120000_00_001.insv",
    );
    expect(opened).toMatchObject({
      kind: "fisheye",
      filename: "VID_20240101_120000_00_001-fisheye.mp4",
      hasSound: false,
      originalNames: [],
    });
    expect(opened.blob.size).toBe(data.length);
    expect((await readFileBoxes(opened.blob)).at(-1)?.type).toBe("moov");
  });

  it("treats the small Insta360 file as a preview", async () => {
    const file = blobOf(makeVideo().data, insta360Trailer);
    const opened = await openCameraFile(file, "LRV_20240101_120000_01_001.lrv");
    expect(opened.kind).toBe("preview");
    expect(opened.originalNames).toEqual([
      "VID_20240101_120000_00_001",
      "VID_20240101_120000_10_001",
    ]);
  });

  it("recognises photos by their content", async () => {
    const photo = ascii("\xff\xd8\xff\xe1 photo");
    expect(await openCameraFile(blobOf(photo), "GH010123.THM")).toMatchObject({
      kind: "thumbnail",
      filename: "GH010123.jpg",
      mimeType: "image/jpeg",
    });
    expect(
      await openCameraFile(blobOf(photo, insta360Trailer), "IMG_1.insp"),
    ).toMatchObject({ kind: "fisheye", filename: "IMG_1-fisheye.jpg" });
  });

  it("explains files that cannot be used", async () => {
    const { data, index } = makeVideo();
    const open = (...parts: Uint8Array[]) =>
      openCameraFile(blobOf(...parts), "GL010123.LRV");
    await expect(open(new Uint8Array(0))).rejects.toThrow(/empty/);
    await expect(open(new Uint8Array(5000))).rejects.toThrow(/only zeros/);
    await expect(open(ascii("%PDF-1.7 something"))).rejects.toThrow(
      /not a preview/,
    );
    await expect(open(data.slice(0, index[0]))).rejects.toThrow(/MP4 Repair/);
    await expect(open(data.slice(0, 3000))).rejects.toBeInstanceOf(
      PreviewFileError,
    );
  });
});

describe("getOriginalNames", () => {
  it.each([
    ["GOPR0123.LRV", ["GOPR0123.MP4"]],
    ["GP010123.LRV", ["GP010123.MP4"]],
    ["DJI_20240101120000_0001_D.LRF", ["DJI_20240101120000_0001_D.MP4"]],
    ["holiday.lrv", []],
    ["GL010123.THM", []],
  ])("%s", (name, expected) => {
    expect(getOriginalNames(name)).toEqual(expected);
  });
});
