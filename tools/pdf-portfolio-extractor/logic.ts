import {
  createUniqueName,
  type ExtractedFile,
  isRiskyFilename,
  sanitizeFilename,
} from "@/lib/file-tools/attachments";

export const maxPortfolioBytes = 100 * 1024 * 1024;

/** Unpacked files can be far larger than the PDF that holds them. */
export const maxUnpackedBytes = 400 * 1024 * 1024;

export interface PdfAttachment {
  readonly filename: string;
  /** Missing when the PDF lists a file but does not contain it. */
  readonly load: () => Promise<Uint8Array | null | undefined>;
}

export interface PdfAttachments {
  readonly files: readonly ExtractedFile[];
  /** Files that are listed but missing, damaged, or beyond the size limit. */
  readonly skipped: number;
}

const mimeTypes: Readonly<Record<string, string>> = {
  csv: "text/csv",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  pdf: "application/pdf",
  png: "image/png",
  txt: "text/plain",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  xml: "application/xml",
  zip: "application/zip",
};

function isSame(left: Uint8Array, right: Uint8Array) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

/** Loads the files one by one and gives each a safe, unique name. */
export async function collectAttachments(
  attachments: readonly PdfAttachment[],
  unpackedLimit = maxUnpackedBytes,
): Promise<PdfAttachments> {
  const files: ExtractedFile[] = [];
  const originalNames: string[] = [];
  const usedNames = new Set<string>();
  let unpacked = 0;
  let skipped = 0;

  for (const attachment of attachments) {
    const content = await attachment.load().catch(() => undefined);
    if (!content || unpacked + content.length > unpackedLimit) {
      skipped += 1;
      continue;
    }
    // A file can be listed for the document and pinned to a page as well.
    const isRepeated = files.some(
      (file, index) =>
        originalNames[index] === attachment.filename &&
        isSame(file.data, content),
    );
    if (isRepeated) continue;

    unpacked += content.length;
    const name = createUniqueName(
      sanitizeFilename(attachment.filename) || `attachment-${files.length + 1}`,
      usedNames,
    );
    originalNames.push(attachment.filename);
    files.push({
      name,
      data: new Uint8Array(content),
      mimeType:
        mimeTypes[name.split(".").pop()?.toLowerCase() ?? ""] ??
        "application/octet-stream",
      risky: isRiskyFilename(name),
    });
  }
  return { files, skipped };
}

export function getAttachmentsZipName(filename: string) {
  const stem = sanitizeFilename(filename).replace(/\.pdf$/i, "");
  return `${stem || "document"}-attachments.zip`;
}
