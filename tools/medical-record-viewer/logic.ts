import { readEntries, type EntryRow, type FindText } from "./entries";
import {
  hasNarrativeText,
  narrativeToText,
  readNarrative,
  type NarrativeNode,
} from "./narrative";
import {
  collapse,
  formatPeriod,
  formatTime,
  getAttribute,
  getChild,
  getChildren,
} from "./xml";

/** One XML file. Real records stay far below this. */
export const maxRecordBytes = 60 * 1024 * 1024;
export const maxRecords = 300;

export class RecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordError";
  }
}

export interface Fact {
  readonly label: string;
  readonly value: string;
}

export interface RecordSection {
  readonly title: string;
  readonly level: number;
  /** Empty when the section holds only coded entries. */
  readonly narrative: readonly NarrativeNode[];
  readonly rows: readonly EntryRow[];
}

export interface EmbeddedFile {
  readonly name: string;
  readonly mimeType: string;
  readonly data: Uint8Array<ArrayBuffer>;
}

export interface MedicalRecord {
  readonly title: string;
  readonly date: string;
  /** Digits only, so that records can be sorted. */
  readonly sortKey: string;
  readonly patientName: string;
  readonly facts: readonly Fact[];
  readonly sections: readonly RecordSection[];
  /** A scan or PDF that is the whole content of some records. */
  readonly file?: EmbeddedFile;
}

/** Reads the text of an XML file in the encoding that it states. */
export function decodeXml(data: Uint8Array): string {
  let label = "utf-8";
  if (data[0] === 0xff && data[1] === 0xfe) label = "utf-16le";
  else if (data[0] === 0xfe && data[1] === 0xff) label = "utf-16be";
  else if (data[0] === 0x3c && data[1] === 0) label = "utf-16le";
  else {
    const start = String.fromCharCode(...data.subarray(0, 200));
    label = /encoding\s*=\s*["']([\w.-]+)/.exec(start)?.[1] ?? label;
    // The bytes show that this is not true, whatever the file says.
    if (/^utf-?16/i.test(label)) label = "utf-8";
  }
  try {
    return new TextDecoder(label).decode(data);
  } catch {
    return new TextDecoder().decode(data);
  }
}

/** Explains why a file cannot be shown, before the XML is read in full. */
export function findProblem(text: string): string | undefined {
  const start = text.slice(0, 5000).trimStart();
  if (start === "") {
    return "This file is empty. Download the record again.";
  }
  if (start.startsWith("%PDF")) {
    return "This is a PDF. Any browser can open it, so you do not need this tool.";
  }
  if (/^[[{]/.test(start)) {
    return /"resourceType"/.test(text.slice(0, 200_000))
      ? "This is a health record in the FHIR JSON format, which this tool cannot show. Ask the portal for a CCD, C-CDA or XML download."
      : "This is a JSON file, not a health record in XML.";
  }
  if (/^(<!doctype html|<html)/i.test(start)) {
    return "This is a web page, not the record itself. If the download came as a ZIP, choose the whole ZIP file here.";
  }
  if (!start.startsWith("<")) {
    return "This is not an XML file. Choose the .xml file or the ZIP from the patient portal.";
  }
  if (/<!ENTITY/i.test(start)) {
    return "This XML file defines its own abbreviations, which health records never need. The tool does not open it, because such files can overload a browser.";
  }
  if (/<([\w.-]+:)?ContinuityOfCareRecord\b/.test(start)) {
    return "This is a health record in the older CCR format, which this tool cannot show. Ask the clinic for a CCD or C-CDA download.";
  }
  if (!/<([\w.-]+:)?ClinicalDocument\b/.test(text)) {
    return "This XML file is not a health record in the CCD or C-CDA format. A record contains the word ClinicalDocument near the top.";
  }
  return undefined;
}

function readName(element: Element | undefined) {
  const names = getChildren(element, "name");
  for (const name of names) {
    const parts = getChildren(name).filter(({ localName }) =>
      ["prefix", "given", "family", "suffix"].includes(localName),
    );
    const text = parts.length
      ? parts.map((part) => collapse(part.textContent)).join(" ")
      : collapse(name.textContent);
    if (collapse(text)) return collapse(text);
  }
  return "";
}

function readAddress(element: Element | undefined) {
  const address = getChild(element, "addr");
  const parts = getChildren(address)
    .filter(({ localName }) => localName !== "useablePeriod")
    .map((part) => collapse(part.textContent));
  return parts.length > 0
    ? parts.filter(Boolean).join(", ")
    : collapse(address?.textContent);
}

function readPhones(element: Element | undefined) {
  return getChildren(element, "telecom")
    .map((item) => getAttribute(item, "value"))
    .filter((value) => /^tel:\s*[+\d(]/i.test(value))
    .map((value) => value.slice(4).trim())
    .join(", ");
}

const genders: Readonly<Record<string, string>> = {
  F: "Female",
  M: "Male",
  UN: "Undifferentiated",
};

function readAuthor(author: Element) {
  const person = getChild(author, "assignedAuthor");
  const name = readName(getChild(person, "assignedPerson"));
  const organization = readName(getChild(person, "representedOrganization"));
  const device = getChild(person, "assignedAuthoringDevice");
  const software = collapse(
    (
      getChild(device, "softwareName") ??
      getChild(device, "manufacturerModelName")
    )?.textContent,
  );
  return [name || software, organization].filter(Boolean).join(", ");
}

function readFacts(root: Element): Fact[] {
  const role = getChild(root, "recordTarget/patientRole");
  const patient = getChild(role, "patient");
  const gender = getChild(patient, "administrativeGenderCode");
  const genderCode = getAttribute(gender, "code");
  const service = getChild(root, "documentationOf/serviceEvent");
  const encounter = getChild(root, "componentOf/encompassingEncounter");
  const authors = getChildren(root, "author").map(readAuthor).filter(Boolean);
  const facts: Fact[] = [
    { label: "Patient", value: readName(patient) },
    {
      label: "Date of birth",
      value: formatTime(
        getAttribute(getChild(patient, "birthTime"), "value"),
        true,
      ),
    },
    {
      label: "Sex",
      value:
        getAttribute(gender, "displayName") ||
        (genders[genderCode] ?? genderCode),
    },
    { label: "Address", value: readAddress(role) },
    { label: "Phone", value: readPhones(role) },
    {
      label: "Record created",
      value: formatPeriod(getChild(root, "effectiveTime")),
    },
    { label: "Author", value: [...new Set(authors)].slice(0, 5).join("; ") },
    {
      label: "Kept by",
      value: readName(
        getChild(
          root,
          "custodian/assignedCustodian/representedCustodianOrganization",
        ),
      ),
    },
    {
      label: "Period covered",
      value: formatPeriod(getChild(service, "effectiveTime")),
    },
    {
      label: "Visit",
      value: formatPeriod(getChild(encounter, "effectiveTime")),
    },
  ];
  return facts.filter(({ value }) => value !== "");
}

/** Looks up the text of the elements that coded entries refer to. */
function createFindText(root: Element): FindText {
  let texts: Map<string, Element> | undefined;
  function collect(element: Element, target: Map<string, Element>) {
    const stack = [element];
    for (let current = stack.pop(); current; current = stack.pop()) {
      const id = current.getAttribute("ID");
      if (id && !target.has(id)) target.set(id, current);
      stack.push(...getChildren(current));
    }
  }
  return (reference) => {
    if (!texts) {
      texts = new Map();
      collect(root, texts);
    }
    const text = collapse(texts.get(reference.replace(/^#/, ""))?.textContent);
    return text.length > 300 ? `${text.slice(0, 300)}…` : text;
  };
}

function readSections(
  parent: Element | undefined,
  level: number,
  findText: FindText,
  result: RecordSection[],
) {
  if (level > 6) return;
  for (const component of getChildren(parent, "component")) {
    for (const section of getChildren(component, "section")) {
      const text = getChild(section, "text");
      const narrative = text ? readNarrative(text) : [];
      const code = getChild(section, "code");
      result.push({
        title:
          collapse(getChild(section, "title")?.textContent) ||
          getAttribute(code, "displayName") ||
          "Section without a title",
        level,
        narrative: hasNarrativeText(narrative) ? narrative : [],
        rows: readEntries(section, findText),
      });
      readSections(section, level + 1, findText, result);
    }
  }
}

const embeddedTypes: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "application/rtf": "rtf",
  "text/rtf": "rtf",
  "application/msword": "doc",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/tiff": "tif",
};

/** Some records are a scan or PDF inside XML. */
function readEmbedded(body: Element | undefined): {
  file?: EmbeddedFile;
  narrative: NarrativeNode[];
} {
  const text = getChild(body, "text");
  if (!text) return { narrative: [] };
  if (getAttribute(text, "representation") !== "B64") {
    return { narrative: readNarrative(text) };
  }
  const mimeType = getAttribute(text, "mediaType").toLowerCase();
  const extension = embeddedTypes[mimeType];
  let data: Uint8Array<ArrayBuffer>;
  try {
    data = Uint8Array.from(
      atob((text.textContent ?? "").replace(/\s+/g, "")),
      (character) => character.charCodeAt(0),
    );
  } catch {
    throw new RecordError(
      "This record contains a document, but its data is damaged. Download the record again.",
    );
  }
  if (mimeType === "text/plain") {
    const lines = new TextDecoder().decode(data).split(/\r?\n/);
    return {
      narrative: lines.map((line) => ({ tag: "block", children: [line] })),
    };
  }
  if (!extension) {
    throw new RecordError(
      `This record is a wrapper around another file of a kind that this tool does not know${mimeType ? ` (${mimeType.slice(0, 60)})` : ""}.`,
    );
  }
  return {
    file: { name: `record-document.${extension}`, mimeType, data },
    narrative: [],
  };
}

/** Reads a parsed CCD or C-CDA document. */
export function readRecord(document: Document): MedicalRecord {
  const root = document.documentElement as Element | null;
  if (root?.localName !== "ClinicalDocument") {
    throw new RecordError(
      "This XML file is not a health record in the CCD or C-CDA format.",
    );
  }
  const sections: RecordSection[] = [];
  const findText = createFindText(root);
  readSections(
    getChild(root, "component/structuredBody"),
    1,
    findText,
    sections,
  );
  const { file, narrative } = readEmbedded(
    getChild(root, "component/nonXMLBody"),
  );
  if (hasNarrativeText(narrative)) {
    sections.push({ title: "Document", level: 1, narrative, rows: [] });
  }
  if (sections.length === 0 && !file) {
    throw new RecordError(
      "This health record has no sections. It may be cut off, so download it again.",
    );
  }
  const facts = readFacts(root);
  const time = getAttribute(getChild(root, "effectiveTime"), "value");
  return {
    title:
      collapse(getChild(root, "title")?.textContent) ||
      getAttribute(getChild(root, "code"), "displayName") ||
      "Health record",
    date: formatTime(time, true),
    sortKey: time.replace(/\D.*$/, ""),
    patientName: facts.find(({ label }) => label === "Patient")?.value ?? "",
    facts,
    sections,
    file,
  };
}

export const rowColumns = [
  { key: "name", label: "Item" },
  { key: "value", label: "Value" },
  { key: "range", label: "Normal range" },
  { key: "flag", label: "Flag" },
  { key: "date", label: "Date" },
  { key: "status", label: "Status" },
  { key: "details", label: "Details" },
] as const;

export function getCell(
  row: EntryRow,
  key: (typeof rowColumns)[number]["key"],
) {
  if (key === "name") return [row.group, row.name].filter(Boolean).join(": ");
  if (key === "value") return [row.value, row.unit].filter(Boolean).join(" ");
  return row[key];
}

/** The columns that hold anything for these rows. */
export function getUsedColumns(rows: readonly EntryRow[]) {
  return rowColumns.filter(({ key }) => rows.some((row) => getCell(row, key)));
}

function rowsToText(rows: readonly EntryRow[]) {
  const columns = getUsedColumns(rows);
  return [
    columns.map(({ label }) => label).join("\t"),
    ...rows.map((row) =>
      columns.map(({ key }) => getCell(row, key)).join("\t"),
    ),
  ].join("\n");
}

export function recordToText({ title, facts, sections }: MedicalRecord) {
  return [
    [title, ...facts.map(({ label, value }) => `${label}: ${value}`)].join(
      "\n",
    ),
    ...sections.map((section) => {
      const body =
        section.narrative.length > 0
          ? narrativeToText(section.narrative).trim()
          : section.rows.length > 0
            ? rowsToText(section.rows)
            : "Nothing was recorded in this section.";
      return `${section.title}\n${"-".repeat(Math.min(section.title.length, 60))}\n${body}`;
    }),
  ].join("\n\n");
}

/** Measured values: results, vital signs and similar rows. */
export function getResults({ sections }: MedicalRecord) {
  return sections.flatMap(({ title, rows }) =>
    rows
      .filter((row) => row.group && row.value)
      .map((row) => ({ section: title, ...row })),
  );
}

function escapeCsv(value: string) {
  // Spreadsheets would run text that starts like this as a formula.
  const safe = /^[=@\t\r]|^[+-](?![\d.])/.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function resultsToCsv(record: MedicalRecord) {
  const lines = [
    "Section,Group,Test,Value,Unit,Normal range,Flag,Date,Status".split(","),
    ...getResults(record).map((row) => [
      row.section,
      row.group,
      row.name,
      row.value,
      row.unit,
      row.range,
      row.flag,
      row.date,
      row.status,
    ]),
  ];
  // The first character tells Excel that the file is UTF-8.
  return `\ufeff${lines.map((line) => line.map(escapeCsv).join(",")).join("\r\n")}\r\n`;
}
