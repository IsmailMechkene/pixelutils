import type { FileKind } from "./types";

const textEditor = "Any text editor opens it.";

function looksLikeEmail(text: string) {
  const headers = text
    .slice(0, 4000)
    .split(/\r?\n\r?\n/, 1)[0]
    .match(
      /^(?:return-path|received|from|to|subject|date|message-id|mime-version|delivered-to|content-type|dkim-signature|x-[\w-]+):/gim,
    );
  return (headers?.length ?? 0) >= 3;
}

function looksLikeJson(text: string) {
  if (!/^\s*[[{]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function getTableSeparator(text: string) {
  const lines = text.split(/\r?\n/).filter(Boolean).slice(0, 6);
  // Two lines with a comma each are more likely to be a short letter.
  if (lines.length < 3) return undefined;
  return [",", ";", "\t"].find((separator) => {
    const columns = lines[0].split(separator).length;
    return (
      columns > 1 &&
      lines.every((line) => line.split(separator).length === columns)
    );
  });
}

function textKind(
  label: string,
  extensions: readonly string[],
  mimeType: string,
  advice: string,
  extra: Partial<FileKind> = {},
): FileKind {
  return {
    label,
    extensions,
    mimeType,
    advice,
    preview: "text",
    ...extra,
  };
}

/** Names the kind of text. The text is complete unless the file is very big. */
export function identifyText(text: string): FileKind {
  const start = text.trimStart().slice(0, 1000);

  if (start.startsWith("{\\rtf")) {
    return textKind(
      "a rich text document",
      ["rtf"],
      "application/rtf",
      "Word, Pages and LibreOffice open it.",
      { preview: undefined },
    );
  }
  if (start.startsWith("%FDF-")) {
    return textKind(
      "a file with the answers from a PDF form",
      ["fdf"],
      "application/vnd.fdf",
      "It holds only the answers. You also need the PDF form that they belong to.",
      { toolSlug: "fdf-to-pdf" },
    );
  }
  if (/^BEGIN:VCALENDAR/i.test(start)) {
    return textKind(
      "a calendar invitation",
      ["ics"],
      "text/calendar",
      "Open it to add the event to your calendar app.",
    );
  }
  if (/^BEGIN:VCARD/i.test(start)) {
    return textKind(
      "a contact card",
      ["vcf"],
      "text/vcard",
      "Open it to add the person to your contacts.",
    );
  }
  if (/^-----BEGIN PGP (?:MESSAGE|SIGNATURE)/.test(start)) {
    const isMessage = start.includes("PGP MESSAGE");
    return textKind(
      isMessage ? "an encrypted PGP message" : "a PGP signature",
      ["asc", "pgp"],
      "application/pgp-encrypted",
      isMessage
        ? "Only someone with the matching private key can read it."
        : "It proves who sent the email. There is nothing to open.",
    );
  }
  if (/^-----BEGIN [A-Z0-9 ]*(?:CERTIFICATE|KEY|PKCS7)/.test(start)) {
    return textKind(
      "a security certificate or key",
      ["pem", "crt", "key"],
      "application/x-pem-file",
      "It is used to set up secure connections. If it is a private key, do not share it.",
      { preview: undefined },
    );
  }
  if (start.startsWith("%!PS")) {
    return textKind(
      "a PostScript document",
      ["ps", "eps"],
      "application/postscript",
      "It was made for a printer. Ghostscript or a Mac can turn it into a PDF.",
      { preview: undefined },
    );
  }
  if (/^(?:#!|@echo off|<\?php|set-executionpolicy)/i.test(start)) {
    return textKind(
      "a script",
      ["txt"],
      "text/plain",
      "It contains commands that a computer can run. The copy you save here is plain text, so it is safe to read. Do not run it unless you trust the sender.",
      { risk: "code" },
    );
  }
  if (
    /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)?(?:<!DOCTYPE svg[^>]*>\s*)?<svg[\s>]/i.test(
      start,
    )
  ) {
    return textKind(
      "an SVG drawing",
      ["svg"],
      "image/svg+xml",
      "Any browser opens it. Design programs can edit it.",
      { preview: "image" },
    );
  }
  if (
    /^(?:<!--[\s\S]*?-->\s*)?<(?:!doctype html|html|head|body|meta|div|p|table|span|br|font)\b/i.test(
      start,
    )
  ) {
    return textKind(
      "a web page or email text",
      ["html", "htm"],
      "text/html",
      "It is often the part of the message that came after an attachment, such as a signature. Be careful with one that asks you to sign in.",
      { preview: "html", risk: "code" },
    );
  }
  if (/^(?:<\?xml[^]*?)?<(?:\w+:)?ClinicalDocument[\s>]/.test(start)) {
    return textKind(
      "a health record",
      ["xml"],
      "application/xml",
      "Patient portals create it for other clinics, so it looks like code.",
      { toolSlug: "medical-record-viewer" },
    );
  }
  if (/^<\?xml|^<[a-z][\w:.-]*(?:\s[^>]*)?>/i.test(start)) {
    return textKind(
      "an XML file",
      ["xml"],
      "application/xml",
      "It holds data for another program, for example an electronic invoice.",
      { toolSlug: "xml-formatter-validator" },
    );
  }
  if (looksLikeJson(text)) {
    return textKind(
      "a JSON data file",
      ["json"],
      "application/json",
      "It holds data for another program.",
      { toolSlug: "json-formatter" },
    );
  }
  if (looksLikeEmail(start)) {
    return textKind(
      "a saved email",
      ["eml"],
      "message/rfc822",
      "Mail apps such as Outlook, Apple Mail and Thunderbird open it, including its attachments.",
    );
  }
  const separator = getTableSeparator(text);
  if (separator) {
    return textKind(
      "a table of values",
      separator === "\t" ? ["tsv", "txt"] : ["csv"],
      "text/csv",
      "Excel, Numbers and Google Sheets open it.",
    );
  }
  return textKind(
    "plain text",
    ["txt"],
    "text/plain",
    `${textEditor} Mail systems often add a short text like this after an attachment, for example a mailing list footer.`,
  );
}
