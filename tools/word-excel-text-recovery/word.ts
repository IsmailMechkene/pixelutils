import { createDescriber, readNumbering, readStyles } from "./numbering";
import {
  decodeXml,
  isPartLost,
  runInSlices,
  type OfficePackage,
} from "./package";
import { count, type Recovery } from "./result";
import { findXmlDamage } from "./xml";
import { readStories, type Block, type Story } from "./story";

const isFilled = (block: Block) =>
  block.kind === "table" || block.text.trim() !== "";
const isListItem = (block: Block) =>
  block.kind === "paragraph" && block.marker !== undefined;
const hasText = (blocks: readonly Block[]) => blocks.some(isFilled);

const sortByNumber = (names: string[]) =>
  names.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

/** Puts the number of a note in front of its first paragraph. */
function labelStory(label: string, blocks: readonly Block[]): Block[] {
  const [first, ...rest] = blocks.filter(isFilled);
  if (!first) return [];
  return first.kind === "paragraph"
    ? [{ kind: "paragraph", text: `${label} ${first.text.trim()}` }, ...rest]
    : [{ kind: "paragraph", text: label }, first, ...rest];
}

export async function recoverWord(source: OfficePackage): Promise<Recovery> {
  const found: string[] = [];
  const lost: string[] = [];
  const blocks: Block[] = [];
  const readText = async (name: string) => {
    const part = await source.read(name);
    return part && { text: decodeXml(part.data), intact: part.intact };
  };

  // These two come late in the file, but the text needs them first.
  const styles = await readText("word/styles.xml");
  const numbering = await readText("word/numbering.xml");
  const describe = createDescriber(
    styles && readStyles(styles.text),
    numbering && readNumbering(numbering.text),
  );

  // Notes are numbered in the order in which the text mentions them.
  const references = {
    footnote: new Map<string, number>(),
    endnote: new Map<string, number>(),
  };
  const formatReference = (kind: "footnote" | "endnote", id: string) => {
    const known = references[kind];
    if (!known.has(id)) known.set(id, known.size + 1);
    return kind === "footnote"
      ? `[${known.get(id)}]`
      : `[endnote ${known.get(id)}]`;
  };

  // Strict and older files can name the main part differently.
  const mainName =
    source.names.find((name) => name === "word/document.xml") ??
    source.names.find((name) => /^word\/document\d*\.xml$/.test(name)) ??
    "word/document.xml";
  const main = await readText(mainName);
  if (main) {
    // Text behind a damaged place is a mix of right and wrong, and there is
    // little of it. In a sound part, odd XML is only the habit of a program.
    const end = main.intact ? main.text.length : findXmlDamage(main.text);
    const { stories, damaged } = await runInSlices(
      readStories(main.text.slice(0, end), {
        describe,
        reference: formatReference,
      }),
    );
    const mainBlocks = stories.flatMap((story) => story.blocks);
    blocks.push(...mainBlocks);
    const paragraphs = mainBlocks.filter(
      (block) => block.kind === "paragraph" && block.text.trim(),
    ).length;
    const tables = mainBlocks.filter(({ kind }) => kind === "table").length;
    if (paragraphs + tables > 0) {
      found.push(
        [
          paragraphs > 0 ? count(paragraphs, "paragraph") : "",
          tables > 0 ? count(tables, "table") : "",
        ]
          .filter(Boolean)
          .join(" and "),
      );
    }
    if (!main.intact || damaged) {
      lost.push(
        "Part of the main text. It stops at the damaged place, and what came after it is gone. Check the last words too.",
      );
    }
    if (hasText(mainBlocks)) {
      if (isPartLost(source, "word/styles.xml", styles)) {
        lost.push("Some styles, so headings may look like normal text.");
      }
      if (
        isPartLost(source, "word/numbering.xml", numbering) &&
        mainBlocks.some(isListItem)
      ) {
        lost.push("Some list numbers. Those items have a bullet instead.");
      }
    }
  } else {
    lost.push("The main text. This part of the file is missing.");
  }

  const addSection = async (
    names: string[],
    title: string,
    singular: string,
    plural: string,
    convert: (story: Story) => Block[],
  ) => {
    const section: Block[] = [];
    let amount = 0;
    const seen = new Set<string>();
    for (const name of sortByNumber(names)) {
      const part = await readText(name);
      const { stories, damaged } = await runInSlices(
        readStories(part?.text ?? "", { describe }),
      );
      for (const story of stories) {
        const converted = convert(story);
        // Many sections repeat the same header.
        const key = JSON.stringify(converted);
        if (!hasText(converted) || seen.has(key)) continue;
        seen.add(key);
        section.push(...converted);
        amount += 1;
      }
      if (!part?.intact || damaged) {
        const text = `Some of the ${plural}.`;
        if (!lost.includes(text)) lost.push(text);
      }
    }
    if (amount === 0) return;
    found.push(count(amount, singular, plural));
    blocks.push({ kind: "paragraph", text: title, heading: 1 }, ...section);
  };
  const named = (pattern: RegExp) =>
    source.names.filter((name) => pattern.test(name));

  await addSection(
    named(/^word\/footnotes\d*\.xml$/),
    "Footnotes",
    "footnote",
    "footnotes",
    (story) => labelStory(formatReference("footnote", story.id), story.blocks),
  );
  await addSection(
    named(/^word\/endnotes\d*\.xml$/),
    "Endnotes",
    "endnote",
    "endnotes",
    (story) => labelStory(formatReference("endnote", story.id), story.blocks),
  );
  await addSection(
    named(/^word\/comments\d*\.xml$/),
    "Comments",
    "comment",
    "comments",
    (story) => labelStory(`${story.author || "Unknown author"}:`, story.blocks),
  );
  await addSection(
    named(/^word\/(?:header|footer)\d*\.xml$/),
    "Headers and footers",
    "header or footer",
    "headers and footers",
    (story) => story.blocks.filter(isFilled),
  );
  await addSection(
    named(/^word\/diagrams\/data\d*\.xml$/),
    "Text in diagrams",
    "diagram",
    "diagrams",
    (story) => story.blocks.filter(isFilled),
  );
  return { blocks, sheets: [], found, lost };
}
