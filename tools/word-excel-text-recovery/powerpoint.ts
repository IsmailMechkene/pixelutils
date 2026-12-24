import {
  decodeXml,
  getRelationsPath,
  readRelations,
  runInSlices,
  type OfficePackage,
} from "./package";
import { count, type Recovery } from "./result";
import { readStories, type Block } from "./story";
import { findXmlDamage, getXmlAttribute, scanXml } from "./xml";

const slidePattern = /^ppt\/slides\/slide\d+\.xml$/;

export async function recoverPowerPoint(
  source: OfficePackage,
): Promise<Recovery> {
  const lost: string[] = [];
  const blocks: Block[] = [];
  let notes = 0;
  let damagedParts = false;
  const readText = async (name: string) =>
    decodeXml((await source.read(name))?.data ?? new Uint8Array());
  const readBlocks = async (name: string) => {
    const part = await source.read(name);
    if (!part) return undefined;
    const xml = decodeXml(part.data);
    const { stories, damaged } = await runInSlices(
      readStories(xml.slice(0, part.intact ? undefined : findXmlDamage(xml)), {
        describe: ({ placeholder, level }) =>
          /^(?:ctrT|t)itle$/.test(placeholder ?? "")
            ? { heading: 2 }
            : level
              ? { marker: "•", level: Math.min(8, level) }
              : {},
      }),
    );
    return {
      blocks: stories
        .flatMap((story) => story.blocks)
        .filter((block) => block.kind === "table" || block.text.trim()),
      damaged: damaged || !part.intact,
    };
  };

  const relations = readRelations(
    await readText("ppt/_rels/presentation.xml.rels"),
    "ppt/presentation.xml",
  );
  const slides: string[] = [];
  for (const token of scanXml(await readText("ppt/presentation.xml"))) {
    if (token.kind !== "open" || token.name !== "sldId") continue;
    const path = relations.get(
      // "id" is a number of its own, "r:id" names the slide.
      getXmlAttribute(token.attributes, "r:id") ?? "",
    );
    if (path && !slides.includes(path)) slides.push(path);
  }
  const others = source.names
    .filter((name) => slidePattern.test(name) && !slides.includes(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (slides.length === 0 && others.length > 0) {
    lost.push("The order of the slides. They are sorted by their file number.");
  }
  slides.push(...others);

  let recovered = 0;
  for (const [index, slide] of slides.entries()) {
    const label = `Slide ${index + 1}`;
    const content = await readBlocks(slide);
    if (!content) {
      lost.push(`${label}. This part of the file is missing.`);
      continue;
    }
    if (content.damaged) {
      lost.push(`Part of the text on ${label.toLowerCase()}.`);
    }
    recovered += 1;
    blocks.push(
      { kind: "paragraph", text: label, heading: 1 },
      ...content.blocks,
    );
    const slideRelations = readRelations(
      await readText(getRelationsPath(slide)),
      slide,
    );
    for (const target of slideRelations.values()) {
      const isNotes = target.startsWith("ppt/notesSlides/");
      if (!isNotes && !/^ppt\/diagrams\/data\d*\.xml$/.test(target)) continue;
      const extra = await readBlocks(target);
      damagedParts ||= !extra || extra.damaged;
      if (!extra?.blocks.length) continue;
      if (isNotes) {
        notes += 1;
        blocks.push({ kind: "paragraph", text: "Speaker notes", heading: 3 });
      }
      blocks.push(...extra.blocks);
    }
  }
  if (recovered === 0) blocks.length = 0;
  if (damagedParts) lost.push("Some speaker notes or text in diagrams.");
  if (slides.length === 0) {
    lost.push("The slides. These parts of the file are missing.");
  }
  return {
    blocks,
    sheets: [],
    found: [
      ...(recovered > 0 ? [count(recovered, "slide")] : []),
      ...(notes > 0 ? [`speaker notes for ${count(notes, "slide")}`] : []),
    ],
    lost,
  };
}
