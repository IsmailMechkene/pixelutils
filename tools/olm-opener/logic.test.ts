import PostalMime from "postal-mime";
import { describe, expect, it } from "vitest";

import { createStoredZip } from "@/lib/file-tools/zip";

import { findLostItems, openOlm, OlmError } from "./archive";
import {
  createContactsCsv,
  createVcards,
  parseContacts,
  readContacts,
} from "./contacts";
import { createEml, encodeBase64, encodeWords, formatMailDate } from "./eml";
import {
  createEmlFile,
  createMailName,
  createMbox,
  getAttachments,
  listMessages,
  readAttachment,
} from "./export";
import { parseTime, readMessage, readSummary } from "./message";

const utf8 = (value: string) => new TextEncoder().encode(value);
const text = (value: Uint8Array) => new TextDecoder().decode(value);
const escape = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const space = 'xml:space="preserve"';

interface MailFixture {
  subject?: string;
  body?: string;
  html?: boolean;
  from?: string;
  extra?: string;
  sent?: string;
  attachments?: readonly {
    name: string;
    path: string;
    type?: string;
    id?: string;
  }[];
}

const address = (name: string, mail: string) =>
  `<emailAddress ${space} OPFContactEmailAddressAddress="${escape(mail)}" OPFContactEmailAddressName="${escape(name)}" OPFContactEmailAddressType="0"></emailAddress>`;

/** The layout of a message file from Outlook 16 for Mac. */
function mailXml({
  subject = "Hello",
  body = "Hi there",
  html = false,
  from = address("Ann Lee", "ann@example.com"),
  extra = "",
  sent = "2018-06-20T18:52:07",
  attachments = [],
}: MailFixture = {}) {
  const list = attachments
    .map(
      ({ name, path, type = "application/pdf", id }) =>
        `<messageAttachment ${space} OPFAttachmentContentFileSize="5.0614E4" OPFAttachmentContentType="${type}" ${id ? `OPFAttachmentContentID="${id}" ` : ""}OPFAttachmentName="${escape(name)}" OPFAttachmentURL="${escape(path)}"></messageAttachment>`,
    )
    .join("");
  return `<emails ${space} elementCount="1"><email ${space}><OPFMessageCopyAttachmentList ${space}>${list}</OPFMessageCopyAttachmentList><OPFMessageCopyBody ${space}>${escape(body)}</OPFMessageCopyBody><OPFMessageCopyFromAddresses ${space}>${from}</OPFMessageCopyFromAddresses><OPFMessageCopyHTMLBody ${space}>${escape(body)}</OPFMessageCopyHTMLBody><OPFMessageCopyMessageID ${space}>id-1@example.com</OPFMessageCopyMessageID><OPFMessageCopySentTime ${space}>${sent}</OPFMessageCopySentTime><OPFMessageCopySubject ${space}>${escape(subject)}</OPFMessageCopySubject><OPFMessageCopyToAddresses ${space}>${address("Zoë, Müller", "zoe@example.com")}</OPFMessageCopyToAddresses><OPFMessageGetHasHTML ${space}>${html ? "1E0" : "0"}</OPFMessageGetHasHTML>${extra}</email></emails>`;
}

const root = "Local/com.microsoft.__Messages";
const inbox = `${root}/Inbox`;
const files = `${inbox}/com.microsoft.__Attachments`;

const contactXml = `<contacts ${space} elementCount="2"><contact ${space}><OPFContactCopyBirthday ${space}>1965-06-19T22:00:00</OPFContactCopyBirthday><OPFContactCopyBusinessCompany ${space}>Müller; Söhne</OPFContactCopyBusinessCompany><OPFContactCopyCellPhone ${space}>+49 170 1</OPFContactCopyCellPhone><OPFContactCopyDefaultEmailAddress ${space}><contactEmailAddress ${space} OPFContactEmailAddressAddress="jo@example.com"></contactEmailAddress></OPFContactCopyDefaultEmailAddress><OPFContactCopyDisplayName ${space}>Jo Müller</OPFContactCopyDisplayName><OPFContactCopyEmailAddressList ${space}><contactEmailAddress ${space} OPFContactEmailAddressAddress="jo@example.com"></contactEmailAddress><contactEmailAddress ${space} OPFContactEmailAddressAddress="home@example.com"></contactEmailAddress></OPFContactCopyEmailAddressList><OPFContactCopyFirstName ${space}>Jo</OPFContactCopyFirstName><OPFContactCopyHomeCity ${space}>Bonn</OPFContactCopyHomeCity><OPFContactCopyLastName ${space}>Müller</OPFContactCopyLastName><OPFContactCopyNotesPlain ${space}>=HYPERLINK("x"), line 1
line 2</OPFContactCopyNotesPlain></contact><contact ${space}><OPFContactCopyBusinessCompany ${space}>Acme</OPFContactCopyBusinessCompany></contact></contacts>`;

const defaultFiles: Record<string, string> = {
  "Categories.xml": "<categories/>",
  "Local/Address Book/Contacts.xml": contactXml,
  [`${inbox}/`]: "",
  [`${inbox}/message_00000.xml`]: mailXml({
    subject: "Angebot für März",
    attachments: [
      { name: "Bericht März.pdf", path: `${files}/id_0000` },
      { name: "gone.pdf", path: `${files}/id_0001` },
    ],
  }),
  [`${files}/id_0000`]: "%PDF-1.4 content",
  [`${inbox}/Projects/message_00000.xml`]: mailXml({
    subject: "Newer",
    sent: "2020-01-02T03:04:05",
  }),
  "Accounts/ann@example.com/com.microsoft.__Messages/Sent Items/message_00000.xml":
    mailXml({ subject: "Sent" }),
};

const olm = (contents: Record<string, string> = defaultFiles) =>
  createStoredZip(
    Object.entries(contents).map(([name, content]) => ({
      name,
      data: utf8(content),
    })),
  );

describe("openOlm", () => {
  it("lists folders, accounts, attachments and contacts", async () => {
    const archive = await openOlm(new Blob([olm()]));
    expect(
      archive.folders.map(({ name, account, messages }) => [
        name,
        account,
        messages.length,
      ]),
    ).toEqual([
      ["Inbox", undefined, 1],
      ["Inbox / Projects", undefined, 1],
      ["Sent Items", "ann@example.com", 1],
    ]);
    expect(archive.messageCount).toBe(3);
    expect(archive.entries.size).toBe(1);
    expect(archive.contacts).toHaveLength(1);
    expect(archive.damaged).toBe(false);
  });

  it("finds the emails of an archive that was cut short", async () => {
    const whole = olm();
    const end = text(whole).lastIndexOf("Accounts/ann@example.com");
    const shares: number[] = [];
    const archive = await openOlm(
      new Blob([whole.slice(0, end - 400)]),
      (share) => shares.push(share),
    );
    expect(archive.damaged).toBe(true);
    expect(archive.messageCount).toBeGreaterThanOrEqual(2);
    expect(shares.length).toBeGreaterThan(2);
    const list = await listMessages(archive, archive.folders);
    expect(list?.messages.map(({ subject }) => subject)).toContain("Newer");
  });

  it("goes on after a damaged place", async () => {
    const data = olm();
    const damagedAt = text(data).indexOf(`${inbox}/message_00000.xml`) - 30;
    data.fill(0, damagedAt, damagedAt + 60);
    // The directory is gone too.
    const cut = data.slice(0, data.length - 30);
    const archive = await openOlm(new Blob([cut]));
    expect(archive.folders.map(({ name }) => name)).toEqual([
      "Inbox / Projects",
      "Sent Items",
    ]);
  });

  it("does not take headers in an attached document for its own", async () => {
    const attached = new TextDecoder("windows-1252").decode(
      createStoredZip([{ name: "word/document.xml", data: utf8("x") }]),
    );
    const data = olm({
      ...defaultFiles,
      [`${files}/id_0001`]: attached,
      [`${root}/Zoo/message_00000.xml`]: mailXml(),
    });
    const lost = await findLostItems(new Blob([data]));
    expect(lost.some(({ name }) => name.startsWith("word/"))).toBe(false);
    expect(lost).toHaveLength(9);
  });

  it("explains files that are no Outlook for Mac archive", async () => {
    const expectCode = async (part: BlobPart, code: string) => {
      const error = await openOlm(new Blob([part])).catch(
        (cause: unknown) => cause,
      );
      expect(error).toBeInstanceOf(OlmError);
      expect((error as OlmError).code).toBe(code);
      expect((error as OlmError).message.length).toBeGreaterThan(40);
    };
    await expectCode("", "empty");
    await expectCode("!BDN\u0000\u0000\u0000\u0000", "pst");
    await expectCode(
      Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]),
      "msg",
    );
    await expectCode("From a@b.c Thu Jan  1 00:00:00 2020\nTo: x", "mbox");
    await expectCode("Subject: a\r\nFrom: b@c.d\r\n\r\nx", "mbox");
    await expectCode("just some words", "not-olm");
    await expectCode(olm({ "a.txt": "x" }), "other-zip");
    await expectCode(olm({ "backup.olm": "x" }), "zipped-olm");
    await expectCode(olm({ [`${inbox}/`]: "" }), "no-content");
    await expectCode(olm({ "a.txt": "x".repeat(50) }).slice(0, 60), "damaged");
  });

  it("reads archives of many gigabytes without loading them", async () => {
    // Only the ends are real. The middle is one huge attachment.
    const gap = 6 * 1024 ** 3;
    const mail = utf8(mailXml({ subject: "Far away" }));
    const header = (name: string, size: number) => {
      const bytes = new Uint8Array(30 + name.length + 20);
      const view = new DataView(bytes.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint32(18, 0xffffffff, true);
      view.setUint32(22, 0xffffffff, true);
      view.setUint16(26, name.length, true);
      view.setUint16(28, 20, true);
      bytes.set(utf8(name), 30);
      view.setUint16(30 + name.length, 1, true);
      view.setUint16(32 + name.length, 16, true);
      view.setBigUint64(34 + name.length, BigInt(size), true);
      view.setBigUint64(42 + name.length, BigInt(size), true);
      return bytes;
    };
    const start = header(`${files}/big`, gap);
    const end = new Blob([
      header(`${inbox}/message_00000.xml`, mail.length),
      mail,
    ]);
    let bytesRead = 0;
    const file = {
      size: start.length + gap + end.size,
      slice: (from: number, to: number) => {
        const stop = Math.min(to, file.size);
        bytesRead += Math.max(0, stop - from);
        const tail = start.length + gap;
        const head = start.slice(from, stop);
        const middle = Math.max(
          0,
          Math.min(stop, tail) - Math.max(from, start.length),
        );
        return new Blob([
          head,
          new Uint8Array(middle),
          end.slice(Math.max(0, from - tail), Math.max(0, stop - tail)),
        ]);
      },
    };
    const archive = await openOlm(file as unknown as Blob);
    const list = await listMessages(archive, archive.folders);
    expect(list?.messages[0].subject).toBe("Far away");
    expect([...archive.entries.values()][0].size).toBe(gap);
    expect(bytesRead).toBeLessThan(5_000_000);
  });
});

describe("reading messages", () => {
  it("reads every header field", () => {
    const message = readMessage(
      mailXml({
        subject: 'A < B & "C"',
        extra: `<OPFMessageCopyCCAddresses ${space}>${address("", "c@example.com")}</OPFMessageCopyCCAddresses><OPFMessageGetPriority ${space}>1</OPFMessageGetPriority><OPFMessageCopyReferences ${space}>&lt;a@b&gt; &lt;c@d&gt;</OPFMessageCopyReferences>`,
      }),
    );
    expect(message).toMatchObject({
      subject: 'A < B & "C"',
      from: [{ name: "Ann Lee", address: "ann@example.com" }],
      to: [{ name: "Zoë, Müller", address: "zoe@example.com" }],
      cc: [{ name: "", address: "c@example.com" }],
      priority: "high",
      references: "<a@b> <c@d>",
      text: "Hi there",
    });
    expect(message.html).toBeUndefined();
    expect(message.date).toBe(Date.UTC(2018, 5, 20, 18, 52, 7));
  });

  it("tells HTML from plain text by the content", () => {
    const html = readMessage(
      mailXml({ body: "<html><body><p>Hi</p><p>you</p></body></html>" }),
    );
    expect(html.html).toContain("<p>Hi</p>");
    expect(html.text).toBe("Hi\nyou");
    expect(readMessage(mailXml({ body: "a <b@c.d> <br>" })).html).toBe(
      undefined,
    );
    expect(readMessage(mailXml({ body: "one<br>two", html: true })).text).toBe(
      "one\ntwo",
    );
  });

  it("uses the sender when there is no author, and copes with gaps", () => {
    const xml = mailXml({
      from: "",
      sent: "",
      extra: `<OPFMessageCopySenderAddress ${space}>${address("Desk", "desk@example.com")}</OPFMessageCopySenderAddress>`,
    });
    expect(readSummary(xml)).toEqual({
      subject: "Hello",
      from: "Desk",
      date: undefined,
      hasAttachments: false,
    });
    const cut = xml.slice(0, xml.indexOf("OPFMessageCopySubject") + 40);
    expect(readMessage(cut).text).toBe("Hi there");
  });

  it("reads times as UTC and ignores placeholders", () => {
    expect(parseTime("2018-06-20T18:52:07")).toBe(
      Date.UTC(2018, 5, 20, 18, 52, 7),
    );
    expect(parseTime("2018-06-20T18:52:07+02:00")).toBe(
      Date.UTC(2018, 5, 20, 16, 52, 7),
    );
    expect(parseTime("4501-01-01T00:00:00")).toBeUndefined();
    expect(parseTime("1601-01-01T00:00:00")).toBeUndefined();
    expect(parseTime("soon")).toBeUndefined();
  });
});

describe("createEml", () => {
  it("encodes Base64 like the platform does", () => {
    for (const length of [0, 1, 2, 3, 56, 57, 58, 200]) {
      const data = Uint8Array.from({ length }, (_, index) => index * 7);
      const encoded = text(encodeBase64(data));
      expect(encoded.replace(/\r\n/g, "")).toBe(
        Buffer.from(data).toString("base64"),
      );
      const lines = encoded.split("\r\n").slice(0, -1);
      expect(lines.every((line) => line.length > 0 && line.length <= 76)).toBe(
        true,
      );
    }
  });

  it("writes words and dates as the mail standards ask", () => {
    expect(encodeWords("Plain & simple")).toBe("Plain & simple");
    expect(encodeWords("a\r\nBcc: x@y.z")).toBe("a Bcc: x@y.z");
    const encoded = encodeWords("Größe 😀 ".repeat(20));
    for (const word of encoded.split(" ")) {
      expect(word).toMatch(/^=\?UTF-8\?B\?[\w+/]+=*\?=$/);
      expect(word.length).toBeLessThanOrEqual(75);
      const bytes = Buffer.from(word.slice(10, -2), "base64");
      expect(() =>
        new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      ).not.toThrow();
    }
    expect(formatMailDate(Date.UTC(2018, 5, 1, 2, 3, 4))).toBe(
      "Fri, 01 Jun 2018 02:03:04 +0000",
    );
  });

  it("makes an email that a mail parser reads back unchanged", async () => {
    const body =
      '<html><body>Grüße<img src="cid:logo@1"><p>From me</p></body></html>';
    const message = readMessage(
      mailXml({
        subject: "Überblick über das nächste Quartal und alle offenen Punkte",
        body,
        from: address('Ann "A" Lee', "ann@example.com"),
      }),
    );
    const longName = `${"Übersicht ".repeat(12)}.pdf`;
    const eml = await new Blob(
      createEml(message, [
        {
          name: "logo.png",
          mimeType: "image/png",
          data: Uint8Array.from([1, 2, 3]),
          contentId: "logo@1",
        },
        {
          name: longName,
          mimeType: "application/pdf",
          data: utf8("%PDF"),
        },
        {
          name: "mail.eml",
          mimeType: "message/rfc822",
          data: utf8("Subject: x"),
        },
      ]),
    ).text();
    expect(eml.split("\r\n").every((line) => line.length < 200)).toBe(true);
    expect(eml).not.toMatch(/[^\r]\n/);
    expect(eml).toMatch(/^[\u0000-\u007f]*$/);

    const parsed = await PostalMime.parse(eml);
    expect(parsed.subject).toBe(message.subject);
    expect(parsed.from).toMatchObject({
      name: 'Ann "A" Lee',
      address: "ann@example.com",
    });
    expect(parsed.to).toMatchObject([
      { name: "Zoë, Müller", address: "zoe@example.com" },
    ]);
    expect(parsed.date).toBe("2018-06-20T18:52:07.000Z");
    expect(parsed.messageId).toBe("<id-1@example.com>");
    expect(parsed.html?.trim()).toBe(body);
    expect(parsed.text?.trim()).toBe("GrüßeFrom me");
    expect(
      parsed.attachments.map(({ filename, disposition, mimeType }) => [
        filename,
        disposition,
        mimeType,
      ]),
    ).toEqual([
      ["logo.png", "inline", "image/png"],
      [longName, "attachment", "application/pdf"],
      ["mail.eml", "attachment", "application/octet-stream"],
    ]);
  });

  it("handles senders without a real address", async () => {
    const message = readMessage(
      mailXml({
        from: address("Rapp", "/O=ENRON/OU=NA/CN=RAPP"),
        body: "",
        subject: "",
      }),
    );
    const parsed = await PostalMime.parse(
      await new Blob(createEml(message, [])).text(),
    );
    expect(parsed.from).toMatchObject({
      name: "Rapp",
      address: "address-missing@olm.invalid",
    });
    expect(parsed.text?.trim() ?? "").toBe("");
  });
});

describe("exporting", () => {
  it("sorts the list by date and counts unreadable emails", async () => {
    const archive = await openOlm(
      new Blob([
        olm({ ...defaultFiles, [`${inbox}/message_00001.xml`]: "garbage" }),
      ]),
    );
    const list = await listMessages(archive, archive.folders);
    expect(list?.messages[0].subject).toBe("Newer");
    expect(list?.messages).toHaveLength(3);
    expect(list?.unreadable).toBe(1);
  });

  it("reads attachments and notices missing ones", async () => {
    const archive = await openOlm(new Blob([olm()]));
    const list = await listMessages(archive, archive.folders);
    const item = list!.messages.find(({ hasAttachments }) => hasAttachments)!;
    expect(item.subject).toBe("Angebot für März");
    const message = readMessage(defaultFiles[item.entry.name]);
    const [report, gone] = getAttachments(archive, message);
    expect(text((await readAttachment(archive, report))!.data)).toBe(
      "%PDF-1.4 content",
    );
    expect(await readAttachment(archive, gone)).toBeUndefined();
    const { blob, missingFiles } = await createEmlFile(archive, message);
    expect(missingFiles).toBe(1);
    const parsed = await PostalMime.parse(await blob.arrayBuffer());
    expect(parsed.attachments[0].filename).toBe("Bericht März.pdf");
  });

  it("builds an .mbox in which every email starts at its own line", async () => {
    const tricky = "From here on\nFrom a@b.c Thu Jan  1 00:00:00 2020\n>From";
    const archive = await openOlm(
      new Blob([
        olm({
          ...defaultFiles,
          [`${inbox}/message_00001.xml`]: mailXml({ body: tricky }),
        }),
      ]),
    );
    const shares: number[] = [];
    const result = await createMbox(archive, archive.folders, {
      report: (share) => shares.push(share),
    });
    const mbox = await result!.blob.text();
    expect(result).toMatchObject({ messages: 4, unreadable: 0 });
    expect(shares.at(-1)).toBe(1);
    const separators = mbox.match(/^From .*$/gm)!;
    expect(separators).toHaveLength(4);
    expect(separators).toContain(
      "From ann@example.com Wed Jun 20 18:52:07 2018",
    );
    expect(mbox).not.toContain("\r");
    const emails = await Promise.all(
      mbox
        .split(/^From .*\n/m)
        .slice(1)
        .map((email) => PostalMime.parse(email)),
    );
    expect(emails.map(({ text: body }) => body?.trim())).toContain(tricky);
    expect(mbox).toContain("X-Folder: Inbox / Projects");
  });

  it("stops when the visitor cancels", async () => {
    const archive = await openOlm(new Blob([olm()]));
    const options = { isCurrent: () => false };
    expect(await createMbox(archive, archive.folders, options)).toBeUndefined();
    expect(
      await listMessages(archive, archive.folders, options),
    ).toBeUndefined();
  });

  it("makes safe file names", () => {
    expect(createMailName("RE: 1/2 done?", "eml")).toBe("RE_ 1-2 done_.eml");
    expect(createMailName("../..", "mbox")).toBe("-.mbox");
    expect(createMailName("", "eml")).toBe("email.eml");
  });
});

describe("contacts", () => {
  it("reads names, addresses and birthdays", async () => {
    const archive = await openOlm(new Blob([olm()]));
    const contacts = await readContacts(archive);
    expect(contacts).toHaveLength(2);
    expect(contacts[1]).toMatchObject({
      displayName: "Jo Müller",
      emails: ["jo@example.com", "home@example.com"],
      birthday: "1965-06-20",
    });
  });

  it("writes vCards", () => {
    const vcards = createVcards(parseContacts(contactXml));
    expect(vcards.match(/BEGIN:VCARD\r\nVERSION:3\.0/g)).toHaveLength(2);
    expect(vcards).toContain("N:Müller;Jo;;;\r\n");
    expect(vcards).toContain("ORG:Müller\\; Söhne\r\n");
    expect(vcards).toContain("ADR;TYPE=HOME:;;;Bonn;;;\r\n");
    expect(vcards).toContain('NOTE:=HYPERLINK("x")\\, line 1\\nline 2\r\n');
    expect(vcards).toContain("N:;Acme;;;\r\nFN:Acme\r\n");
    const long = createVcards(
      parseContacts(contactXml.replace("line 2", "ä".repeat(200))),
    );
    for (const line of long.split("\r\n")) {
      expect(utf8(line).length).toBeLessThanOrEqual(75);
    }
  });

  it("writes a CSV without live formulas", () => {
    const csv = createContactsCsv(parseContacts(contactXml));
    expect(csv.startsWith("\ufeffTitle,First Name,")).toBe(true);
    expect(csv).toContain(",+49 170 1,");
    expect(csv).toContain(`"'=HYPERLINK(""x""), line 1\nline 2"`);
  });
});
