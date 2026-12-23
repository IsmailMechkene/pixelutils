import { describe, expect, it } from "vitest";

import {
  findRawCodec,
  getFrameCheckArguments,
  getInputArguments,
  getMp4Arguments,
  getRecordingFilename,
  identifyRecording,
  planConversion,
  RecordingError,
} from "./logic";

const bytes = (value: string) =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));

const h264 = "\0\0\0\x01\x67\x4d\0\x1f\0\0\0\x01\x68\xee\0\0\0\x01\x65\x88";
const hevc =
  "\0\0\0\x01\x40\x01\x0c\0\0\0\x01\x42\x01\x01\0\0\0\x01\x44\x01\xc0";

describe("identifyRecording", () => {
  it.each([
    ["DHAV\xfd\0\0\0", "dhav"],
    ["DAHUA\0\0\0", "dhav"],
    ["IMKH\x01\x01\0\0", "mpeg"],
    ["\0\0\x01\xba\x44", "mpeg"],
    [h264, "h264"],
    [`HXVS\x80\x02\0\0${h264}`, "h264"],
    [hevc, "hevc"],
    ["RIFF\0\0\0\0AVI ", undefined],
    ["\0\0\0\x18ftypisom", undefined],
  ])("reads %j", (content, demuxer) => {
    expect(identifyRecording(bytes(content)).demuxer).toBe(demuxer);
  });

  it("sets the speed only for raw video, and only when one is chosen", () => {
    const raw = identifyRecording(bytes(h264));
    const dav = identifyRecording(bytes("DHAV\xfd"));
    expect(getInputArguments(raw, "15")).toEqual([
      "-fflags",
      "+genpts",
      "-r",
      "15",
      "-f",
      "h264",
    ]);
    expect(getInputArguments(raw, "auto")).not.toContain("-r");
    expect(getInputArguments(dav, "15")).not.toContain("-r");
  });

  it("rejects empty, blank and private files", () => {
    expect(() => identifyRecording(new Uint8Array())).toThrow(/empty/);
    expect(() => identifyRecording(new Uint8Array(64))).toThrow(/empty/);
    expect(() => identifyRecording(bytes("private data"))).toThrow(
      RecordingError,
    );
  });

  it("does not take a single matching pattern for H.265", () => {
    expect(findRawCodec(bytes("\0\0\x01\x40\x01abc"))).toBeUndefined();
  });
});

describe("planConversion", () => {
  const video = {
    index: 0,
    codec_type: "video",
    width: 1920,
    height: 1080,
    pix_fmt: "yuv420p",
  };

  it("copies camera formats and encodes others", () => {
    const plan = planConversion({
      format: { duration: "12.5" },
      streams: [
        { ...video, codec_name: "hevc" },
        { index: 1, codec_type: "audio", codec_name: "pcm_alaw" },
      ],
    });
    expect(plan).toMatchObject({
      canCopy: true,
      isHevc: true,
      hasSound: true,
      seconds: 12.5,
    });
    expect(
      planConversion({ streams: [{ ...video, codec_name: "mjpeg" }] }).canCopy,
    ).toBe(false);
  });

  it("explains recordings without a readable picture", () => {
    expect(() =>
      planConversion({ streams: [{ index: 0, codec_type: "video" }] }),
    ).toThrow(/encrypted/);
    // Encrypted footage keeps its size and codec name in the clear.
    expect(() =>
      planConversion({
        streams: [{ ...video, codec_name: "h264", pix_fmt: undefined }],
      }),
    ).toThrow(/encrypted/);
    expect(() => planConversion({})).toThrow(RecordingError);
  });

  it("checks one key frame without hiding errors", () => {
    const command = getFrameCheckArguments("out.mp4", "frame.raw").join(" ");
    expect(command).toMatch(/^-err_detect explode -skip_frame nokey .*-i out/);
    expect(command).toMatch(/-frames:v 1 .*frame\.raw$/);
  });

  it("builds commands for both kinds of MP4", () => {
    const plan = planConversion({
      streams: [{ ...video, codec_name: "hevc" }],
    });
    const options = {
      inputArguments: ["-f", "dhav"],
      inputPath: "in",
      outputPath: "out.mp4",
      plan,
    };
    const copy = getMp4Arguments({
      ...options,
      mode: "copy",
      withSound: false,
    });
    expect(copy.join(" ")).toContain("-c:v copy -tag:v hvc1");
    expect(copy).not.toContain("-c:a");
    const encode = getMp4Arguments({
      ...options,
      mode: "encode",
      withSound: true,
    });
    expect(encode).toContain("libx264");
    expect(encode).not.toContain("hvc1");
    expect(encode.join(" ")).toContain("-map 0:a:0 -c:a aac");
  });
});

it("names the MP4 after the recording", () => {
  expect(getRecordingFilename("ch01_20261223.dav", "copy")).toBe(
    "ch01_20261223.mp4",
  );
  expect(getRecordingFilename("gate.v2.264", "encode")).toBe(
    "gate.v2-h264.mp4",
  );
  expect(getRecordingFilename(".dav", "copy")).toBe("recording.mp4");
});
