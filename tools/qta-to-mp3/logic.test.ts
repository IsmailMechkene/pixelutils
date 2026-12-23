import { describe, expect, it } from "vitest";

import {
  canCopyToM4a,
  describeVoiceMemo,
  getAudioFilename,
  getConversionArguments,
  getFormatError,
  readTracks,
  VoiceMemoError,
  type MovieTrack,
} from "./logic";

function box(type: string, ...parts: Uint8Array[]) {
  const size = parts.reduce((total, part) => total + part.length, 8);
  const data = new Uint8Array(size);
  new DataView(data.buffer).setUint32(0, size);
  data.set(new TextEncoder().encode(type), 4);
  let offset = 8;
  for (const part of parts) {
    data.set(part, offset);
    offset += part.length;
  }
  return data;
}

interface TrackOptions {
  enabled?: boolean;
  group?: number;
  format?: string;
  handler?: string;
  version?: number;
}

function trak({
  enabled = true,
  group = 0,
  format = "mp4a",
  handler = "soun",
  version = 0,
}: TrackOptions) {
  const header = new Uint8Array(version ? 96 : 84);
  header[0] = version;
  header[3] = enabled ? 1 : 0;
  new DataView(header.buffer).setUint16(version ? 46 : 34, group);
  const media = new Uint8Array(version ? 36 : 24);
  const mediaView = new DataView(media.buffer);
  media[0] = version;
  mediaView.setUint32(version ? 20 : 12, 1000);
  if (version) mediaView.setBigUint64(24, BigInt(6000));
  else mediaView.setUint32(16, 6000);
  const handlerBox = new Uint8Array(24);
  handlerBox.set(new TextEncoder().encode(handler), 8);
  const description = new Uint8Array(24);
  description.set(new TextEncoder().encode(format), 12);
  return box(
    "trak",
    box("tkhd", header),
    box(
      "mdia",
      box("mdhd", media),
      box("hdlr", handlerBox),
      box("minf", box("stbl", box("stsd", description))),
    ),
  );
}

const memoFile = (...tracks: TrackOptions[]) =>
  new Blob([
    box("ftyp", new TextEncoder().encode("qt  ")),
    box("mdat", new Uint8Array(500)),
    box("moov", box("mvhd", new Uint8Array(100)), ...tracks.map(trak)),
  ]);

const describeFile = async (...tracks: TrackOptions[]) =>
  describeVoiceMemo(await readTracks(memoFile(...tracks)));
const layerIndexes = async (...tracks: TrackOptions[]) =>
  (await describeFile(...tracks)).layers.map((track) => track.index);

describe("readTracks", () => {
  it("reads both header versions behind the recording", async () => {
    const tracks = await readTracks(
      memoFile({ group: 2 }, { version: 1, group: 3, enabled: false }),
    );
    expect(tracks).toEqual([
      {
        index: 0,
        enabled: true,
        alternateGroup: 2,
        isAudio: true,
        format: "mp4a",
        seconds: 6,
      },
      {
        index: 1,
        enabled: false,
        alternateGroup: 3,
        isAudio: true,
        format: "mp4a",
        seconds: 6,
      },
    ]);
  });

  it("explains files that are not voice memos or are cut short", async () => {
    await expect(readTracks(new Blob())).rejects.toThrow(/empty/);
    await expect(readTracks(new Blob(["ID3 this is an MP3"]))).rejects.toThrow(
      /not an iPhone voice memo/,
    );
    const whole = memoFile({});
    await expect(
      readTracks(whole.slice(0, whole.size - 50)),
    ).rejects.toBeInstanceOf(VoiceMemoError);
  });
});

describe("describeVoiceMemo", () => {
  it("plays every separate layer", async () => {
    expect(await layerIndexes({}, {}, { handler: "meta" })).toEqual([0, 1]);
    expect(await layerIndexes({ group: 1 }, { group: 2 })).toEqual([0, 1]);
  });

  it("uses the standard version of a spatial recording", async () => {
    const memo = await describeFile(
      { format: "apac", group: 1 },
      { enabled: false, group: 1 },
    );
    expect(memo.layers.map((track) => track.index)).toEqual([1]);
    expect(memo.hasSpatialAudio).toBe(true);
    // The two versions are not always marked as a group.
    expect(await layerIndexes({ format: "apac" }, { enabled: false })).toEqual([
      1,
    ]);
  });

  it("never plays two versions of the same sound", async () => {
    expect(
      await layerIndexes({ group: 1, enabled: false }, { group: 1 }),
    ).toEqual([1]);
  });

  it("explains memos without usable sound", async () => {
    await expect(describeFile({ format: "apac" })).rejects.toThrow(/spatial/);
    await expect(describeFile({ handler: "vide" })).rejects.toThrow(/no sound/);
  });
});

describe("conversion", () => {
  const track = (index: number, format = "mp4a"): MovieTrack => ({
    index,
    enabled: true,
    alternateGroup: 0,
    isAudio: true,
    format,
    seconds: 6,
  });

  it("mixes layers and maps single tracks", () => {
    const mixed = getConversionArguments(
      "in",
      "out",
      [track(0), track(2)],
      "mp3",
    );
    // One input per layer, or the mix ends together with the shortest layer.
    expect(mixed.filter((item) => item === "-i")).toHaveLength(2);
    expect(mixed.join(" ")).toMatch(/\[0:0\].+\[1:2\].+amix=inputs=2/);
    const single = getConversionArguments("in", "out", [track(1)], "wav");
    expect(single).toContain("0:1");
    expect(single).not.toContain("-filter_complex");
  });

  it("copies only when nothing has to change", () => {
    expect(canCopyToM4a([track(0)])).toBe(true);
    expect(canCopyToM4a([track(0, "alac")])).toBe(true);
    expect(canCopyToM4a([track(0, "lpcm")])).toBe(false);
    expect(canCopyToM4a([track(0), track(1)])).toBe(false);
  });

  it("warns before a WAV gets too large", () => {
    expect(getFormatError("wav", 3 * 3600)).toMatch(/too large/);
    expect(getFormatError("wav", 600)).toBeUndefined();
    expect(getFormatError("mp3", 3 * 3600)).toBeUndefined();
  });

  it("keeps the name of the memo", () => {
    expect(getAudioFilename("New Recording 5.qta", "mp3")).toBe(
      "New Recording 5.mp3",
    );
    expect(getAudioFilename("Café 12.5.M4A", "wav")).toBe("Café 12.5.wav");
    expect(getAudioFilename(".qta", "mp3")).toBe("voice-memo.mp3");
  });
});
