import { sanitizeFilename } from "@/lib/file-tools/attachments";

import { isCompoundFile, readCompoundStream } from "./compound-file";
import {
  createSharedContent,
  hasText,
  markHeadings,
  type WordPerfectDocument,
} from "./document";
import { ReadContext, type ReadResult } from "./reader";
import { detectVersion4, readVersion4 } from "./version4";
import { readVersion5 } from "./version5";
import { readVersion6 } from "./version6";
import { readMacVersion } from "./version-mac";

export const maxWordPerfectBytes = 100 * 1024 * 1024;

export class WordPerfectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WordPerfectError";
  }
}

type Reader = (data: Uint8Array, context: ReadContext) => ReadResult;

const passwordMessage =
  "This document is protected with a password, so its text is scrambled. Open it in WordPerfect with the password, choose File, Save As, clear the password box, and use the new copy here.";

function startsWith(data: Uint8Array, text: string, offset = 0) {
  return Array.from(text).every(
    (character, index) => data[offset + index] === character.charCodeAt(0),
  );
}

function hasWordPerfectHeader(data: Uint8Array) {
  return data.length >= 16 && data[0] === 0xff && startsWith(data, "WPC", 1);
}

/** WordPerfect wrote some other files with the same header. */
const otherFileTypes: Readonly<Record<number, string>> = {
  1: "a WordPerfect macro",
  2: "a WordPerfect help file",
  3: "a WordPerfect keyboard file",
  11: "a WordPerfect dictionary",
  16: "a WordPerfect printer file",
  19: "a WordPerfect printer file",
  22: "a WordPerfect picture (.wpg)",
};

function describeOtherFile(data: Uint8Array) {
  if (startsWith(data, "%PDF"))
    return "a PDF. Rename it so that it ends in .pdf";
  if (startsWith(data, "{\\rtf")) {
    return "an RTF document. Rename it so that it ends in .rtf and open it in Word or LibreOffice";
  }
  if (startsWith(data, "PK\x03\x04")) {
    return "a ZIP or a newer Word, Excel or OpenDocument file. Rename it so that it ends in .docx or .zip and try to open it";
  }
  if (isCompoundFile(data)) {
    return "an older Microsoft Office file. Rename it so that it ends in .doc and open it in Word or LibreOffice";
  }
  return undefined;
}

function chooseReader(data: Uint8Array): { reader: Reader; version: string } {
  if (data.length === 0) {
    throw new WordPerfectError(
      "This file is empty. Copy it again from the original disk or email.",
    );
  }
  if (!hasWordPerfectHeader(data)) {
    // Marks a WordPerfect 4.2 document with a password.
    if (startsWith(data, "\xfe\xff\x61\x61")) {
      throw new WordPerfectError(passwordMessage);
    }
    const other = describeOtherFile(data);
    if (other) {
      throw new WordPerfectError(
        `This is not a WordPerfect document. It looks like ${other}.`,
      );
    }
    const old = detectVersion4(data);
    if (old) {
      return {
        reader: readVersion4,
        version: old === "text" ? "Plain text" : "WordPerfect 4.2",
      };
    }
    throw new WordPerfectError(
      "This does not look like a WordPerfect document, or its beginning is damaged. The Unknown File Identifier can tell you what it is.",
    );
  }

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const product = data[8];
  const type = data[9];
  const major = data[10];
  const minor = data[11];
  if (product !== 1 || (type !== 10 && type !== 44)) {
    const name = product === 1 ? otherFileTypes[type] : undefined;
    throw new WordPerfectError(
      `This file belongs to WordPerfect or a related program, but it is ${name ?? "not a text document"}.`,
    );
  }
  if (view.getUint16(12, true) !== 0) {
    throw new WordPerfectError(passwordMessage);
  }
  if (view.getUint32(4, true) >= data.length) {
    throw new WordPerfectError(
      "This document is cut off before its text begins. Copy it again from the original disk, email or backup.",
    );
  }
  if (type === 44 && major >= 2 && major <= 4) {
    return { reader: readMacVersion, version: "WordPerfect for Mac" };
  }
  if (type === 10 && major === 0) {
    return { reader: readVersion5, version: `WordPerfect 5.${minor}` };
  }
  if (type === 10 && major === 2) {
    return { reader: readVersion6, version: "WordPerfect 6 or later" };
  }
  throw new WordPerfectError(
    "This document comes from a WordPerfect version that this tool does not know.",
  );
}

/** Opens a document of any supported version. */
export function openWordPerfect(file: Uint8Array): WordPerfectDocument {
  let data = file;
  if (file[0] === 0 && hasWordPerfectHeader(file.subarray(128))) {
    // Old Mac archives put 128 bytes about the file in front of it, and other
    // data behind it.
    const size = new DataView(file.buffer, file.byteOffset + 83).getUint32(0);
    data = file.subarray(128, size > 0 ? 128 + size : undefined);
  } else if (isCompoundFile(file)) {
    data = readCompoundStream(file, "PerfectOffice_MAIN") ?? file;
  }
  const { reader, version } = chooseReader(data);
  let shared = createSharedContent();
  let result = reader(data, new ReadContext(shared));
  if (!result.complete) {
    // Rather show deleted text than lose everything after it.
    shared = createSharedContent();
    result = reader(data, new ReadContext(shared, true));
  }
  if (
    !hasText(result.blocks) &&
    shared.notes.length === 0 &&
    shared.pageTexts.length === 0
  ) {
    throw new WordPerfectError(
      shared.pictures > 0
        ? "This document holds only pictures, which this tool cannot show. LibreOffice can open it."
        : "The document was recognized, but there is no text in it.",
    );
  }
  return {
    version,
    blocks: markHeadings(trimEmptyEnd(result.blocks)),
    notes: shared.notes,
    pageTexts: shared.pageTexts,
    comments: shared.comments,
    pictures: shared.pictures,
    damaged: shared.damaged,
  };
}

function trimEmptyEnd(blocks: WordPerfectDocument["blocks"]) {
  let end = blocks.length;
  while (end > 0 && !hasText(blocks.slice(end - 1, end))) end -= 1;
  return blocks.slice(0, end);
}

/** The name for a converted copy, such as "letter.docx" for "letter.wpd". */
export function createOutputName(name: string, extension: string) {
  const stem = sanitizeFilename(name).replace(
    /\.(?:wpd?|wp[456]\d?|wpt|doc|frm)$/i,
    "",
  );
  return `${stem || "document"}.${extension}`;
}
