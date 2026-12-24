import type { GuideDefinition } from "./types";

export const windowsFormatGuides: readonly GuideDefinition[] = [
  {
    slug: "how-to-open-an-xps-file",
    title: "How to open an XPS or OXPS file on any device",
    description:
      "Windows no longer installs its XPS Viewer by default, and Macs and phones never had one. Learn how to open an XPS or OXPS file and turn it into a PDF.",
    summary:
      "An XPS file is a finished document, much like a PDF. You can add the viewer back to Windows, or convert the file to PDF once and open it anywhere from then on.",
    category: "Document guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "xps-to-pdf",
    relatedToolSlugs: ["merge-pdf", "pdf-to-images", "unknown-file-identifier"],
    relatedGuideSlugs: ["how-to-open-emf-and-wmf-files"],
    sections: [
      {
        id: "what-it-is",
        heading: "What an XPS file is",
        paragraphs: [
          "XPS is Microsoft's format for finished pages. It arrived with Windows Vista and does the same job as PDF: everybody who opens it sees the same page. Many people have such files without meaning to, because Microsoft XPS Document Writer was listed next to the real printers and was easy to pick by mistake.",
          "Files that end in .oxps hold the later, standardised version. The two look alike inside, but some older programs only open one of them.",
        ],
      },
      {
        id: "convert",
        heading: "Convert it to PDF",
        paragraphs: [
          "This is the best way if you want to send the file to someone, or keep it for years. The XPS to PDF Converter works in the browser on Windows, Mac, iPhone and Android. The document stays on your device.",
        ],
        steps: [
          "Open the XPS to PDF Converter and choose your file.",
          "Wait for the PDF. Long documents show which page is being converted.",
          "If a note appears, compare the pages it could affect with the original.",
          "Download the PDF. Keep the XPS file if it carries a digital signature, because the signature does not move over.",
        ],
      },
      {
        id: "windows",
        heading: "Get the XPS Viewer back on Windows",
        paragraphs: [
          "Later versions of Windows 10, and Windows 11, treat the viewer as an optional feature. It is worth adding if you open such files often, or if a file is protected and needs your work account.",
        ],
        steps: [
          "Open Settings, then Apps or System, and look for Optional features.",
          "Choose to add or view features, and search for XPS Viewer.",
          "Install it, then double-click your file.",
          "To make a PDF there, choose Print and pick Microsoft Print to PDF as the printer.",
        ],
      },
      {
        id: "problems",
        heading: "When the file does not open",
        paragraphs: [
          "A message about permission means that the file is locked with rights management. Only the XPS Viewer can open it, and only with an account that the sender allowed. Ask the sender for a PDF.",
          "If the file is said to be damaged, copy or download it again. Our converter can often save the first pages of a file that was cut off, and tells you when pages are missing.",
          "Files from other programs sometimes carry the wrong ending. The Unknown File Identifier tells you what a file really is.",
        ],
      },
      {
        id: "avoid",
        heading: "Stop making XPS files by accident",
        paragraphs: [
          "When you print to a file, choose Microsoft Print to PDF instead of Microsoft XPS Document Writer. If a program keeps picking the wrong one, set another printer as the default in the Windows settings for printers. In Word and Excel you can also use Save As and choose PDF.",
        ],
      },
    ],
  },
  {
    slug: "how-to-open-emf-and-wmf-files",
    title: "How to open EMF and WMF files, and turn them into PNG",
    description:
      "EMF and WMF drawings from Office and old clip art do not open in browsers or on phones. Learn which programs show them and how to save them as PNG or SVG.",
    summary:
      "These files are lists of drawing commands for Windows. Office and LibreOffice can still show them. For everything else, convert them to PNG, or to SVG if you want to edit them.",
    category: "Image guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "emf-to-png",
    relatedToolSlugs: [
      "image-converter",
      "image-resizer",
      "unknown-file-identifier",
    ],
    relatedGuideSlugs: ["how-to-open-an-xps-file"],
    sections: [
      {
        id: "what-they-are",
        heading: "What EMF and WMF files are",
        paragraphs: [
          "A photo is a grid of colored dots. A Windows metafile is a list of instructions instead: draw a line here, fill this shape, write this word. That keeps the file small and lets it grow without getting blurry.",
          "WMF dates from the early days of Windows and was used for a lot of clip art. EMF is its successor. You meet both when charts and drawings are taken out of Word, Excel or PowerPoint. Files ending in .emz and .wmz are the same thing, compressed.",
        ],
      },
      {
        id: "convert",
        heading: "Convert them in the browser",
        paragraphs: [
          "The EMF and WMF to PNG Converter draws the file on your device and shows a preview, so you can check it before you save. It takes up to 100 files at once.",
        ],
        steps: [
          "Choose one or more files.",
          "Pick PNG for a picture that works everywhere, or SVG for a drawing you can enlarge and edit.",
          "For PNG, choose the size. Go larger for print. It costs nothing in sharpness, because the drawing is made again at that size.",
          "Choose a transparent background if the picture will lie on a colored page.",
          "Convert and download. If a note says that something is missing, compare with the original.",
        ],
      },
      {
        id: "office",
        heading: "Use Office or LibreOffice instead",
        paragraphs: [
          "If you have Word or PowerPoint, insert the file as a picture. Then right-click it, choose Save as Picture and pick PNG as the type. This is a good choice when the drawing uses fonts that are only on that computer.",
          "LibreOffice is free and opens these files in its Draw program. Inkscape, a free drawing program, can import them as well and is the better choice if you want to change the drawing.",
        ],
      },
      {
        id: "problems",
        heading: "Why the result can look different",
        paragraphs: [
          "The most common reason is a missing font. The file only stores the name of the font. A device without it uses a similar one, so letters can be a little wider or narrower.",
          "Very old files may not say how large they are. The converter then picks a size that fits a screen, and you can enter the width you need.",
          "Photos inside a drawing are made of dots, so they do get blurry when you enlarge the file a lot.",
        ],
      },
      {
        id: "whole-documents",
        heading: "Get the drawings out of a document",
        paragraphs: [
          "You do not have to save each picture by hand. A .docx, .xlsx or .pptx file is a ZIP archive. Make a copy, change its ending to .zip and open it. The pictures are in the media folder, inside the folder called word, xl or ppt. EMF and WMF files from there can be converted together.",
        ],
      },
    ],
  },
];
