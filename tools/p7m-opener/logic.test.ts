import { describe, expect, it } from "vitest";

import { readCms } from "./cms";
import { DerError, getObjectId, getOctets, getTime, readNode } from "./der";
import {
  createAttachments,
  createDocument,
  isEmailContent,
  openSignature,
  SignedFileError,
  unpackText,
} from "./logic";

// An invoice signed with OpenSSL and a self-made test certificate.
const signedInvoice =
  "MIIDqgYJKoZIhvcNAQcCoIIDmzCCA5cCAQExDTALBglghkgBZQMEAgEwVQYJKoZIhvcNAQcBoEgERjw/eG1sIHZlcnNpb249IjEuMCI/PjxGYXR0dXJhRWxldHRyb25pY2E+PG4+MTwvbj48L0ZhdHR1cmFFbGV0dHJvbmljYT6gggHdMIIB2TCCAX+gAwIBAgIUGeMtM0QbNOoBqO68zWSyn0A+jzswCgYIKoZIzj0EAwIwWzELMAkGA1UEBhMCSVQxGTAXBgNVBAoMEFN0dWRpbyBSb3NzaSBTUkwxDTALBgNVBCoMBFpvw6sxDjAMBgNVBAQMBVJvc3NpMRIwEAYDVQQDDAlST1NTSSBaT0UwHhcNMjYxMjIzMTUxMDU2WhcNMzYxMjIwMTUxMDU2WjBbMQswCQYDVQQGEwJJVDEZMBcGA1UECgwQU3R1ZGlvIFJvc3NpIFNSTDENMAsGA1UEKgwEWm/DqzEOMAwGA1UEBAwFUm9zc2kxEjAQBgNVBAMMCVJPU1NJIFpPRTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABCsGllEo1llZWo8KqxL84Xh9DxhYmkMT/WZUy8vmNI0eQXUo/NT2hvRDjGcqWd5XOu3MBRs4qpilIjO4Gn7oHgyjITAfMB0GA1UdDgQWBBS8J68+qOiFrL8Q25nBPAK08v3gTDAKBggqhkjOPQQDAgNIADBFAiBfUJMBPEyropaL0OkvFYzKJWncslEKhYOYWrsrXRCu0QIhALsEYR5NwSKtrA+uFHCeyhvTLOgbapDUaSS8vnfVAjP2MYIBSTCCAUUCAQEwczBbMQswCQYDVQQGEwJJVDEZMBcGA1UECgwQU3R1ZGlvIFJvc3NpIFNSTDENMAsGA1UEKgwEWm/DqzEOMAwGA1UEBAwFUm9zc2kxEjAQBgNVBAMMCVJPU1NJIFpPRQIUGeMtM0QbNOoBqO68zWSyn0A+jzswCwYJYIZIAWUDBAIBoGkwGAYJKoZIhvcNAQkDMQsGCSqGSIb3DQEHATAcBgkqhkiG9w0BCQUxDxcNMjYxMjIzMTUxMDU2WjAvBgkqhkiG9w0BCQQxIgQgk2woSXL8Ha8DqQgW0sB5sEDe00iCKEaNX58yqYZlyzYwCgYIKoZIzj0EAwIERzBFAiEA2Qx63nobIzgybTBYxv6rHATX/tnsxQgoItJ0WQXmM9kCIF4cwdInkJXPJ4MWcybZniH0Wnz/rwLymq+/egFJQh3p";
const invoiceText =
  '<?xml version="1.0"?><FatturaElettronica><n>1</n></FatturaElettronica>';

const text = (value: string) => new TextEncoder().encode(value);
const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

function der(tag: number, ...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const body = parts.flatMap((part) => [...part]);
  const length =
    body.length < 128
      ? [body.length]
      : [0x82, body.length >> 8, body.length & 255];
  return Uint8Array.from([tag, ...length, ...body]);
}

/** Writes an element without a length, the way streaming signers do. */
const open = (tag: number, ...parts: Uint8Array[]) =>
  Uint8Array.from([tag, 0x80, ...parts.flatMap((part) => [...part]), 0, 0]);

const pkcs7 = (last: number) =>
  der(0x06, Uint8Array.of(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 7, last));

function signed(content?: Uint8Array) {
  return der(
    0x30,
    pkcs7(2),
    der(
      0xa0,
      der(
        0x30,
        der(0x02, Uint8Array.of(1)),
        der(0x31),
        der(
          0x30,
          pkcs7(1),
          ...(content ? [der(0xa0, der(0x04, content))] : []),
        ),
        der(0x31),
      ),
    ),
  );
}

function errorCode(data: Uint8Array) {
  try {
    openSignature(data);
  } catch (error) {
    return error instanceof SignedFileError ? error.code : String(error);
  }
  return undefined;
}

describe("DER reader", () => {
  it("joins octet strings that are stored in pieces", () => {
    const node = readNode(
      open(0x24, der(0x04, text("ab")), open(0x24, der(0x04, text("cd")))),
    );
    expect(new TextDecoder().decode(getOctets(node))).toBe("abcd");
  });

  it("reads object identifiers and times", () => {
    expect(getObjectId(readNode(pkcs7(2)))).toBe("1.2.840.113549.1.7.2");
    expect(getObjectId(readNode(Uint8Array.of(6, 3, 0x55, 4, 3)))).toBe(
      "2.5.4.3",
    );
    expect(getTime(readNode(der(0x17, text("261223101500Z"))))).toEqual(
      new Date("2026-12-23T10:15:00Z"),
    );
    expect(getTime(readNode(der(0x18, text("19990102030405Z"))))).toEqual(
      new Date("1999-01-02T03:04:05Z"),
    );
    expect(getTime(readNode(der(0x17, text("tomorrow"))))).toBeUndefined();
  });

  it("stops at lengths beyond the data and at endless nesting", () => {
    expect(() =>
      readNode(Uint8Array.of(0x30, 0x84, 255, 255, 255, 255)),
    ).toThrow(DerError);
    expect(() => readNode(Uint8Array.of(0x04, 0x80, 0, 0))).toThrow(DerError);
    const nested = new Uint8Array(2000);
    for (let index = 0; index < nested.length; index += 2) {
      nested.set([0x30, 0x80], index);
    }
    expect(() => readNode(nested)).toThrow(DerError);
  });
});

describe("signed files", () => {
  it("opens a real signed invoice and names its signer", () => {
    const { content, signers, layers } = openSignature(
      fromBase64(signedInvoice),
    );
    expect(new TextDecoder().decode(content)).toBe(invoiceText);
    expect(layers).toBe(1);
    expect(signers).toHaveLength(1);
    expect(signers[0]).toMatchObject({
      name: "Zoë Rossi",
      organization: "Studio Rossi SRL",
      issuer: "Zoë Rossi",
    });
    expect(signers[0].signedAt?.getUTCFullYear()).toBe(2026);
  });

  it("accepts Base64, PEM and saved mail headers", () => {
    const lines = signedInvoice.replace(/(.{64})/g, "$1\r\n");
    for (const packed of [
      lines,
      `-----BEGIN PKCS7-----\n${lines}\n-----END PKCS7-----\n`,
      `Content-Type: application/pkcs7-mime\r\nMIME-Version: 1.0\r\n\r\n${lines}`,
    ]) {
      expect(openSignature(text(packed)).content).toHaveLength(
        invoiceText.length,
      );
    }
    expect(unpackText(text("Just a note, not a signature."))).toBeUndefined();
  });

  it("removes every signature layer", () => {
    const twice = signed(signed(text("%PDF-1.7 contract")));
    expect(openSignature(twice)).toMatchObject({ layers: 2 });
    expect(new TextDecoder().decode(openSignature(twice).content)).toBe(
      "%PDF-1.7 contract",
    );
  });

  it("reports a signature that was sent without its document", () => {
    expect(openSignature(signed())).toEqual({ signers: [], layers: 1 });
  });

  it("keeps the document when the signer details are unreadable", () => {
    const content = readCms(
      der(
        0x30,
        pkcs7(2),
        der(
          0xa0,
          der(
            0x30,
            der(0x02, Uint8Array.of(1)),
            der(0x31),
            der(0x30, pkcs7(1), der(0xa0, der(0x04, text("ok")))),
            der(0x31, der(0x30, der(0x02, Uint8Array.of(1)))),
          ),
        ),
      ),
    );
    expect(new TextDecoder().decode(content.content)).toBe("ok");
  });

  it("explains files it cannot open", () => {
    expect(errorCode(new Uint8Array())).toBe("empty");
    expect(errorCode(text("%PDF-1.7"))).toBe("not-signed");
    expect(errorCode(der(0x30, pkcs7(3), der(0xa0, der(0x30))))).toBe(
      "encrypted",
    );
    expect(errorCode(fromBase64(signedInvoice).slice(0, 300))).toBe("damaged");
    expect(errorCode(der(0x30, der(0x02, text("x".repeat(130)))))).toBe(
      "damaged",
    );
  });
});

describe("names", () => {
  it("restores the name of the document", () => {
    const pdf = text("%PDF-1.7\n");
    expect(createDocument("contratto.pdf.p7m", pdf).name).toBe("contratto.pdf");
    expect(createDocument("atto.pdf.p7m.P7M", pdf).name).toBe("atto.pdf");
    expect(createDocument("contratto.p7m", pdf).name).toBe("contratto.pdf");
    expect(createDocument("smime.p7m", pdf).name).toBe("document.pdf");
    expect(createDocument("IT01_1.xml.p7m", text(invoiceText)).name).toBe(
      "IT01_1.xml",
    );
  });

  it("exposes a program that pretends to be a document", () => {
    const program = new Uint8Array(256);
    program.set([0x4d, 0x5a]);
    program[60] = 128;
    program.set([0x50, 0x45, 0, 0], 128);
    expect(createDocument("invoice.pdf.p7m", program)).toMatchObject({
      name: "invoice.exe",
      risky: true,
      misleadingExtension: "pdf",
    });
  });
});

describe("signed emails", () => {
  it("tells an email from a document", () => {
    expect(
      isEmailContent(
        text("Content-Type: multipart/mixed; boundary=a\r\n\r\n--a"),
      ),
    ).toBe(true);
    expect(
      isEmailContent(text("From: a@b.c\r\nMIME-Version: 1.0\r\n\r\n")),
    ).toBe(true);
    expect(isEmailContent(text(invoiceText))).toBe(false);
    expect(isEmailContent(text("Note: call back\nThanks"))).toBe(false);
  });

  it("gives attachments safe and unique names", () => {
    const files = createAttachments([
      {
        filename: "../../run.exe",
        mimeType: "application/octet-stream",
        content: text("MZ").buffer,
      },
      { filename: "a.txt", mimeType: "text/plain", content: "one" },
      { filename: "a.txt", mimeType: "text/plain", content: "two" },
      {
        filename: null,
        mimeType: "application/pdf",
        content: text("%PDF-1.7\n").buffer,
      },
    ]);
    expect(files.map(({ name, risky }) => [name, risky])).toEqual([
      ["run.exe", true],
      ["a.txt", false],
      ["a (2).txt", false],
      ["attachment-4.pdf", false],
    ]);
  });
});
