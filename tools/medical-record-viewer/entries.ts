/** Reads the coded entries of a section: one row for each statement. */

import {
  collapse,
  formatPeriod,
  getAttribute,
  getChild,
  getChildren,
} from "./xml";

export interface EntryRow {
  /** The panel that a result belongs to, such as "Complete blood count". */
  readonly group: string;
  readonly name: string;
  readonly value: string;
  readonly unit: string;
  readonly range: string;
  readonly flag: string;
  readonly date: string;
  readonly status: string;
  readonly details: string;
}

/** Finds the text that a reference such as "#result1" points to. */
export type FindText = (reference: string) => string;

const maxRows = 20_000;
const maxDepth = 12;

const statements = new Set([
  "act",
  "encounter",
  "observation",
  "observationMedia",
  "organizer",
  "procedure",
  "substanceAdministration",
  "supply",
]);

/** Codes that only say "the value is the statement", such as "Condition". */
const assertionCodes = new Set(
  "ASSERTION 55607006 404684003 409586006 282291009 64572001 418799008 29308-4 75326-9 75325-1".split(
    " ",
  ),
);

const flags: Readonly<Record<string, string>> = {
  A: "Abnormal",
  AA: "Very abnormal",
  H: "High",
  HH: "Very high",
  L: "Low",
  LL: "Very low",
  N: "Normal",
};

function getType(element: Element) {
  const type =
    element.getAttribute("xsi:type") ??
    element.getAttributeNS("http://www.w3.org/2001/XMLSchema-instance", "type");
  return type?.split(":").pop() ?? "";
}

function getText(element: Element | undefined, findText: FindText): string {
  if (!element) return "";
  const text = collapse(element.textContent);
  if (text) return text;
  const reference = getAttribute(getChild(element, "reference"), "value");
  return reference ? findText(reference) : "";
}

/** The name behind a code, or the bare code when the file gives no name. */
function getCodeName(code: Element | undefined, findText: FindText): string {
  if (!code) return "";
  const name =
    getAttribute(code, "displayName") ||
    getText(getChild(code, "originalText"), findText);
  if (name) return name;
  for (const translation of getChildren(code, "translation")) {
    const other = getAttribute(translation, "displayName");
    if (other) return other;
  }
  return getAttribute(code, "code");
}

/** Units in the code that records use, as people write them. */
const units: Readonly<Record<string, string>> = {
  "1": "",
  "[in_i]": "in",
  "[in_us]": "in",
  "[ft_i]": "ft",
  "[lb_av]": "lb",
  "[lb_ap]": "lb",
  "[oz_av]": "oz",
  "[degF]": "°F",
  Cel: "°C",
  "mm[Hg]": "mmHg",
  "[pH]": "",
};

function formatUnit(unit: string) {
  return units[unit] ?? unit.replace(/^\{(.*)\}$/, "$1");
}

function getQuantity(element: Element | undefined) {
  const value = getAttribute(element, "value");
  return value
    ? { value, unit: formatUnit(getAttribute(element, "unit")) }
    : undefined;
}

function getRange(element: Element) {
  const low = getQuantity(getChild(element, "low"));
  const high = getQuantity(getChild(element, "high"));
  const unit = high?.unit || low?.unit || "";
  if (low && high) return { value: `${low.value} to ${high.value}`, unit };
  if (low) return { value: `${low.value} or more`, unit };
  return high ? { value: `${high.value} or less`, unit } : undefined;
}

function getValue(element: Element | undefined, findText: FindText) {
  if (!element) return { value: "", unit: "" };
  const type = getType(element);
  if (type.startsWith("IVL_") || getChild(element, "low")) {
    const range = getRange(element);
    if (range) return range;
  }
  const quantity = getQuantity(element);
  if (quantity) return quantity;
  return {
    value: getCodeName(element, findText) || getText(element, findText),
    unit: "",
  };
}

function withUnit({ value, unit }: { value: string; unit: string }) {
  return [value, unit].filter(Boolean).join(" ");
}

function getReferenceRange(element: Element, findText: FindText) {
  return getChildren(element, "referenceRange")
    .map((item) => {
      const range = getChild(item, "observationRange");
      const text = getText(getChild(range, "text"), findText);
      return text || withUnit(getValue(getChild(range, "value"), findText));
    })
    .filter(Boolean)
    .join("; ");
}

/** The people, medicines and things that a statement is about. */
function getSubject(element: Element, findText: FindText) {
  for (const path of [
    "consumable/manufacturedProduct",
    "product/manufacturedProduct",
  ]) {
    const product = getChild(element, path);
    const material = getChild(product, "manufacturedMaterial");
    const name =
      getCodeName(getChild(material, "code"), findText) ||
      collapse(getChild(material, "name")?.textContent);
    if (name) return name;
  }
  for (const participant of getChildren(element, "participant")) {
    if (getAttribute(participant, "typeCode") !== "CSM") continue;
    const entity = getChild(participant, "participantRole/playingEntity");
    const name =
      collapse(getChild(entity, "name")?.textContent) ||
      getCodeName(getChild(entity, "code"), findText);
    if (name) return name;
  }
  return "";
}

/** Statements inside a statement, with the kind of link between them. */
function getNested(element: Element) {
  return getChildren(element)
    .filter(({ localName }) =>
      ["entryRelationship", "component"].includes(localName),
    )
    .flatMap((link) =>
      getChildren(link)
        .filter(({ localName }) => statements.has(localName))
        .map((child) => ({ child, link: getAttribute(link, "typeCode") })),
    );
}

function getName(element: Element, findText: FindText) {
  return (
    getSubject(element, findText) ||
    getCodeName(getChild(element, "code"), findText) ||
    getText(getChild(element, "text"), findText)
  );
}

function getDetails(element: Element, findText: FindText) {
  const details: string[] = [];
  const dose = getQuantity(getChild(element, "doseQuantity"));
  if (dose) details.push(`Dose: ${withUnit(dose)}`);
  const route = getCodeName(getChild(element, "routeCode"), findText);
  if (route) details.push(`Route: ${route}`);
  for (const time of getChildren(element, "effectiveTime")) {
    const period = getQuantity(getChild(time, "period"));
    if (period) details.push(`Every ${withUnit(period)}`);
  }
  for (const { child, link } of getNested(element)) {
    const code = getAttribute(getChild(child, "code"), "code").toUpperCase();
    const value = withUnit(getValue(getChild(child, "value"), findText));
    let name = getName(child, findText);
    if (link === "MFST") name = "Reaction";
    else if (code === "33999-4") name = "Status";
    else if (assertionCodes.has(code) && value) name = "";
    const text =
      name === value ? name : [name, value].filter(Boolean).join(": ");
    if (text && details.length < 12) details.push(text);
  }
  return details.join("; ");
}

function getStatus(element: Element) {
  // Leaving this out would turn "not allergic" into its opposite.
  if (getAttribute(element, "negationInd") === "true") {
    return "Recorded as not present or not done";
  }
  const status = getAttribute(getChild(element, "statusCode"), "code");
  // An illness that is "completed" was written down, not cured.
  return element.localName === "observation" && status === "completed"
    ? ""
    : status;
}

/** A frame around the real statements, such as a "concern". */
function isWrapper(element: Element) {
  if (element.localName === "organizer") return true;
  if (element.localName !== "act") return false;
  const code = getChild(element, "code");
  return (
    ["CONC", "48765-2"].includes(getAttribute(code, "code")) &&
    getNested(element).length > 0
  );
}

function readStatement(
  element: Element,
  group: string,
  findText: FindText,
  rows: EntryRow[],
  depth: number,
) {
  if (rows.length >= maxRows || depth > maxDepth) return;
  if (isWrapper(element)) {
    const name =
      element.localName === "organizer"
        ? getCodeName(getChild(element, "code"), findText)
        : "";
    for (const { child } of getNested(element)) {
      readStatement(child, name || group, findText, rows, depth + 1);
    }
    return;
  }

  const { value, unit } = getValue(getChild(element, "value"), findText);
  const subject = getSubject(element, findText);
  let name = subject || getName(element, findText);
  let shownValue = value;
  const code = getChild(element, "code");
  const isAssertion =
    assertionCodes.has(getAttribute(code, "code").toUpperCase()) ||
    /^(problem|diagnosis|condition|finding|symptom|complaint)s?$/i.test(name);
  if (
    !subject &&
    !unit &&
    value &&
    element.localName === "observation" &&
    isAssertion
  ) {
    name = value;
    shownValue = "";
  }
  const flagCode = getChild(element, "interpretationCode");
  const row: EntryRow = {
    group,
    name,
    value: shownValue,
    unit,
    range: getReferenceRange(element, findText),
    flag:
      getAttribute(flagCode, "displayName") ||
      (flags[getAttribute(flagCode, "code")] ?? getAttribute(flagCode, "code")),
    date:
      getChildren(element, "effectiveTime").map(formatPeriod).find(Boolean) ??
      "",
    status: getStatus(element),
    details: getDetails(element, findText),
  };
  if (row.name || row.value) rows.push(row);
}

export function readEntries(section: Element, findText: FindText): EntryRow[] {
  const rows: EntryRow[] = [];
  for (const entry of getChildren(section, "entry")) {
    for (const element of getChildren(entry)) {
      if (statements.has(element.localName)) {
        readStatement(element, "", findText, rows, 0);
      }
    }
  }
  return rows;
}
