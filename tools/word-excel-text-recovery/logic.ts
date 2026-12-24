import {
  createUniqueName,
  sanitizeFilename,
  type ExtractedFile,
} from "@/lib/file-tools/attachments";
import { ZipError } from "@/lib/file-tools/zip-reader";
import { listCompoundFile } from "@/tools/unknown-file-identifier/containers";
import { identifyFile } from "@/tools/unknown-file-identifier/logic";

import { recoverExcel } from "./excel";
import { openPackage, undoTextMode, type OfficePackage } from "./package";
import { recoverPowerPoint } from "./powerpoint";
import { repairPackage } from "./repair";
import type { Recovery } from "./result";
import { recoverWord } from "./word";

export const maxDamagedFileBytes = 200 * 1024 * 1024;
const maxImageBytes = 300 * 1024 * 1024;

export type OfficeKind = "word" | "excel" | "powerpoint";

export type RecoveryErrorCode =
  | "empty"
  | "zeros"
  | "password"
  | "old-word"
  | "old-excel"
  | "old-powerpoint"
  | "binary-excel"
  | "open-document"
  | "other-zip"
  | "other-file"
  | "nothing-left"
  | "no-text"
  | "too-large";

const errorMessages: Readonly<Record<RecoveryErrorCode, string>> = {
  empty:
    "This file is empty: its size is 0 bytes, so there is nothing to recover. Look for an older copy, such as an email attachment, a backup, or a previous version in OneDrive or Windows.",
  zeros:
    "This file contains only zeros. The computer or USB drive reserved space for it but never wrote the content, often after a power cut or a crash. No tool can bring text back from this copy. Look for an older version, a backup or an AutoRecover file.",
  password:
    "This file is protected with a password, so its content is encrypted. Without the password nothing can be read, and this tool cannot remove it. If you know the password and Office still says the file is damaged, look for another copy.",
  "old-word":
    "This is an older Word document (.doc), which is built in a different way. This tool only reads .docx. In Word, choose File, Open, select the file, open the arrow next to Open and choose Open and Repair. LibreOffice Writer often opens damaged .doc files too.",
  "old-excel":
    "This is an older Excel workbook (.xls), which is built in a different way. This tool only reads .xlsx. In Excel, choose File, Open, select the file, open the arrow next to Open and choose Open and Repair. LibreOffice Calc often opens damaged .xls files too.",
  "old-powerpoint":
    "This is an older PowerPoint presentation (.ppt), which is built in a different way. This tool only reads .pptx. Try opening it in LibreOffice Impress.",
  "binary-excel":
    "This is an Excel binary workbook (.xlsb), which this tool cannot read. Try Open and Repair in Excel, or open it in LibreOffice Calc.",
  "open-document":
    "This is an OpenDocument file from LibreOffice or OpenOffice. This tool only reads Word, Excel and PowerPoint files. Open it in LibreOffice, which offers to repair damaged files.",
  "other-zip":
    "This is a ZIP archive, but it holds no Word, Excel or PowerPoint content. If your document is inside it, unpack the archive first and choose the document.",
  "other-file":
    "This is not a Word, Excel or PowerPoint file. Try the Unknown File Identifier to see what it is.",
  "nothing-left":
    "No readable part of a document is left in this file. Its content was overwritten or never saved completely. Look for an older version, a backup, or the copy that was sent by email.",
  "no-text":
    "This file is not damaged in a way this tool can see, but it contains no text and no pictures. If you expected a text, it was probably never saved here. Look for another copy or an AutoRecover file.",
  "too-large":
    "This file has too many parts to open safely in a browser. Try LibreOffice on a computer.",
};

export class RecoveryError extends Error {
  constructor(
    readonly code: RecoveryErrorCode,
    message = errorMessages[code],
  ) {
    super(message);
    this.name = "RecoveryError";
  }
}

export interface RecoveredDocument extends Recovery {
  readonly kind: OfficeKind;
  readonly images: readonly ExtractedFile[];
  /** The whole file with its layout, when only its wrapping was damaged. */
  readonly repaired?: Uint8Array<ArrayBuffer>;
  /** Nothing wrong was found, so the file itself may be fine. */
  readonly undamaged: boolean;
}

function findKind(names: readonly string[]): OfficeKind | undefined {
  for (const name of names) {
    if (name.startsWith("word/")) return "word";
    if (name.startsWith("xl/")) return "excel";
    if (name.startsWith("ppt/")) return "powerpoint";
  }
  return undefined;
}

const hasSignature = (data: Uint8Array, signature: readonly number[]) =>
  signature.every((value, index) => data[index] === value);

/** Explains a file that is no Office document this tool can read. */
function explain(data: Uint8Array<ArrayBuffer>, names: readonly string[]) {
  if (hasSignature(data, [0xd0, 0xcf, 0x11, 0xe0])) {
    const { names: streams } = listCompoundFile(data);
    const has = (name: string) => streams.includes(name);
    if (has("EncryptedPackage")) return new RecoveryError("password");
    if (has("WordDocument")) return new RecoveryError("old-word");
    if (has("Workbook") || has("Book")) return new RecoveryError("old-excel");
    if (has("PowerPoint Document")) return new RecoveryError("old-powerpoint");
  }
  if (names.length > 0) {
    return new RecoveryError(
      names.includes("content.xml") || names.includes("mimetype")
        ? "open-document"
        : names.some((name) => name === "[Content_Types].xml")
          ? "nothing-left"
          : "other-zip",
    );
  }
  const sample = data.subarray(0, 1024 * 1024);
  const { kind } = identifyFile(sample.slice());
  // Remains of a document look like random data, which has no known format.
  return !kind || kind.label === "a ZIP archive"
    ? new RecoveryError("nothing-left")
    : new RecoveryError(
        "other-file",
        `This is ${kind.label}, not a Word, Excel or PowerPoint file. ${kind.advice}`,
      );
}

const imageTypes: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  tif: "image/tiff",
  tiff: "image/tiff",
  emf: "image/emf",
  wmf: "image/wmf",
  webp: "image/webp",
};

async function recoverImages(source: OfficePackage) {
  const images: ExtractedFile[] = [];
  const used = new Set<string>();
  let damaged = 0;
  let total = 0;
  for (const path of source.names) {
    const extension = /^(?:word|xl|ppt)\/media\/[^/]+\.(\w+)$/i.exec(path)?.[1];
    const mimeType = imageTypes[extension?.toLowerCase() ?? ""];
    if (!mimeType) continue;
    const part = total < maxImageBytes ? await source.read(path) : undefined;
    // Half a picture often opens as a grey area, which helps nobody.
    if (!part?.intact) {
      damaged += 1;
      continue;
    }
    total += part.data.length;
    images.push({
      name: createUniqueName(sanitizeFilename(path) || "image", used),
      data: part.data,
      mimeType,
      risky: false,
    });
  }
  return { images, damaged };
}

export async function recoverDocument(
  data: Uint8Array<ArrayBuffer>,
): Promise<RecoveredDocument> {
  if (data.length === 0) throw new RecoveryError("empty");
  if (data.every((value) => value === 0)) throw new RecoveryError("zeros");

  let source: OfficePackage;
  let wasRestored = false;
  try {
    source = await openPackage(data);
    if (!source.hasDirectory) {
      const restored = undoTextMode(data);
      const again = restored && (await openPackage(restored));
      if (again?.hasDirectory) {
        source = again;
        wasRestored = true;
      }
    }
  } catch (error) {
    if (error instanceof ZipError) throw new RecoveryError("too-large");
    throw error;
  }
  const kind = findKind(source.names);
  if (!kind) throw explain(data, source.names);
  if (source.names.includes("xl/workbook.bin")) {
    throw new RecoveryError("binary-excel");
  }

  const recover = {
    word: recoverWord,
    excel: recoverExcel,
    powerpoint: recoverPowerPoint,
  }[kind];
  const recovery = await recover(source);
  const { images, damaged } = await recoverImages(source);
  const hasText =
    recovery.sheets.length > 0 ||
    recovery.blocks.some(
      (block) => block.kind === "table" || block.text.trim(),
    );
  if (!hasText && images.length === 0 && damaged + recovery.lost.length > 0) {
    throw new RecoveryError("nothing-left");
  }
  const lost = [
    ...recovery.lost,
    ...(damaged > 0
      ? [
          damaged === 1
            ? "1 picture, which is damaged or missing."
            : `${damaged} pictures, which are damaged or missing.`,
        ]
      : []),
  ];
  if (!hasText && images.length === 0) throw new RecoveryError("no-text");
  const undamaged = source.hasDirectory && lost.length === 0 && !wasRestored;
  const repaired =
    undamaged || lost.length > 0 ? undefined : await repairPackage(source);
  return {
    ...recovery,
    ...(repaired ? { repaired } : {}),
    // Section titles alone are not a text.
    blocks: hasText ? recovery.blocks : [],
    kind,
    images,
    lost,
    undamaged,
  };
}

const removeExtension = (filename: string) =>
  sanitizeFilename(filename).replace(/\.[^.\s]{1,5}$/, "");

/** "report.docx" is saved as "report recovered.docx". */
export function createOutputName(
  filename: string,
  extension: string,
  label = "recovered",
) {
  return `${removeExtension(filename) || "document"} ${label}.${extension}`;
}

export function createSheetFiles(
  filename: string,
  { sheets }: Pick<Recovery, "sheets">,
): ExtractedFile[] {
  const used = new Set<string>();
  const stem = removeExtension(filename);
  return sheets.map(({ name, csv }) => ({
    name: createUniqueName(
      `${sanitizeFilename([stem, name].filter(Boolean).join(" - ")).slice(0, 150)}.csv`,
      used,
    ),
    data: csv,
    mimeType: "text/csv",
    risky: false,
  }));
}

const normalExtensions = {
  word: /^(?:docx|docm|dotx|dotm)$/i,
  excel: /^(?:xlsx|xlsm|xltx|xltm)$/i,
  powerpoint: /^(?:pptx|pptm|potx|potm|ppsx|ppsm)$/i,
} as const;

/** Keeps an ending that fits the content, because Office insists on it. */
export function createRepairedName(filename: string, kind: OfficeKind) {
  const extension = /\.([^.]+)$/.exec(filename)?.[1] ?? "";
  const fits = normalExtensions[kind].test(extension);
  const usual = { word: "docx", excel: "xlsx", powerpoint: "pptx" }[kind];
  return createOutputName(
    filename,
    fits ? extension.toLowerCase() : usual,
    "repaired",
  );
}
