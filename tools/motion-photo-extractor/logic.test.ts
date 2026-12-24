import { describe, expect, it } from "vitest";

import { listZipEntries, readZipEntry } from "@/lib/file-tools/zip-reader";
import {
  concat,
  makeBox,
  readFileBoxes,
  viewOf,
} from "@/tools/mp4-repair/boxes";
import { ascii, makeVideo } from "@/tools/mp4-repair/test-video";

import {
  clearVideoNotes,
  createZip,
  extractMotionPhoto,
  MotionPhotoError,
} from "./logic";
import { readSamsungTrailer } from "./samsung";

const video = makeVideo({ pictures: 12 }).data;
const blobOf = (...parts: Uint8Array[]) => new Blob([concat(parts)]);
const bytesOf = async (blob?: Blob) =>
  new Uint8Array((await blob?.arrayBuffer()) ?? new ArrayBuffer(0));
const textOf = async (blob?: Blob) =>
  new TextDecoder("latin1").decode(await bytesOf(blob));

const little = (...values: number[]) => {
  const data = new Uint8Array(values.length * 4);
  values.forEach((value, index) =>
    viewOf(data).setUint32(index * 4, value, true),
  );
  return data;
};

const newNotes = (length: number) =>
  new TextEncoder().encode(
    `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description dc:title="Zoë 日" GCamera:MotionPhoto="1" GCamera:MotionPhotoVersion="1"><Container:Directory><rdf:Seq><rdf:li><Container:Item Item:Semantic="Primary" Item:Mime="image/jpeg"/></rdf:li><rdf:li><Container:Item Item:Semantic="GainMap" Item:Length="8"/></rdf:li><rdf:li><Container:Item Item:Semantic="MotionPhoto" Item:Length="${length}"/></rdf:li></rdf:Seq></Container:Directory></rdf:Description></rdf:RDF></x:xmpmeta>`,
  );

const makeJpeg = (notes: Uint8Array = new Uint8Array(0)) =>
  concat([
    ascii("\xff\xd8\xff\xe1"),
    notes,
    ascii("picture data\xff\xd9\xff\xd8gain\xff\xd9"),
  ]);

/** Extra data as Samsung phones write it, with a list at the end. */
function makeTrailer(blocks: readonly (readonly [string, Uint8Array])[]) {
  const parts = blocks.map(([name, data], index) =>
    concat([
      Uint8Array.of(0, 0, index, 10),
      little(name.length),
      ascii(name),
      data,
    ]),
  );
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  let position = 0;
  const entries = parts.map((part) => {
    const entry = concat([
      part.slice(0, 4),
      little(size - position, part.length),
    ]);
    position += part.length;
    return entry;
  });
  const list = concat([ascii("SEFH"), little(107, parts.length), ...entries]);
  return concat([...parts, list, little(list.length), ascii("SEFT")]);
}

const time = ["Image_UTC_Data", ascii("1700000000000")] as const;

async function expectNoVideo(photo?: Blob) {
  expect(photo).toBeDefined();
  if (!photo) return;
  await expect(extractMotionPhoto(photo, "a.jpg")).rejects.toThrow(/no video/);
}

describe("JPG photos", () => {
  it("splits a Google motion photo", async () => {
    const photo = makeJpeg(newNotes(video.length));
    const result = await extractMotionPhoto(
      blobOf(photo, video),
      "PXL_2024.MP.jpg",
    );
    expect(result.videoName).toBe("PXL_2024.mp4");
    expect(result.photoName).toBe("PXL_2024-photo.jpg");
    expect(await bytesOf(result.video)).toEqual(video);

    // Same length, so that the second picture stays in its place.
    expect(result.photo?.size).toBe(photo.length);
    const text = new TextDecoder().decode(await bytesOf(result.photo));
    expect(text).not.toContain("MotionPhoto");
    expect(text).toContain("GainMap");
    expect(text).toContain("Zoë 日");
    await expectNoVideo(result.photo);
  });

  it("splits an older Google motion photo", async () => {
    const photo = makeJpeg(
      ascii(
        `<x:xmpmeta><rdf:Description GCamera:MicroVideo="1" GCamera:MicroVideoOffset="${video.length}"/></x:xmpmeta>`,
      ),
    );
    const result = await extractMotionPhoto(
      blobOf(photo, video),
      "MVIMG_2019.jpg",
    );
    expect(await bytesOf(result.video)).toEqual(video);
    expect(await textOf(result.photo)).not.toContain("MicroVideo");
  });

  it("splits a Samsung motion photo and keeps its other data", async () => {
    const trailer = makeTrailer([
      time,
      ["MotionPhoto_Data", video],
      ["MCC_Data", ascii("234")],
    ]);
    const result = await extractMotionPhoto(
      blobOf(makeJpeg(), trailer),
      "20240101_120000.jpg",
    );
    expect(await bytesOf(result.video)).toEqual(video);
    const left = await bytesOf(result.photo);
    expect(left.slice(0, makeJpeg().length)).toEqual(makeJpeg());
    expect(readSamsungTrailer(left)?.blocks.map(({ name }) => name)).toEqual([
      "Image_UTC_Data",
      "MCC_Data",
    ]);
    await expectNoVideo(result.photo);
  });

  it("finds the video when nothing points to it", async () => {
    const result = await extractMotionPhoto(
      blobOf(makeJpeg(newNotes(5)), ascii("ftyp"), video, ascii("LIVE_123")),
      "IMG_1.jpg",
    );
    expect(await bytesOf(result.video)).toEqual(video);
  });
});

describe("HEIC photos", () => {
  const heic = concat([
    makeBox("ftyp", ascii("heic\0\0\0\0mif1heic")),
    makeBox("meta", ascii("\0\0\0\0where the picture is")),
    makeBox("mdat", newNotes(video.length), ascii("picture")),
  ]);

  it("splits a photo with a video box", async () => {
    const result = await extractMotionPhoto(
      blobOf(heic, makeBox("mpvd", video)),
      "a.heic",
    );
    expect(await bytesOf(result.video)).toEqual(video);
    expect(result.photo?.size).toBe(heic.length);
    expect(await textOf(result.photo)).not.toContain("MotionPhoto");
  });

  it("follows the reference in newer Samsung photos", async () => {
    const reference = new Uint8Array(12);
    reference.set(ascii("mpv2"));
    viewOf(reference).setUint32(4, heic.length + 8);
    viewOf(reference).setUint32(8, video.length);
    const extra = makeBox(
      "sefd",
      makeTrailer([time, ["MotionPhoto_Data", reference]]),
    );
    const result = await extractMotionPhoto(
      blobOf(heic, makeBox("mpvd", video, extra)),
      "a.heic",
    );
    expect(await bytesOf(result.video)).toEqual(video);
    if (!result.photo) throw new Error("The photo should be separate.");
    const boxes = await readFileBoxes(result.photo);
    expect(boxes.map(({ type }) => type)).toEqual([
      "ftyp",
      "meta",
      "mdat",
      "sefd",
    ]);
    expect(boxes.at(-1)?.statedEnd).toBe(result.photo.size);
    await expectNoVideo(result.photo);
  });

  it("splits an older Samsung photo", async () => {
    const extra = makeTrailer([time, ["MotionPhoto_Data", video]]);
    const result = await extractMotionPhoto(
      blobOf(heic, makeBox("sefd", extra)),
      "a.heic",
    );
    expect(await bytesOf(result.video)).toEqual(video);
    await expectNoVideo(result.photo);
  });

  it("explains Live Photos", async () => {
    const photo = concat([
      heic.slice(0, 20),
      heic.slice(20),
      makeBox("free", ascii("Apple iOS\0")),
    ]);
    await expect(extractMotionPhoto(blobOf(photo), "a.heic")).rejects.toThrow(
      /separate \.mov/,
    );
  });
});

describe("unusable files", () => {
  it.each([
    [new Uint8Array(0), /empty/],
    [video, /already a video/],
    [ascii("%PDF-1.7 something"), /not a JPG or HEIC/],
    [makeJpeg(), /no video/],
    [
      concat([makeJpeg(newNotes(video.length)), video.slice(0, 2000)]),
      /part of it is missing/,
    ],
  ])("says what is wrong", async (data, message) => {
    await expect(extractMotionPhoto(blobOf(data), "a.jpg")).rejects.toThrow(
      message,
    );
  });

  it("survives a damaged list at the end", async () => {
    const trailer = makeTrailer([time]);
    viewOf(trailer).setUint32(trailer.length - 24, 0xfffffff0, true);
    expect(readSamsungTrailer(trailer)).toBeUndefined();
    await expect(
      extractMotionPhoto(blobOf(makeJpeg(), trailer), "a.jpg"),
    ).rejects.toBeInstanceOf(MotionPhotoError);
  });
});

describe("clearVideoNotes", () => {
  it("keeps the length and all other notes", () => {
    const packet =
      "<rdf:li>one</rdf:li><Camera:MotionPhoto>1</Camera:MotionPhoto><a b='c'/>";
    const cleared = clearVideoNotes(packet);
    expect(cleared).toHaveLength(packet.length);
    expect(cleared.replace(/ {2,}/, "")).toBe("<rdf:li>one</rdf:li><a b='c'/>");
    expect(clearVideoNotes("<a/>")).toBe("<a/>");
  });
});

describe("createZip", () => {
  it("packs files, even with equal names", async () => {
    const zip = await createZip([
      { name: "ä.mp4", blob: blobOf(ascii("first")) },
      { name: "ä.mp4", blob: blobOf(ascii("second")) },
    ]);
    const entries = await listZipEntries(zip);
    expect(entries.map(({ name }) => name)).toEqual(["ä.mp4", "ä (2).mp4"]);
    expect(await readZipEntry(zip, entries[1])).toEqual(ascii("second"));
  });
});
