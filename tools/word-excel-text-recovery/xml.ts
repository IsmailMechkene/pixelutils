/**
 * Reads XML that may stop or turn into nonsense anywhere. An ordinary parser
 * refuses such a file as a whole. Names are given without their prefix.
 */

export type XmlToken =
  | {
      readonly kind: "open";
      readonly name: string;
      /** Everything between the name and the end of the tag. */
      readonly attributes: string;
      /** True for a tag that closes itself. */
      readonly empty: boolean;
    }
  | { readonly kind: "close"; readonly name: string }
  | { readonly kind: "text"; readonly text: string }
  /** A place where the XML makes no sense. Reading goes on after it. */
  | { readonly kind: "broken"; readonly at: number };

const entities: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

export function decodeXmlText(value: string): string {
  if (!value.includes("&")) return value;
  return value.replace(
    /&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi,
    (entity, hex?: string, decimal?: string, name?: string) => {
      if (name) return entities[name.toLowerCase()];
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000)
        ? String.fromCodePoint(code)
        : "";
    },
  );
}

/** Reads one attribute. The prefix of its name does not matter. */
export function getXmlAttribute(
  attributes: string,
  name: string,
): string | undefined {
  const value = /\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  for (let from = 0; ;) {
    const at = attributes.indexOf(name, from);
    if (at === -1) return undefined;
    from = at + name.length;
    if (!/[\s:]/.test(attributes[at - 1] ?? " ")) continue;
    value.lastIndex = from;
    const match = value.exec(attributes);
    if (match) return decodeXmlText(match[1] ?? match[2]);
  }
}

const isSpace = (code: number) =>
  code === 32 || code === 10 || code === 13 || code === 9;

/** Finds the end of a tag. A ">" inside quotes does not count. */
function findTagEnd(xml: string, start: number) {
  let quote = 0;
  for (let index = start; index < xml.length; index += 1) {
    const code = xml.charCodeAt(index);
    // "<" is never allowed inside a tag, so this one lost its end.
    if (code === 60) return -1;
    if (quote) {
      if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) {
      quote = code;
    } else if (code === 62) {
      return index;
    }
  }
  return -1;
}

/** Finds the first place that makes no sense, or the end when there is none. */
export function findXmlDamage(xml: string): number {
  for (const token of scanXml(xml)) {
    if (token.kind === "broken") return token.at;
  }
  return xml.length;
}

const namePattern = /^[A-Za-z_][\w.-]*(?::[A-Za-z_][\w.-]*)?$/;

export function* scanXml(xml: string): Generator<XmlToken, void> {
  let position = 0;
  while (position < xml.length) {
    const start = xml.indexOf("<", position);
    const textEnd = start === -1 ? xml.length : start;
    if (textEnd > position) {
      yield { kind: "text", text: decodeXmlText(xml.slice(position, textEnd)) };
    }
    if (start === -1) return;

    const next = xml[start + 1];
    if (next === "!" || next === "?") {
      const cdata = xml.startsWith("<![CDATA[", start);
      const marker = cdata
        ? "]]>"
        : xml.startsWith("<!--", start)
          ? "-->"
          : ">";
      const end = xml.indexOf(marker, start + 2);
      if (cdata) {
        yield {
          kind: "text",
          text: xml.slice(start + 9, end === -1 ? undefined : end),
        };
      }
      if (end === -1) {
        yield { kind: "broken", at: start };
        return;
      }
      position = end + marker.length;
      continue;
    }

    const isClose = next === "/";
    const nameStart = start + (isClose ? 2 : 1);
    const end = findTagEnd(xml, nameStart);
    let nameEnd = nameStart;
    while (
      nameEnd < end &&
      !isSpace(xml.charCodeAt(nameEnd)) &&
      xml[nameEnd] !== "/"
    ) {
      nameEnd += 1;
    }
    const fullName = xml.slice(nameStart, nameEnd);
    if (end === -1 || !namePattern.test(fullName)) {
      yield { kind: "broken", at: start };
      position = start + 1;
      const resume = xml.indexOf("<", position);
      if (resume === -1) return;
      position = resume;
      continue;
    }
    const name = fullName.slice(fullName.indexOf(":") + 1);
    if (isClose) {
      yield { kind: "close", name };
    } else {
      const empty = xml[end - 1] === "/";
      yield {
        kind: "open",
        name,
        attributes: xml.slice(nameEnd, empty ? end - 1 : end),
        empty,
      };
    }
    position = end + 1;
  }
}
