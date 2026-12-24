import { describe, expect, it } from "vitest";

import { findAacConfig, getAacFrameLength, parseAacConfig } from "./aac";
import { concat, readBytes, readFileBoxes } from "./boxes";
import {
  examineVideo,
  fitToSound,
  getOwnReference,
  readReference,
  repairWithOwnIndex,
  repairWithReference,
  StoppedError,
  VideoRepairError,
} from "./logic";
import { getSeconds, parseMovie } from "./movie";
import { ascii, makeVideo, makeVideoInPieces, soundFrames } from "./test-video";

const blobOf = (...parts: Uint8Array[]) => new Blob([concat(parts)]);

async function readTracks(blob: Blob) {
  const boxes = await readFileBoxes(blob);
  expect(boxes.map((box) => box.type)).toEqual(["ftyp", "moov", "mdat"]);
  expect(boxes[2].statedEnd).toBe(blob.size);
  const movie = parseMovie(await readBytes(blob, boxes[1].start, boxes[1].end));
  return movie?.tracks ?? [];
}

/** Every picture in the result has to be one of the original ones. */
async function expectSamePictures(
  blob: Blob,
  original: ReturnType<typeof makeVideo>,
  expected: readonly number[],
) {
  const [video] = await readTracks(blob);
  expect(video.samples.offsets).toHaveLength(expected.length);
  for (const [position, index] of expected.entries()) {
    const start = video.samples.offsets[position];
    const data = await readBytes(
      blob,
      start,
      start + video.samples.sizes[position],
    );
    expect(data).toEqual(original.data.slice(...original.pictures[index]));
    expect(video.samples.keys[position]).toBe(index % 10 === 0);
  }
}

const upTo = (count: number) =>
  Array.from({ length: count }, (_, index) => index);

describe("AAC frames", () => {
  const config = { rateIndex: 4, channels: 2 } as const;

  it("reads the length of real frames, whatever follows them", () => {
    for (const frame of soundFrames) {
      expect(getAacFrameLength(frame, 0, config)).toBe(frame.length);
      const longer = concat([frame, soundFrames[0]]);
      expect(getAacFrameLength(longer, 0, config)).toBe(frame.length);
    }
  });

  it("refuses cut frames, other data and the wrong setup", () => {
    const [frame] = soundFrames;
    expect(getAacFrameLength(frame.slice(0, 60), 0, config)).toBe(0);
    expect(getAacFrameLength(frame, 1, config)).toBe(0);
    expect(getAacFrameLength(new Uint8Array(200), 0, config)).toBe(0);
    expect(getAacFrameLength(frame, 0, { ...config, channels: 1 })).toBe(0);
  });

  it("reads the settings and refuses unsupported kinds", () => {
    expect(parseAacConfig(Uint8Array.of(0x12, 0x10))).toEqual(config);
    expect(parseAacConfig(Uint8Array.of(0x0a, 0x10))).toBeUndefined();
    expect(parseAacConfig(Uint8Array.of(0x12, 0x30))).toBeUndefined();
    expect(findAacConfig(new Uint8Array(40))).toBeUndefined();
  });
});

describe("examineVideo", () => {
  it.each([true, false])(
    "finds nothing wrong, index first: %s",
    async (first) => {
      const { data } = makeVideo({ isIndexFirst: first });
      const damage = await examineVideo(blobOf(data));
      expect(damage.problem).toBe("none");
      expect(damage.statedSeconds).toBeCloseTo(1.6);
    },
  );

  it("reports a missing index", async () => {
    const { data, index } = makeVideo();
    const damage = await examineVideo(blobOf(data.slice(0, index[0])));
    expect(damage.problem).toBe("index-missing");
  });

  it.each([
    [new Uint8Array(0), /empty/],
    [new Uint8Array(100_000), /only zeros/],
    [ascii("\x1aE\xdf\xa3 matroska"), /MKV/],
    [ascii("<!DOCTYPE html><html>"), /web page/],
    [ascii("just some text that is no video"), /does not look like/],
  ])("refuses what is not a damaged video", async (data, message) => {
    await expect(examineVideo(blobOf(data))).rejects.toThrow(message);
  });

  it("says so when only the index is there", async () => {
    const { data, media } = makeVideo({ isIndexFirst: true });
    await expect(
      examineVideo(blobOf(data.slice(0, media[0] + 20))),
    ).rejects.toThrow(/Only the index/);
  });

  it("stops when it is told to", async () => {
    const { data } = makeVideo();
    await expect(
      examineVideo(blobOf(data), () => false),
    ).rejects.toBeInstanceOf(StoppedError);
  });
});

describe("videos with an index", () => {
  it("saves everything before the cut", async () => {
    const video = makeVideo({ isIndexFirst: true });
    const file = blobOf(video.data.slice(0, video.pictures[23][1] - 5));
    const damage = await examineVideo(file);
    expect(damage.problem).toBe("cut");
    const repair = await repairWithOwnIndex(file, "Ünfall.mp4", damage);
    expect(repair).toMatchObject({
      filename: "Ünfall-repaired.mp4",
      frames: 23,
      sound: "kept",
      width: 320,
      height: 240,
    });
    expect(repair.seconds).toBeCloseTo(23 / 25);
    expect(repair.statedSeconds).toBeCloseTo(1.6);
    await expectSamePictures(repair.blob, video, upTo(23));
  });

  it("leaves out an empty stretch up to the next key picture", async () => {
    const video = makeVideo();
    const data = video.data.slice();
    data.fill(0, video.pictures[13][0] + 100, video.pictures[15][0] + 50);
    const file = blobOf(data);
    const damage = await examineVideo(file);
    expect(damage.problem).toBe("holes");
    const repair = await repairWithOwnIndex(file, "a.mp4", damage);
    await expectSamePictures(
      repair.blob,
      video,
      upTo(40).filter((index) => index < 13 || index >= 20),
    );
    // The last good picture stays until the next one, so nothing shifts.
    expect(repair.seconds).toBeCloseTo(1.6);
  });

  it("finds an index that a wrong length hides", async () => {
    const { data, media } = makeVideo();
    data.set([0, 0, 1, 0], media[0] - 8);
    const file = blobOf(data);
    const damage = await examineVideo(file);
    expect(damage.problem).toBe("sizes");
    const repair = await repairWithOwnIndex(file, "a.mp4", damage);
    expect(repair.frames).toBe(40);
  });

  it("uses what is left of a cut index", async () => {
    const { data, index } = makeVideo();
    const whole = parseMovie(data.slice(...index));
    const videoIndexSize = whole?.tracks[0].box.length ?? 0;
    // Cut inside the list of sizes of the first track.
    const file = blobOf(data.slice(0, index[0] + 108 + videoIndexSize - 250));
    const damage = await examineVideo(file);
    expect(damage.problem).toBe("index-damaged");
    const own = getOwnReference(damage);
    if (!own) throw new Error("The index should still describe the video.");
    const repair = await repairWithReference(file, "a.mp4", damage, own);
    expect(repair.frames).toBeGreaterThanOrEqual(39);
    expect(repair.sound).toBe("lost");
    expect(repair.seconds).toBeCloseTo(repair.frames / 25);
  });

  it("turns pieces into an ordinary video and drops a cut one", async () => {
    const { data, ends } = makeVideoInPieces();
    expect((await examineVideo(blobOf(data))).problem).toBe("pieces");
    const file = blobOf(data.slice(0, ends[2] - 700));
    const damage = await examineVideo(file);
    expect(damage.problem).toBe("cut");
    const repair = await repairWithOwnIndex(file, "a.mp4", damage);
    expect(repair.frames).toBe(27);
    const [video] = await readTracks(repair.blob);
    expect(video.samples.keys.filter(Boolean)).toHaveLength(3);
  });
});

describe("videos without an index", () => {
  it("finds pictures and sound with the help of a good video", async () => {
    const video = makeVideo({ pictures: 60 });
    // The camera stopped in the middle of a picture.
    const file = blobOf(video.data.slice(0, video.pictures[52][0] + 90));
    const damage = await examineVideo(file);
    const reference = await readReference(blobOf(makeVideo().data));
    const repair = await repairWithReference(file, "a.mp4", damage, reference);
    // The last whole picture has no successor to confirm it, so it is left out.
    expect(repair).toMatchObject({ frames: 51, sound: "kept", isHevc: false });
    await expectSamePictures(repair.blob, video, upTo(51));

    const [, sound] = await readTracks(repair.blob);
    expect(getSeconds(sound)).toBeGreaterThan(1.9);
    const first = sound.samples.offsets[0];
    expect(
      await readBytes(repair.blob, first, first + sound.samples.sizes[0]),
    ).toEqual(soundFrames[0]);
  });

  it("does not keep dates of the good video", async () => {
    const video = makeVideo();
    const file = blobOf(video.data.slice(0, video.index[0]));
    const { blob } = await repairWithReference(
      file,
      "a.mp4",
      await examineVideo(file),
      await readReference(blobOf(makeVideo().data)),
    );
    const [track] = await readTracks(blob);
    const text = Array.from(track.box.subarray(16, 28));
    expect(text.slice(4, 12)).toEqual(new Array(8).fill(0));
  });

  it("starts again at a key picture after a hole", async () => {
    const video = makeVideo({ pictures: 60 });
    const data = video.data.slice(0, video.index[0]);
    data.fill(0, video.pictures[24][0], video.pictures[27][0]);
    const file = blobOf(data);
    const repair = await repairWithReference(
      file,
      "a.mp4",
      await examineVideo(file),
      await readReference(blobOf(makeVideo().data)),
    );
    const [track] = await readTracks(repair.blob);
    expect(track.samples.keys[24]).toBe(true);
    expect(repair.frames).toBeGreaterThanOrEqual(24 + 29);
  });

  it("does not claim success without pictures", async () => {
    const { data, media, index } = makeVideo();
    const file = blobOf(
      data
        .slice(0, index[0])
        .map((value, position) =>
          position < media[0] ? value : (position * 7919) % 251,
        ),
    );
    await expect(
      repairWithReference(
        file,
        "a.mp4",
        await examineVideo(file),
        await readReference(blobOf(makeVideo().data)),
      ),
    ).rejects.toThrow(/No pictures were found/);
  });

  it("refuses a second video that is damaged too", async () => {
    const { data, index } = makeVideo();
    await expect(
      readReference(blobOf(data.slice(0, index[0]))),
    ).rejects.toBeInstanceOf(VideoRepairError);
  });
});

describe("fitToSound", () => {
  it("trusts the sound only when it makes sense", () => {
    expect(fitToSound(300, 10, 11)).toBe(1);
    // The phone recorded slightly fewer pictures than stated.
    expect(fitToSound(1650, 55, 60)).toBeCloseTo(60 / 55);
    // The second video had 30 pictures a second, this one 60.
    expect(fitToSound(3600, 120, 60)).toBe(0.5);
    expect(fitToSound(1000, 33, 12)).toBeUndefined();
  });
});
