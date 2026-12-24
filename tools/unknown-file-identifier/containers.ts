import { pdfKind } from "./signatures";
import type { FileKind } from "./types";

const macroNote =
  "It contains macros, which are small programs. Keep them switched off unless you trust the sender.";
const officeAdvice = (apps: string) => `Open it in ${apps}.`;

const latin1 = (data: Uint8Array) =>
  Array.from(data, (value) => String.fromCharCode(value)).join("");

function office(
  label: string,
  extension: string,
  macroExtension: string,
  mimeType: string,
  apps: string,
  hasMacros: boolean,
): FileKind {
  return {
    label: hasMacros ? `${label} with macros` : label,
    extensions: hasMacros ? [macroExtension] : [extension],
    mimeType,
    advice: hasMacros
      ? `${officeAdvice(apps)} ${macroNote}`
      : officeAdvice(apps),
    ...(hasMacros ? { risk: "code" as const } : {}),
  };
}

const wordApps = "Word, Pages, Google Docs or LibreOffice";
const excelApps = "Excel, Numbers, Google Sheets or LibreOffice";
const powerpointApps = "PowerPoint, Keynote, Google Slides or LibreOffice";

const maxZipEntries = 5000;

interface ZipListing {
  readonly names: readonly string[];
  /** Content of an uncompressed "mimetype" entry at the start. */
  readonly mimeType: string;
}

/** Lists the names in a ZIP. Falls back to the first entry when cut short. */
export function listZip(data: Uint8Array): ZipListing {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const decoder = new TextDecoder();
  const names: string[] = [];
  let mimeType = "";

  if (data.length >= 30) {
    const nameLength = view.getUint16(26, true);
    const start = 30 + nameLength + view.getUint16(28, true);
    const firstName = decoder.decode(data.subarray(30, 30 + nameLength));
    if (firstName) names.push(firstName);
    if (firstName === "mimetype" && view.getUint16(8, true) === 0) {
      const size = Math.min(view.getUint32(18, true), 200);
      mimeType = decoder.decode(data.subarray(start, start + size)).trim();
    }
  }

  // The end record is last, followed only by an optional comment.
  const firstEnd = Math.max(0, data.length - 22 - 0xffff);
  for (let end = data.length - 22; end >= firstEnd; end -= 1) {
    if (view.getUint32(end, true) !== 0x06054b50) continue;
    let offset = view.getUint32(end + 16, true);
    // Large archives, and all from Outlook for Mac, keep the place elsewhere.
    // The low half of each number is enough, because the data is in memory.
    if (offset === 0xffffffff && end >= 20) {
      const record = view.getUint32(end - 12, true);
      if (
        view.getUint32(end - 20, true) === 0x07064b50 &&
        record + 56 <= data.length
      ) {
        offset = view.getUint32(record + 48, true);
      }
    }
    while (names.length <= maxZipEntries && offset + 46 <= data.length) {
      if (view.getUint32(offset, true) !== 0x02014b50) break;
      const nameLength = view.getUint16(offset + 28, true);
      names.push(
        decoder.decode(data.subarray(offset + 46, offset + 46 + nameLength)),
      );
      offset +=
        46 +
        nameLength +
        view.getUint16(offset + 30, true) +
        view.getUint16(offset + 32, true);
    }
    break;
  }
  return { names, mimeType };
}

export function identifyZip(data: Uint8Array): FileKind {
  const { names, mimeType } = listZip(data);
  const has = (name: string) => names.includes(name);
  const hasFolder = (prefix: string) =>
    names.some((name) => name.startsWith(prefix));
  const hasMacros = names.some((name) => name.endsWith("vbaProject.bin"));

  if (hasFolder("word/")) {
    return office(
      "a Word document",
      "docx",
      "docm",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      wordApps,
      hasMacros,
    );
  }
  if (hasFolder("xl/")) {
    return office(
      "an Excel spreadsheet",
      "xlsx",
      "xlsm",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      excelApps,
      hasMacros,
    );
  }
  if (hasFolder("ppt/")) {
    return office(
      "a PowerPoint presentation",
      "pptx",
      "pptm",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      powerpointApps,
      hasMacros,
    );
  }
  if (hasFolder("visio/")) {
    return office(
      "a Visio drawing",
      "vsdx",
      "vsdm",
      "application/vnd.ms-visio.drawing.main+xml",
      "Visio or draw.io",
      hasMacros,
    );
  }
  if (mimeType === "application/epub+zip") {
    return {
      label: "an EPUB e-book",
      extensions: ["epub"],
      mimeType,
      advice: "Apple Books, Google Play Books and most e-readers open it.",
    };
  }
  const openDocument = (
    [
      ["text", "an OpenDocument text", "odt", wordApps],
      ["spreadsheet", "an OpenDocument spreadsheet", "ods", excelApps],
      ["presentation", "an OpenDocument presentation", "odp", powerpointApps],
      ["graphics", "an OpenDocument drawing", "odg", "LibreOffice Draw"],
    ] as const
  ).find(([type]) =>
    mimeType.startsWith(`application/vnd.oasis.opendocument.${type}`),
  );
  if (openDocument) {
    return {
      label: openDocument[1],
      extensions: [openDocument[2]],
      mimeType,
      advice: officeAdvice(openDocument[3]),
    };
  }
  if (has("Index/Document.iwa") || has("Index.zip") || has("index.xml.gz")) {
    const isKeynote =
      hasFolder("Index/Slide") || hasFolder("Index/MasterSlide");
    return {
      label: isKeynote
        ? "an Apple Keynote presentation"
        : "an Apple Pages or Numbers document",
      extensions: isKeynote ? ["key"] : ["pages", "numbers"],
      mimeType: "application/vnd.apple.iwork",
      advice: isKeynote
        ? "Open it on a Mac, iPhone or iPad, or upload it to iCloud.com to view it on a PC."
        : "Open it on a Mac, iPhone or iPad, or on iCloud.com. If Pages cannot open it, change the ending to .numbers.",
    };
  }
  if (has("AndroidManifest.xml")) {
    return {
      label: "an Android app",
      extensions: ["apk"],
      mimeType: "application/vnd.android.package-archive",
      advice:
        "It installs an app on Android phones. Apps sent by email or chat are often malware, so delete it unless you asked for it.",
      risk: "program",
    };
  }
  if (has("AppxManifest.xml") || hasFolder("Payload/")) {
    return {
      label: "an app package",
      extensions: ["zip"],
      mimeType: "application/zip",
      advice:
        "It installs an app. If you were not expecting software from this sender, delete it.",
      risk: "program",
    };
  }
  if (has("META-INF/MANIFEST.MF")) {
    return {
      label: "a Java program",
      extensions: ["jar"],
      mimeType: "application/java-archive",
      advice:
        "It can run a program on your device. If you were not expecting software from this sender, delete it.",
      risk: "program",
    };
  }
  if (names.some((name) => /\.fdseq$/i.test(name))) {
    return {
      label: "an XPS document",
      extensions: ["oxps", "xps"],
      mimeType: "application/oxps",
      advice:
        "Windows made it with “Print to XPS”. Few other programs open it.",
      toolSlug: "xps-to-pdf",
    };
  }
  if (names.some((name) => name.includes("com.microsoft.__Messages/"))) {
    return {
      label: "a mailbox from Outlook for Mac",
      extensions: ["olm"],
      mimeType: "application/zip",
      advice:
        "It is an export of someone's emails and contacts. Only Outlook for Mac imports it.",
      toolSlug: "olm-opener",
    };
  }
  if (has("pass.json")) {
    return {
      label: "a ticket or pass for a phone wallet",
      extensions: ["pkpass"],
      mimeType: "application/vnd.apple.pkpass",
      advice: "Open it on an iPhone, or in Google Wallet on Android.",
    };
  }
  if (has("doc.kml")) {
    return {
      label: "a Google Earth map file",
      extensions: ["kmz"],
      mimeType: "application/vnd.google-earth.kmz",
      advice: "Open it in Google Earth or import it into Google My Maps.",
    };
  }
  if (has("note.note")) {
    return {
      label: "a Samsung Notes file",
      extensions: ["sdocx"],
      mimeType: "application/zip",
      advice:
        "Open it in Samsung Notes, or ask the sender to share the note as a PDF.",
    };
  }
  return {
    label: "a ZIP archive",
    extensions: ["zip"],
    mimeType: "application/zip",
    advice:
      "It is a compressed folder. Double-click it on a computer, or tap it in your phone's file app, to see what is inside.",
  };
}

const freeSector = 0xfffffffa;

interface CompoundListing {
  readonly names: readonly string[];
  /** Class identifier of the root, as lower-case hex. */
  readonly rootClass: string;
}

/** Reads the directory of an OLE compound file, the format of older Office. */
export function listCompoundFile(data: Uint8Array): CompoundListing {
  const names: string[] = [];
  let rootClass = "";
  if (data.length < 512) return { names, rootClass };

  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const shift = view.getUint16(30, true);
  if (shift !== 9 && shift !== 12) return { names, rootClass };
  const sectorSize = 1 << shift;
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize;
  const nextSector = (sector: number) => {
    const entriesPerSector = sectorSize / 4;
    const slot = Math.floor(sector / entriesPerSector);
    if (slot >= 109) return freeSector;
    const table = view.getUint32(76 + slot * 4, true);
    const offset = sectorOffset(table) + (sector % entriesPerSector) * 4;
    return table < freeSector && offset + 4 <= data.length
      ? view.getUint32(offset, true)
      : freeSector;
  };

  let sector = view.getUint32(48, true);
  for (let count = 0; sector < freeSector && count < 256; count += 1) {
    const start = sectorOffset(sector);
    for (let entry = 0; entry < sectorSize; entry += 128) {
      const offset = start + entry;
      if (offset + 128 > data.length) return { names, rootClass };
      const nameLength = view.getUint16(offset + 64, true);
      const type = view.getUint8(offset + 66);
      if (type === 0 || nameLength < 2 || nameLength > 64) continue;
      const name = new TextDecoder("utf-16le").decode(
        data.subarray(offset, offset + nameLength - 2),
      );
      names.push(name);
      if (type === 5) {
        rootClass = Array.from(
          data.subarray(offset + 80, offset + 96),
          (value) => value.toString(16).padStart(2, "0"),
        ).join("");
      }
    }
    sector = nextSector(sector);
  }
  return { names, rootClass };
}

export function identifyCompoundFile(data: Uint8Array): FileKind {
  const { names, rootClass } = listCompoundFile(data);
  const has = (name: string) => names.includes(name);
  const hasMacros = has("Macros") || has("_VBA_PROJECT_CUR") || has("VBA");
  const older = (
    label: string,
    extension: string,
    mimeType: string,
    apps: string,
  ): FileKind => ({
    label: hasMacros ? `${label} with macros` : label,
    extensions: [extension],
    mimeType,
    advice: hasMacros
      ? `${officeAdvice(apps)} ${macroNote}`
      : officeAdvice(apps),
    ...(hasMacros ? { risk: "code" as const } : {}),
  });

  if (rootClass.startsWith("84100c")) {
    return {
      label: "a Windows installer",
      extensions: ["msi"],
      mimeType: "application/x-msi",
      advice:
        "It installs a program on a Windows PC. If you were not expecting software from this sender, delete it.",
      risk: "program",
    };
  }
  if (has("EncryptedPackage")) {
    return {
      label: "a password-protected Office document",
      extensions: ["docx", "xlsx", "pptx"],
      mimeType: "application/octet-stream",
      advice:
        "Ask the sender for the password. If Word says the file is damaged, change the ending to .xlsx or .pptx and try Excel or PowerPoint.",
    };
  }
  if (names.some((name) => name.startsWith("__properties_version1"))) {
    return {
      label: "a saved Outlook email",
      extensions: ["msg", "oft"],
      mimeType: "application/vnd.ms-outlook",
      advice:
        "Open it in Outlook. On a phone or Mac, ask the sender to forward the email itself instead.",
    };
  }
  if (has("WordDocument")) {
    return older(
      "an older Word document",
      "doc",
      "application/msword",
      wordApps,
    );
  }
  if (has("Workbook") || has("Book")) {
    return older(
      "an older Excel spreadsheet",
      "xls",
      "application/vnd.ms-excel",
      excelApps,
    );
  }
  if (has("PowerPoint Document")) {
    return older(
      "an older PowerPoint presentation",
      "ppt",
      "application/vnd.ms-powerpoint",
      powerpointApps,
    );
  }
  if (has("VisioDocument")) {
    return older(
      "an older Visio drawing",
      "vsd",
      "application/vnd.visio",
      "Visio or LibreOffice Draw",
    );
  }
  if (has("Quill")) {
    return older(
      "a Microsoft Publisher file",
      "pub",
      "application/x-mspublisher",
      "LibreOffice Draw, because Microsoft has retired Publisher",
    );
  }
  if (has("MatOST")) {
    return older(
      "a Microsoft Works document",
      "wps",
      "application/vnd.ms-works",
      "LibreOffice Writer",
    );
  }
  return {
    label: "a Microsoft Office or Windows data file",
    extensions: [],
    mimeType: "application/x-ole-storage",
    advice:
      "It uses the container format of older Microsoft programs, but the exact type is not clear. Try opening it in LibreOffice, or ask the sender which program made it.",
  };
}

/** True when the track list of a QuickTime file names sound but no picture. */
function hasOnlySound(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let offset = 0;
  while (offset + 16 <= data.length) {
    let size = view.getUint32(offset);
    if (size === 1) size = Number(view.getBigUint64(offset + 8));
    if (size < 8) return false;
    if (latin1(data.subarray(offset + 4, offset + 8)) === "moov") {
      const tracks = new TextDecoder("windows-1252").decode(
        data.subarray(offset, offset + size),
      );
      return tracks.includes("soun") && !tracks.includes("vide");
    }
    offset += size;
  }
  return false;
}

/** MP4, MOV, HEIC and other formats that name their brand after "ftyp". */
export function identifyIsoMedia(data: Uint8Array): FileKind {
  const brand = latin1(data.subarray(8, 12)).trim();
  if (/^(hei[cxms]|hev[cxms]|mif1|msf1)$/.test(brand)) {
    return {
      label: "a HEIC photo from an iPhone",
      extensions: ["heic", "heif"],
      mimeType: "image/heic",
      advice:
        "Macs, iPhones and recent Android phones open it. On Windows, install the HEIF extension from the Microsoft Store.",
    };
  }
  if (/^avi[fs]$/.test(brand)) {
    return {
      label: "an AVIF image",
      extensions: ["avif"],
      mimeType: "image/avif",
      advice: "Any up-to-date browser opens it.",
      preview: "image",
    };
  }
  if (brand === "crx") {
    return {
      label: "a Canon raw photo",
      extensions: ["cr3"],
      mimeType: "image/x-canon-cr3",
      advice:
        "This is camera data. Open it in a photo editor such as Lightroom or darktable.",
    };
  }
  if (/^M4[AB]$/.test(brand)) {
    return {
      label: "an M4A recording",
      extensions: ["m4a", "m4b"],
      mimeType: "audio/mp4",
      advice: "iPhone voice memos use this format. Any music app plays it.",
      toolSlug: "qta-to-mp3",
    };
  }
  if (/^qta?$/.test(brand) && hasOnlySound(data)) {
    return {
      label: "an iPhone voice memo",
      extensions: ["qta", "mov"],
      mimeType: "audio/quicktime",
      advice:
        "Recent Apple devices play it. Convert it for Windows, Android and other apps.",
      toolSlug: "qta-to-mp3",
    };
  }
  if (brand === "qt") {
    return {
      label: "a MOV video",
      extensions: ["mov", "qt"],
      mimeType: "video/quicktime",
      advice: "Apple devices and VLC play it.",
      toolSlug: "video-compressor",
    };
  }
  if (brand.startsWith("3g")) {
    return {
      label: "a phone video",
      extensions: ["3gp", "3g2"],
      mimeType: "video/3gpp",
      advice: "Most phones and VLC play it.",
    };
  }
  return {
    label: "an MP4 video",
    extensions: ["mp4", "m4v"],
    mimeType: "video/mp4",
    advice: "Any device plays it.",
    toolSlug: "video-compressor",
  };
}

export function identifyRiff(data: Uint8Array): FileKind | undefined {
  switch (latin1(data.subarray(8, 12))) {
    case "WEBP":
      return {
        label: "a WebP image",
        extensions: ["webp"],
        mimeType: "image/webp",
        advice:
          "Any browser opens it. Convert it to PNG or JPG if another app refuses it.",
        toolSlug: "image-converter",
        preview: "image",
      };
    case "WAVE":
      return {
        label: "a WAV recording",
        extensions: ["wav"],
        mimeType: "audio/wav",
        advice: "Voicemail systems often send these. Any music app plays it.",
      };
    case "AVI ":
      return {
        label: "an AVI video",
        extensions: ["avi"],
        mimeType: "video/x-msvideo",
        advice: "VLC plays it on any device.",
      };
    default:
      return undefined;
  }
}

const signedDataId = "\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x02";
const envelopedDataId = "\x06\x09\x2a\x86\x48\x86\xf7\x0d\x01\x07\x03";

/** S/MIME wrappers and certificates, which both start as DER sequences. */
export function identifyDer(data: Uint8Array): FileKind | undefined {
  if (data[0] !== 0x30 || (data[1] & 0x80) === 0) return undefined;
  const head = latin1(data.subarray(0, 32));
  if (head.includes(signedDataId)) {
    return {
      label: "a digitally signed file",
      extensions: ["p7m", "p7s"],
      mimeType: "application/pkcs7-mime",
      advice:
        "It holds a signature, and usually the signed document or email as well. Ordinary apps cannot open it.",
      toolSlug: "p7m-opener",
    };
  }
  if (head.includes(envelopedDataId)) {
    return {
      label: "an encrypted email",
      extensions: ["p7m"],
      mimeType: "application/pkcs7-mime",
      advice:
        "Only a mail app with your personal certificate can open it. If you do not have one, ask the sender to send the message without encryption.",
    };
  }
  return undefined;
}

/** Some senders put a few extra bytes before the PDF header. */
export function identifyPdf(data: Uint8Array): FileKind | undefined {
  return latin1(data.subarray(0, 1029)).includes("%PDF-") ? pdfKind : undefined;
}

/** EBML files are MKV unless they declare themselves as WebM. */
export function isWebm(data: Uint8Array) {
  return latin1(data.subarray(0, 64)).includes("webm");
}

export function isWindowsProgram(data: Uint8Array) {
  if (data[0] !== 0x4d || data[1] !== 0x5a || data.length < 64) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const header = view.getUint32(60, true);
  return (
    header + 4 <= data.length && view.getUint32(header, true) === 0x00004550
  );
}
