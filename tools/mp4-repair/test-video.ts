import { concat, makeBox, uint32, type Bytes } from "./boxes";

/**
 * Builds small H.264 videos with AAC sound for the tests: real structure and
 * valid headers, but no real picture. Only test files import this.
 */

export const ascii = (value: string): Bytes =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));

export const fromHex = (value: string): Bytes =>
  Uint8Array.from(value.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** Packs bits given as text. "u5" style numbers are written by `ue`. */
function pack(bits: string): Bytes {
  const padded = bits.padEnd(Math.ceil(bits.length / 8) * 8, "0");
  return Uint8Array.from(padded.match(/.{8}/g) ?? [], (byte) =>
    parseInt(byte, 2),
  );
}

const fixed = (value: number, width: number) =>
  value.toString(2).padStart(width, "0");

function ue(value: number) {
  const code = (value + 1).toString(2);
  return "0".repeat(code.length - 1) + code;
}

// Baseline: 4 bits for the count, order by turn, 320 × 240, progressive.
const sequence = concat([
  Uint8Array.of(0x67, 66, 0, 30),
  pack(
    `${ue(0)}${ue(0)}${ue(2)}${ue(1)}0${ue(19)}${ue(14)}1${"1"}${"0"}${"0"}1`,
  ),
]);
const picture = concat([Uint8Array.of(0x68), pack(`${ue(0)}${ue(0)}001`)]);

/** One picture. Its data never has two zeros in a row, as in real videos. */
export function makePicture(index: number, keyEvery = 10, size = 300) {
  const count = index % keyEvery;
  const isKey = count === 0;
  const header = pack(
    `${ue(0)}${ue(isKey ? 7 : 5)}${ue(0)}${fixed(count % 16, 4)}${
      isKey ? ue(index % 3) : ""
    }1`,
  );
  const data = Uint8Array.from(
    { length: size + (index % 7) },
    (_, position) => ((position * 31 + index * 17) % 254) + 1,
  );
  const unit = concat([Uint8Array.of(isKey ? 0x65 : 0x41), header, data]);
  return concat([uint32(unit.length), unit]);
}

/** AAC frames that ffmpeg wrote: stereo, 44.1 kHz. */
export const soundFrames = [
  "2115c5e8ddff3fd7f6ffce70c6e5b26b7324d88ce57e56b4ad485f13d6e08d9beb5a33b3d1a96af46c946a99ec93e126b9ccde673dfc7ffe9ffffffba5cb97241f28a2891145144806114514511451451451445145145145145145145145145c",
  "2115c5e884025575fb7fdf83cf84a4c9755758229529d4d9e8851a6c60529c090638a03205b2bb8bb9f913fb604801e0aef19bcde73cfffd9fedffffff75c9725c822444889114512500c228a28a28a28a28a28a28a28a288a28a28a28a28a28a2e0",
  "2115c5e95dfe7edfb7f3f1d569caaaf1aa95281989a8ccefb8e930b693d417ec03112557df52377d51901b99b71b405de6772bbbdef7bce77fff63f6fffdff79725c97209e79e739fd7d7d4ec1709e79e7ea9e79e79ff53cf3cf3cf3cffafd4ffafd7ea7fd7ebf53f0",
].map(fromHex);

interface TrackPlan {
  readonly id: number;
  readonly handler: "vide" | "soun";
  readonly timescale: number;
  readonly entry: Bytes;
  readonly duration: number;
  readonly offsets: readonly number[];
  readonly sizes: readonly number[];
  readonly keys?: readonly number[];
}

function makeTrak(track: TrackPlan) {
  const total = track.duration * track.sizes.length;
  const count = track.sizes.length;
  return makeBox(
    "trak",
    makeBox(
      "tkhd",
      uint32(
        7,
        1111,
        2222,
        track.id,
        0,
        Math.round((total / track.timescale) * 1000),
      ),
      new Uint8Array(60),
    ),
    makeBox(
      "mdia",
      makeBox("mdhd", uint32(0, 1111, 2222, track.timescale, total, 0)),
      makeBox("hdlr", uint32(0, 0), ascii(track.handler), new Uint8Array(13)),
      makeBox(
        "minf",
        makeBox(
          "stbl",
          makeBox("stsd", uint32(0, 1), track.entry),
          makeBox("stts", uint32(0, 1, count, track.duration)),
          ...(track.keys
            ? [makeBox("stss", uint32(0, track.keys.length, ...track.keys))]
            : []),
          makeBox("stsc", uint32(0, 1, 1, 1, 1)),
          makeBox("stsz", uint32(0, 0, count, ...track.sizes)),
          makeBox("stco", uint32(0, count, ...track.offsets)),
        ),
      ),
    ),
  );
}

export const videoEntry = makeBox(
  "avc1",
  new Uint8Array(24),
  Uint8Array.of(320 >> 8, 320 & 255, 0, 240),
  new Uint8Array(50),
  makeBox(
    "avcC",
    Uint8Array.of(1, 66, 0, 30, 0xff, 0xe1, 0, sequence.length),
    sequence,
    Uint8Array.of(1, 0, picture.length),
    picture,
  ),
);

export const soundEntry = makeBox(
  "mp4a",
  new Uint8Array(16),
  Uint8Array.of(0, 2, 0, 16, 0, 0, 0, 0, 0xac, 0x44, 0, 0),
  makeBox(
    "esds",
    uint32(0),
    Uint8Array.of(3, 22, 0, 1, 0, 4, 17, 0x40, 0x15),
    new Uint8Array(11),
    Uint8Array.of(5, 2, 0x12, 0x10),
  ),
);

export interface VideoPlan {
  readonly pictures?: number;
  readonly withSound?: boolean;
  readonly isIndexFirst?: boolean;
  /** Extra boxes at the end of the index. */
  readonly extra?: readonly Uint8Array[];
}

export interface TestVideo {
  readonly data: Bytes;
  readonly index: readonly [start: number, end: number];
  readonly media: readonly [start: number, end: number];
  readonly pictures: readonly (readonly [start: number, end: number])[];
}

/** 25 pictures a second. Two sound frames follow every picture. */
export function makeVideo({
  pictures = 40,
  withSound = true,
  isIndexFirst = false,
  extra = [],
}: VideoPlan = {}): TestVideo {
  const fileType = makeBox("ftyp", ascii("isom"), uint32(512), ascii("isom"));
  const parts: Bytes[] = [];
  const video = { offsets: [] as number[], sizes: [] as number[] };
  const sound = { offsets: [] as number[], sizes: [] as number[] };
  let position = 0;
  const add = (list: typeof video, part: Bytes) => {
    list.offsets.push(position);
    list.sizes.push(part.length);
    parts.push(part);
    position += part.length;
  };
  for (let index = 0; index < pictures; index += 1) {
    add(video, makePicture(index));
    if (!withSound) continue;
    add(sound, soundFrames[index % 3]);
    if (index % 4 !== 3) add(sound, soundFrames[(index + 1) % 3]);
  }

  const makeIndex = (start: number) => {
    const move = (offset: number) => offset + start;
    return makeBox(
      "moov",
      makeBox(
        "mvhd",
        uint32(0, 1111, 2222, 1000, pictures * 40),
        new Uint8Array(80),
      ),
      makeTrak({
        id: 1,
        handler: "vide",
        timescale: 12800,
        entry: videoEntry,
        duration: 512,
        offsets: video.offsets.map(move),
        sizes: video.sizes,
        keys: video.offsets.flatMap((_, index) =>
          index % 10 === 0 ? [index + 1] : [],
        ),
      }),
      ...(withSound
        ? [
            makeTrak({
              id: 2,
              handler: "soun",
              timescale: 44100,
              entry: soundEntry,
              duration: 1024,
              offsets: sound.offsets.map(move),
              sizes: sound.sizes,
            }),
          ]
        : []),
      ...extra,
    );
  };
  const indexSize = makeIndex(0).length;
  const start = fileType.length + (isIndexFirst ? indexSize : 0) + 8;
  const index = makeIndex(start);
  const media = makeBox("mdat", ...parts);
  const indexStart = isIndexFirst ? fileType.length : start + position;
  return {
    data: concat(
      isIndexFirst ? [fileType, index, media] : [fileType, media, index],
    ),
    index: [indexStart, indexStart + indexSize],
    media: [start, start + position],
    pictures: video.offsets.map((offset, item) => [
      start + offset,
      start + offset + video.sizes[item],
    ]),
  };
}

/** The same video in pieces of ten pictures, without sound. */
export function makeVideoInPieces(pieces = 4) {
  const { data, index } = makeVideo({ pictures: 1, withSound: false });
  const source = data.slice(index[0], index[1]);
  // An index without samples: every table gets a count of zero.
  const empty = makeVideo({
    pictures: 0,
    withSound: false,
    extra: [makeBox("mvex", makeBox("trex", uint32(0, 1, 1, 512, 0, 0)))],
  });
  const parts: Bytes[] = [
    data.slice(0, 20),
    empty.data.slice(empty.index[0], empty.index[1]),
  ];
  const ends: number[] = [];
  for (let piece = 0; piece < pieces; piece += 1) {
    const pictures = Array.from({ length: 10 }, (_, item) =>
      makePicture(piece * 10 + item),
    );
    const makeList = (offset: number) =>
      makeBox(
        "moof",
        makeBox("mfhd", uint32(0, piece + 1)),
        makeBox(
          "traf",
          makeBox("tfhd", uint32(0x20000, 1)),
          makeBox("tfdt", uint32(0, piece * 10 * 512)),
          makeBox(
            "trun",
            uint32(
              0x601,
              10,
              offset,
              ...pictures.flatMap((data, item) => [
                data.length,
                item === 0 ? 0x2000000 : 0x1010000,
              ]),
            ),
          ),
        ),
      );
    parts.push(makeList(makeList(0).length + 8), makeBox("mdat", ...pictures));
    ends.push(parts.reduce((sum, part) => sum + part.length, 0));
  }
  return { data: concat(parts), ends, source };
}
