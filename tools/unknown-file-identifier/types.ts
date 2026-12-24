/** PixelUtils tools that can use an identified file, with the link text. */
export const nextTools = {
  "image-converter": "Convert it to another image format",
  "winmail-dat-opener": "Unpack it with the Winmail.dat Opener",
  "mkv-to-mp4": "Convert it to MP4",
  "dav-to-mp4": "Convert the footage to MP4",
  "qta-to-mp3": "Convert it to MP3",
  "p7m-opener": "Take the document out",
  "video-compressor": "Make the video smaller",
  "access-database-opener": "See its tables in the Access Database Opener",
  "spss-sav-to-csv": "Turn it into a CSV file",
  "wordperfect-opener": "Read it in the WordPerfect File Opener",
  "medical-record-viewer": "Read it as a normal page",
  "olm-opener": "Read the emails in the OLM File Opener",
  "jxr-to-jpg": "Convert it to JPG",
  "emf-to-png": "Convert it to PNG or SVG",
  "embroidery-file-converter": "See the design",
  "fdf-to-pdf": "Put the answers into the PDF form",
  "xps-to-pdf": "Convert it to PDF",
  "json-formatter": "Read it in the JSON Formatter",
  "xml-formatter-validator": "Read it in the XML Formatter",
} as const;

/** What the bytes of a file say it is, regardless of its name. */
export interface FileKind {
  /** With its article, so it fits "This is …". */
  readonly label: string;
  /**
   * Normal file endings without the dot. The first is used for renaming.
   * Empty when a new name would not help.
   */
  readonly extensions: readonly string[];
  readonly mimeType: string;
  /** What to do with the file now. */
  readonly advice: string;
  readonly toolSlug?: keyof typeof nextTools;
  /**
   * "code": can hold programs or macros, so warn first.
   * "program": runs when opened, so do not offer a renamed copy.
   */
  readonly risk?: "code" | "program";
  readonly preview?: "image" | "text" | "html";
}
