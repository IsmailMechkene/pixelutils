import { htmlToText } from "@/lib/file-tools/text";
import {
  decodeXmlText,
  getXmlAttribute,
  scanXml,
} from "@/tools/word-excel-text-recovery/xml";

export interface MailAddress {
  readonly name: string;
  readonly address: string;
}

export interface MessageAttachment {
  readonly name: string;
  readonly mimeType: string;
  /** Where the content is in the archive. */
  readonly path: string;
  /** Set for pictures that the message shows inside its text. */
  readonly contentId?: string;
}

export interface OlmMessage {
  readonly subject: string;
  readonly from: readonly MailAddress[];
  readonly to: readonly MailAddress[];
  readonly cc: readonly MailAddress[];
  readonly bcc: readonly MailAddress[];
  readonly replyTo: readonly MailAddress[];
  /** In milliseconds since 1970. */
  readonly date?: number;
  readonly messageId: string;
  readonly inReplyTo: string;
  readonly references: string;
  readonly priority: "high" | "normal" | "low";
  readonly html?: string;
  readonly text: string;
  readonly attachments: readonly MessageAttachment[];
}

/** What the list shows. */
export interface MessageSummary {
  readonly subject: string;
  readonly from: string;
  readonly date?: number;
  readonly hasAttachments: boolean;
}

/**
 * Returns the raw content of an element. Text in these files is escaped, so a
 * search cannot be fooled by the content of an email.
 */
export function getElement(xml: string, name: string, from = 0) {
  for (let at = from; ;) {
    const start = xml.indexOf(`<${name}`, at);
    if (start === -1) return "";
    at = start + name.length + 1;
    if (!/[\s/>]/.test(xml[at] ?? "")) continue;
    const open = xml.indexOf(">", at);
    if (open === -1 || xml[open - 1] === "/") return "";
    const end = xml.indexOf(`</${name}>`, open);
    // A damaged file can stop inside the element.
    return xml.slice(open + 1, end === -1 ? undefined : end);
  }
}

export function getText(xml: string, name: string): string {
  const raw = getElement(xml, name);
  if (!raw.includes("<")) return decodeXmlText(raw);
  let text = "";
  for (const token of scanXml(raw)) {
    if (token.kind === "text") text += token.text;
  }
  return text;
}

export function getAddresses(xml: string, name: string): MailAddress[] {
  const addresses: MailAddress[] = [];
  for (const token of scanXml(getElement(xml, name))) {
    if (
      token.kind !== "open" ||
      !/^(contactE|e)mailAddress$/.test(token.name)
    ) {
      continue;
    }
    const read = (key: string) =>
      getXmlAttribute(token.attributes, `OPFContactEmailAddress${key}`)?.trim();
    const address = read("Address") ?? "";
    const label = read("Name") ?? "";
    if (address || label) {
      addresses.push({ address, name: label === address ? "" : label });
    }
  }
  return addresses;
}

/** Outlook writes times in UTC without saying so. */
export function parseTime(value: string): number | undefined {
  const match = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.exec(value.trim());
  if (!match) return undefined;
  const zone = /(?:Z|[+-]\d\d:?\d\d)$/.exec(value.trim())?.[0] ?? "Z";
  const time = Date.parse(match[0] + zone);
  // Years such as 1601 and 4501 stand for "no date".
  return time > 0 && time < Date.UTC(2200, 0) ? time : undefined;
}

function getDate(xml: string) {
  return (
    parseTime(getText(xml, "OPFMessageCopySentTime")) ??
    parseTime(getText(xml, "OPFMessageCopyReceivedTime"))
  );
}

function getFrom(xml: string) {
  const from = getAddresses(xml, "OPFMessageCopyFromAddresses");
  return from.length > 0
    ? from
    : getAddresses(xml, "OPFMessageCopySenderAddress");
}

const cleanLine = (value: string) => value.replace(/\s+/g, " ").trim();

/** Damaged files can hold anything, and the list only needs a message. */
export function isMessageXml(xml: string) {
  return xml.includes("<OPFMessage");
}

export function readSummary(xml: string): MessageSummary {
  const [from] = getFrom(xml);
  return {
    subject: cleanLine(getText(xml, "OPFMessageCopySubject")),
    from: from ? cleanLine(from.name || from.address) : "",
    date: getDate(xml),
    hasAttachments: xml.includes("<messageAttachment"),
  };
}

const htmlDocument = /<(?:!doctype html|html|body)\b/i;
const htmlElement = /<(?:div|p|br|table|span|font)\b[^<>]*>/i;

export function readMessage(xml: string): OlmMessage {
  // Outlook puts the same content in both elements. Which of the two kinds it
  // is shows only in the content.
  const bodies = [
    getText(xml, "OPFMessageCopyHTMLBody"),
    getText(xml, "OPFMessageCopyBody"),
  ];
  const saysHtml = Number(getText(xml, "OPFMessageGetHasHTML")) === 1;
  const isHtml = (body: string) =>
    htmlDocument.test(body) || (saysHtml && htmlElement.test(body));
  const html = bodies.find(isHtml);
  const plain = bodies.find((body) => body.trim() && !isHtml(body));

  const attachments: MessageAttachment[] = [];
  const list = getElement(xml, "OPFMessageCopyAttachmentList");
  for (const token of scanXml(list)) {
    if (token.kind !== "open" || token.name !== "messageAttachment") continue;
    const read = (key: string) =>
      getXmlAttribute(token.attributes, `OPFAttachment${key}`)?.trim() ?? "";
    const contentId = read("ContentID").replace(/^<|>$/g, "");
    attachments.push({
      name: read("Name"),
      mimeType: read("ContentType").toLowerCase(),
      path: read("URL"),
      ...(contentId ? { contentId } : {}),
    });
  }
  const priority = Number(getText(xml, "OPFMessageGetPriority") || 3);
  return {
    subject: cleanLine(getText(xml, "OPFMessageCopySubject")),
    from: getFrom(xml),
    to: getAddresses(xml, "OPFMessageCopyToAddresses"),
    cc: getAddresses(xml, "OPFMessageCopyCCAddresses"),
    bcc: getAddresses(xml, "OPFMessageCopyBCCAddresses"),
    replyTo: getAddresses(xml, "OPFMessageCopyReplyToAddresses"),
    date: getDate(xml),
    messageId: getText(xml, "OPFMessageCopyMessageID").trim(),
    inReplyTo: getText(xml, "OPFMessageCopyInReplyTo").trim(),
    references: getText(xml, "OPFMessageCopyReferences").trim(),
    priority: priority < 3 ? "high" : priority > 3 ? "low" : "normal",
    ...(html ? { html } : {}),
    text: plain ?? (html ? htmlToText(html) : ""),
    attachments,
  };
}
