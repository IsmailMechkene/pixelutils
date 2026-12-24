import type { FileKind } from "./types";

export interface Signature extends FileKind {
  /** Bytes to find, one per character. */
  readonly magic: string;
  readonly offset?: number;
  /** Bytes that the file must also begin with. */
  readonly start?: string;
}

const photo = "Any photo app or browser opens it.";
const camera =
  "This is camera data. Open it in a photo editor such as Lightroom, darktable or Apple Photos.";
const archive =
  "It is a compressed folder. On Windows and Android use 7-Zip or your file manager; on a Mac try The Unarchiver.";
const program =
  "It can run a program on your device. If you were not expecting software from this sender, delete it.";
const font = "It is a typeface. Open it to preview or install the font.";
const design = "Open it in the design program it was made with.";

export const pdfKind: FileKind = {
  label: "a PDF document",
  extensions: ["pdf"],
  mimeType: "application/pdf",
  advice: "Any browser or PDF app opens it.",
};

/**
 * Formats with fixed bytes at a fixed place. The first match wins. Text is
 * ruled out before this table is used, so short readable markers are safe.
 */
export const signatures: readonly Signature[] = [
  {
    magic: "\x89PNG\r\n\x1a\n",
    label: "a PNG image",
    extensions: ["png", "apng"],
    mimeType: "image/png",
    advice: photo,
    toolSlug: "image-converter",
    preview: "image",
  },
  {
    magic: "\xff\xd8\xff",
    label: "a JPG photo",
    extensions: ["jpg", "jpeg", "jfif", "jpe"],
    mimeType: "image/jpeg",
    advice: photo,
    toolSlug: "image-converter",
    preview: "image",
  },
  {
    magic: "GIF8",
    label: "a GIF image",
    extensions: ["gif"],
    mimeType: "image/gif",
    advice: photo,
    preview: "image",
  },
  {
    magic: "II*\0\x10\0\0\0CR",
    label: "a Canon raw photo",
    extensions: ["cr2"],
    mimeType: "image/x-canon-cr2",
    advice: camera,
  },
  {
    magic: "FUJIFILMCCD-RAW",
    label: "a Fujifilm raw photo",
    extensions: ["raf"],
    mimeType: "image/x-fuji-raf",
    advice: camera,
  },
  ...["II*\0", "MM\0*"].map((magic) => ({
    magic,
    label: "a TIFF image",
    extensions: ["tif", "tiff", "dng", "nef", "arw"],
    mimeType: "image/tiff",
    advice:
      "Scanners, fax services and some cameras create these. Photos on Windows and Preview on a Mac open it.",
  })),
  {
    magic: "\0\0\x01\0",
    label: "a Windows icon",
    extensions: ["ico"],
    mimeType: "image/x-icon",
    advice: "It is a small icon, often part of an email signature.",
    preview: "image",
  },
  {
    magic: " EMF",
    offset: 40,
    label: "a Windows metafile picture",
    extensions: ["emf"],
    mimeType: "image/emf",
    advice:
      "Office uses these for pictures in emails and documents. Most phones and browsers do not show them.",
    toolSlug: "emf-to-png",
  },
  {
    magic: "\xd7\xcd\xc6\x9a",
    label: "a Windows metafile picture",
    extensions: ["wmf"],
    mimeType: "image/wmf",
    advice:
      "Office uses these for pictures in emails and documents. Most phones and browsers do not show them.",
    toolSlug: "emf-to-png",
  },
  ...["\xff\x0a", "\0\0\0\x0cJXL \r\n\x87\n"].map((magic) => ({
    magic,
    label: "a JPEG XL image",
    extensions: ["jxl"],
    mimeType: "image/jxl",
    advice: "Recent Apple devices and image editors such as GIMP open it.",
  })),
  {
    magic: "\0\0\0\x0cjP  \r\n\x87\n",
    label: "a JPEG 2000 image",
    extensions: ["jp2"],
    mimeType: "image/jp2",
    advice: "Image editors such as GIMP or IrfanView open it.",
  },
  {
    magic: "8BPS",
    label: "a Photoshop document",
    extensions: ["psd", "psb"],
    mimeType: "image/vnd.adobe.photoshop",
    advice: "Open it in Photoshop, Affinity Photo, GIMP or Photopea.",
  },
  {
    magic: "AT&TFORM",
    label: "a DjVu scan",
    extensions: ["djvu", "djv"],
    mimeType: "image/vnd.djvu",
    advice: "It is a scanned document. Okular, SumatraPDF or DjView open it.",
  },
  {
    magic: "\xc5\xd0\xd3\xc6",
    label: "an EPS drawing",
    extensions: ["eps"],
    mimeType: "application/postscript",
    advice: design,
  },
  {
    magic: "AC10",
    label: "an AutoCAD drawing",
    extensions: ["dwg"],
    mimeType: "image/vnd.dwg",
    advice: "Open it in AutoCAD or the free viewer from Autodesk.",
  },
  {
    magic: 'x\x9f>"',
    label: "a winmail.dat file from Outlook",
    extensions: ["dat", "tnef"],
    mimeType: "application/ms-tnef",
    advice:
      "The real attachments are packed inside. Unpack them with the Winmail.dat Opener.",
    toolSlug: "winmail-dat-opener",
  },
  {
    magic: "!BDN",
    label: "an Outlook data file",
    extensions: ["pst", "ost"],
    mimeType: "application/vnd.ms-outlook",
    advice:
      "It holds a whole mailbox. Open it in Outlook for Windows with File, Open & Export.",
  },
  {
    magic: "ITSF",
    label: "a Windows help file",
    extensions: ["chm"],
    mimeType: "application/vnd.ms-htmlhelp",
    advice:
      "Help files can carry scripts. Only open it if you know why you received it.",
    risk: "program",
  },
  {
    magic: "\xe4\x52\x5c\x7b\x8c\xd8\xa7\x4d",
    label: "a OneNote section",
    extensions: ["one"],
    mimeType: "application/onenote",
    advice:
      "OneNote opens it. These files have been used to deliver malware, so do not click anything inside unless you trust the sender.",
    risk: "code",
  },
  {
    magic: "Rar!\x1a\x07",
    label: "a RAR archive",
    extensions: ["rar"],
    mimeType: "application/vnd.rar",
    advice: archive,
  },
  {
    magic: "7z\xbc\xaf\x27\x1c",
    label: "a 7-Zip archive",
    extensions: ["7z"],
    mimeType: "application/x-7z-compressed",
    advice: archive,
  },
  {
    magic: "\x1f\x8b",
    label: "a GZIP archive",
    extensions: ["gz", "tgz"],
    mimeType: "application/gzip",
    advice: archive,
  },
  {
    magic: "1AY&SY",
    offset: 4,
    label: "a BZIP2 archive",
    extensions: ["bz2", "tbz2"],
    mimeType: "application/x-bzip2",
    advice: archive,
  },
  {
    magic: "\xfd7zXZ\0",
    label: "an XZ archive",
    extensions: ["xz"],
    mimeType: "application/x-xz",
    advice: archive,
  },
  {
    magic: "\x28\xb5\x2f\xfd",
    label: "a Zstandard archive",
    extensions: ["zst"],
    mimeType: "application/zstd",
    advice: archive,
  },
  {
    magic: "ustar",
    offset: 257,
    label: "a TAR archive",
    extensions: ["tar"],
    mimeType: "application/x-tar",
    advice: archive,
  },
  {
    magic: "MSCF",
    label: "a Windows cabinet archive",
    extensions: ["cab"],
    mimeType: "application/vnd.ms-cab-compressed",
    advice:
      "It is a Windows archive that normally holds setup files. Be careful with it if you did not ask for software.",
    risk: "code",
  },
  {
    magic: "CD001",
    offset: 32769,
    label: "a disc image",
    extensions: ["iso", "img"],
    mimeType: "application/x-iso9660-image",
    advice:
      "It acts like a CD or USB drive when opened, and scammers use it to hide programs. If you were not expecting it, delete it.",
    risk: "program",
  },
  {
    magic: "\x4c\0\0\0\x01\x14\x02\0",
    label: "a Windows shortcut",
    extensions: ["lnk"],
    mimeType: "application/x-ms-shortcut",
    advice:
      "A shortcut can start any command on a Windows PC. There is no good reason to receive one by email, so delete it.",
    risk: "program",
  },
  {
    magic: "\x7fELF",
    label: "a Linux program",
    extensions: ["elf", "so"],
    mimeType: "application/x-elf",
    advice: program,
    risk: "program",
  },
  ...[
    "\xcf\xfa\xed\xfe",
    "\xce\xfa\xed\xfe",
    "\xfe\xed\xfa\xcf",
    "\xfe\xed\xfa\xce",
  ].map((magic) => ({
    magic,
    label: "a Mac program",
    extensions: ["macho"],
    mimeType: "application/x-mach-binary",
    advice: program,
    risk: "program" as const,
  })),
  {
    magic: "\xca\xfe\xba\xbe",
    label: "a Java or Mac program file",
    extensions: ["class"],
    mimeType: "application/java-vm",
    advice: program,
    risk: "program",
  },
  {
    magic: "xar!",
    label: "a Mac installer",
    extensions: ["pkg"],
    mimeType: "application/x-xar",
    advice: program,
    risk: "program",
  },
  {
    magic: "\0\x05\x16\x07",
    label: "a Mac helper file",
    extensions: [],
    mimeType: "application/octet-stream",
    advice:
      "Macs add these next to the real file to store icons and settings. You can ignore or delete it. If the real file is missing, ask the sender to send it again.",
  },
  {
    magic: "bplist00",
    label: "an Apple settings file",
    extensions: ["plist"],
    mimeType: "application/x-plist",
    advice: "It stores settings for a Mac or iPhone app, not a document.",
  },
  {
    magic: "SQLite format 3\0",
    label: "a SQLite database",
    extensions: ["sqlite", "db", "sqlite3"],
    mimeType: "application/vnd.sqlite3",
    advice: "It stores data for an app. DB Browser for SQLite opens it.",
  },
  ...["Standard Jet DB", "Standard ACE DB"].map((magic, index) => ({
    magic,
    offset: 4,
    label: "a Microsoft Access database",
    extensions: index ? ["accdb"] : ["mdb"],
    mimeType: "application/msaccess",
    advice:
      "You can read its tables without Access. In Access it can run macros, so check first that you trust the sender.",
    toolSlug: "access-database-opener" as const,
    risk: "code" as const,
  })),
  ...["$FL2@(#)", "$FL3@(#)"].map((magic, index) => ({
    magic,
    label: "an SPSS data file",
    extensions: index ? ["zsav"] : ["sav"],
    mimeType: "application/x-spss-sav",
    advice: "It holds survey or research data for the statistics program SPSS.",
    toolSlug: "spss-sav-to-csv" as const,
  })),
  {
    // The two bytes after the text position say "document".
    magic: "\x01\x0a",
    offset: 8,
    start: "\xffWPC",
    label: "a WordPerfect document",
    extensions: ["wpd"],
    mimeType: "application/vnd.wordperfect",
    advice: "It comes from WordPerfect, a word processor that few people have.",
    toolSlug: "wordperfect-opener",
  },
  {
    magic: "II\xbc\x01",
    label: "a JPEG XR picture",
    extensions: ["jxr", "wdp", "hdp"],
    mimeType: "image/vnd.ms-photo",
    advice:
      "Windows uses this for HDR screenshots. Few other programs open it.",
    toolSlug: "jxr-to-jpg",
  },
  ...[
    { magic: "#PES", extension: "pes" },
    { magic: "#PEC", extension: "pec" },
    { magic: "LA:", extension: "dst" },
    { magic: "%vsm%", extension: "vp3" },
  ].map(({ magic, extension }) => ({
    magic,
    label: "an embroidery design",
    extensions: [extension],
    mimeType: "application/octet-stream",
    advice: "It holds the stitches for an embroidery machine.",
    toolSlug: "embroidery-file-converter" as const,
  })),
  {
    magic: "\x1aE\xdf\xa3",
    label: "an MKV video",
    extensions: ["mkv", "mka", "mk3d"],
    mimeType: "video/x-matroska",
    advice: "VLC plays it on any device. You can also turn it into an MP4.",
    toolSlug: "mkv-to-mp4",
  },
  {
    magic: "0&\xb2u\x8ef\xcf\x11",
    label: "a Windows Media file",
    extensions: ["wmv", "wma", "asf"],
    mimeType: "video/x-ms-asf",
    advice: "Windows Media Player and VLC play it.",
  },
  ...["DHAV", "DAHUA", "IMKH"].map((magic) => ({
    magic,
    label: "a security camera recording",
    extensions: magic === "IMKH" ? ["mp4"] : ["dav"],
    mimeType: "application/octet-stream",
    advice: "Normal players often refuse it. Convert it to MP4 to watch it.",
    toolSlug: "dav-to-mp4" as const,
  })),
  {
    magic: "FLV\x01",
    label: "a Flash video",
    extensions: ["flv"],
    mimeType: "video/x-flv",
    advice: "VLC plays it.",
  },
  {
    magic: "\0\0\x01\xba",
    label: "an MPEG video",
    extensions: ["mpg", "mpeg", "vob"],
    mimeType: "video/mpeg",
    advice: "VLC plays it.",
  },
  {
    magic: "OggS",
    label: "an OGG recording",
    extensions: ["ogg", "oga", "opus", "ogv"],
    mimeType: "audio/ogg",
    advice:
      "Chat apps such as WhatsApp use this for voice messages. VLC and most browsers play it.",
  },
  {
    magic: "fLaC",
    label: "a FLAC recording",
    extensions: ["flac"],
    mimeType: "audio/flac",
    advice: "Most music apps play it.",
  },
  ...["ID3", "\xff\xfb", "\xff\xf3", "\xff\xf2"].map((magic) => ({
    magic,
    label: "an MP3 recording",
    extensions: ["mp3"],
    mimeType: "audio/mpeg",
    advice: "Any music app plays it.",
  })),
  ...["\xff\xf1", "\xff\xf9"].map((magic) => ({
    magic,
    label: "an AAC recording",
    extensions: ["aac"],
    mimeType: "audio/aac",
    advice: "Most music apps and VLC play it.",
  })),
  {
    magic: "#!AMR",
    label: "a phone voice recording",
    extensions: ["amr", "awb"],
    mimeType: "audio/amr",
    advice:
      "Voicemail systems and older phones create these. VLC plays it on any device.",
  },
  {
    magic: "caff",
    label: "an Apple audio recording",
    extensions: ["caf"],
    mimeType: "audio/x-caf",
    advice: "Macs, iPhones and VLC play it.",
  },
  {
    magic: "MThd",
    label: "a MIDI music file",
    extensions: ["mid", "midi"],
    mimeType: "audio/midi",
    advice: "Music programs open it.",
  },
  ...[
    { magic: "\0\x01\0\0\0", extension: "ttf" },
    { magic: "OTTO", extension: "otf" },
    { magic: "wOFF", extension: "woff" },
    { magic: "wOF2", extension: "woff2" },
  ].map(({ magic, extension }) => ({
    magic,
    label: "a font",
    extensions: [extension],
    mimeType: `font/${extension}`,
    advice: font,
  })),
];
