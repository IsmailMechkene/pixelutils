/** Finds the records in XML files and ZIP files. Runs only in a browser. */

import {
  listZipEntries,
  readZipEntry,
  ZipError,
} from "@/lib/file-tools/zip-reader";

import {
  decodeXml,
  findProblem,
  maxRecordBytes,
  maxRecords,
  readRecord,
  RecordError,
  type MedicalRecord,
} from "./logic";

export interface OpenedRecord {
  readonly filename: string;
  readonly record: MedicalRecord;
}

export interface OpenedRecords {
  readonly records: readonly OpenedRecord[];
  /** XML files that are something else, for example lists of contents. */
  readonly skipped: number;
}

interface Source {
  readonly filename: string;
  readonly read: () => Promise<Uint8Array>;
}

function describeZipProblem(error: ZipError, name: string) {
  switch (error.problem) {
    case "unsupported":
      return `${name} is locked with a password. Unpack it on your device with the password from the clinic or portal, then choose the XML files here.`;
    case "too-large":
      return `${name} contains a file that is too large to open in a browser.`;
    default:
      return `${name} is damaged or cut off. Download it again.`;
  }
}

async function readSignature(file: File) {
  const bytes = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  return String.fromCharCode(...bytes);
}

async function listSources(file: File): Promise<Source[]> {
  if ((await readSignature(file)) !== "PK") {
    if (file.size > maxRecordBytes) {
      throw new RecordError(
        `${file.name} is larger than ${maxRecordBytes / 1024 / 1024} MB, which is too much for a browser page.`,
      );
    }
    return [
      {
        filename: file.name,
        read: async () => new Uint8Array(await file.arrayBuffer()),
      },
    ];
  }
  const entries = await listZipEntries(file);
  const found = entries.filter(
    ({ name, size }) =>
      size > 0 &&
      /\.(xml|ccda?|cda)$/i.test(name) &&
      !/(^|\/)(__MACOSX\/|\._|metadata\.xml$)/i.test(name),
  );
  if (found.length === 0) {
    throw new RecordError(
      entries.some(({ name }) => /\.(json|ndjson)$/i.test(name))
        ? `${file.name} holds health records in the FHIR JSON format, which this tool cannot show. Ask the portal for a CCD, C-CDA or XML download.`
        : `There is no XML file in ${file.name}. It may hold PDF files that you can open after unpacking it.`,
    );
  }
  return found.map((entry) => ({
    filename: entry.name.split("/").pop() ?? entry.name,
    read: () => readZipEntry(file, entry, { maxBytes: maxRecordBytes }),
  }));
}

function parseRecord(text: string) {
  const parsed = new DOMParser().parseFromString(text, "application/xml");
  if (parsed.getElementsByTagName("parsererror").length > 0) {
    throw new RecordError(
      "This record is damaged or cut off, so its XML cannot be read. Download it again.",
    );
  }
  return readRecord(parsed);
}

/**
 * Opens all records in the files. A file that is not a record is an error when
 * it is the only one, and is counted when there are others.
 */
export async function openRecords(
  files: readonly File[],
  onProgress: (done: number, total: number) => void,
  isCancelled: () => boolean,
): Promise<OpenedRecords> {
  const sources: Source[] = [];
  for (const file of files) {
    try {
      sources.push(...(await listSources(file)));
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      throw new RecordError(describeZipProblem(error, file.name));
    }
  }

  const records: OpenedRecord[] = [];
  let firstProblem = "";
  let skipped = 0;
  const total = sources.length;
  for (const [index, { filename, read }] of sources.entries()) {
    if (records.length >= maxRecords) {
      skipped += total - index;
      break;
    }
    onProgress(index, total);
    // Lets the page draw and react between two files.
    await new Promise((resolve) => setTimeout(resolve));
    if (isCancelled()) break;
    try {
      const text = decodeXml(await read());
      const problem = findProblem(text);
      if (problem) throw new RecordError(problem);
      records.push({ filename, record: parseRecord(text) });
    } catch (error) {
      skipped += 1;
      if (error instanceof ZipError) {
        firstProblem ||= describeZipProblem(error, filename);
      } else if (error instanceof RecordError) firstProblem ||= error.message;
      else throw error;
    }
  }
  if (records.length === 0) throw new RecordError(firstProblem);
  records.sort((a, b) => b.record.sortKey.localeCompare(a.record.sortKey));
  return { records, skipped };
}
