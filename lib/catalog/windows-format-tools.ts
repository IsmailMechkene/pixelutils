import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Formats from the Windows world that other systems cannot show.
export const windowsFormatTools = [
  {
    slug: "xps-to-pdf",
    name: "XPS to PDF Converter",
    shortDescription: "Turn .xps and .oxps documents into PDFs you can search.",
    longDescription:
      "XPS is Microsoft's own answer to PDF, and most phones, Macs and newer Windows PCs cannot open it. Choose an .xps or .oxps file to get a real PDF: the text stays text, drawings stay sharp, and pages keep their size.",
    category: "pdf",
    keywords: [
      "XPS to PDF",
      "convert XPS",
      "OXPS to PDF",
      "open XPS file",
      "XPS converter",
    ],
    aliases: [
      "OXPS converter",
      "XPS viewer",
      "XPS reader",
      "open OXPS file",
      "Microsoft XPS Document Writer",
    ],
    icon: "printer",
    relatedTools: [
      "merge-pdf",
      "pdf-to-images",
      "emf-to-png",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your document is converted on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose your .xps or .oxps file. The conversion starts right away.",
      "Read the note, if there is one. It lists anything that could not be converted exactly.",
      "Download the PDF and look through it before you delete the original.",
    ],
    examples: [
      {
        name: "Send an old invoice to someone with a Mac",
        input: "Invoice 2014.xps, printed with Microsoft XPS Document Writer",
        output: "Invoice 2014.pdf with text that can be searched and copied",
      },
    ],
    faqs: [
      {
        question: "What is an XPS or OXPS file?",
        answer:
          "It is a finished document with fixed pages, like a PDF. Windows makes one when you print to Microsoft XPS Document Writer. OXPS is the later, standardised version. Both work here.",
      },
      {
        question: "Can I still select and search the text?",
        answer:
          "Yes. The text is not turned into a picture. The fonts inside the XPS file are placed in the PDF, so letters look the same and can be copied. If the XPS file only holds a scan, the PDF holds that scan too.",
      },
      {
        question: "What can look different in the PDF?",
        answer:
          "Colors that were set up for a printing press, a few unusual line ends, and pictures in rare formats. The page tells you when your file has any of these. Digital signatures are not carried over, because they only apply to the original file.",
      },
      {
        question: "Why does it say that my document is protected?",
        answer:
          "Some companies lock XPS files with rights management. Such a file only opens in the XPS Viewer, with an account that has permission. This tool does not get around that.",
      },
      {
        question: "Can I combine several XPS files into one PDF?",
        answer:
          "Convert them one at a time, then join the results with the Merge PDF tool.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "XPS to PDF Converter - Free, Also for OXPS Files",
      description:
        "Convert XPS and OXPS files to PDF in your browser. Text stays searchable and drawings stay sharp. Free, no upload, works on Mac, Windows, iPhone and Android.",
    },
    status: "published",
  },
  {
    slug: "emf-to-png",
    name: "EMF and WMF to PNG Converter",
    shortDescription:
      "Turn Windows metafiles from Office into sharp PNG or SVG pictures.",
    longDescription:
      "EMF and WMF are drawing formats that Windows and Office have used for decades. Browsers, phones and most image apps cannot show them. Choose one or more files to get PNG pictures in the size you need, or SVG drawings that stay sharp at any size.",
    category: "image",
    keywords: [
      "EMF to PNG",
      "WMF to PNG",
      "convert EMF",
      "EMF to SVG",
      "open WMF file",
    ],
    aliases: [
      "WMF converter",
      "EMZ to PNG",
      "WMZ to PNG",
      "WMF to SVG",
      "Windows metafile viewer",
    ],
    icon: "shapes",
    relatedTools: [
      "image-converter",
      "image-resizer",
      "xps-to-pdf",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your pictures are drawn on your device and are never uploaded.",
    browserProcessing: true,
    sensitive: false,
    inputType: "file",
    outputType: "image",
    usageSteps: [
      "Choose your .emf, .wmf, .emz or .wmz files. A preview shows the first one.",
      "Pick PNG or SVG, the size, and a white or transparent background.",
      "Convert and download. Several pictures can be saved together as a ZIP.",
    ],
    examples: [
      {
        name: "Use an old chart on a website",
        input: "chart.emf, saved from PowerPoint",
        output: "chart.png at twice the original size",
      },
      {
        name: "Rescue a clip art collection",
        input: "40 .wmf files",
        output: "A ZIP with 40 PNG pictures",
      },
    ],
    faqs: [
      {
        question: "What is the difference between EMF and WMF?",
        answer:
          "WMF is the older one, from the early days of Windows. EMF came later and can hold more, such as smooth curves and a real size. Both store drawing commands instead of pixels. EMZ and WMZ are the same files, only compressed.",
      },
      {
        question: "Should I choose PNG or SVG?",
        answer:
          "PNG looks the same everywhere, so it is right for documents, websites and messages. SVG keeps lines and shapes as a drawing, so you can enlarge and edit it. Text in an SVG needs the original font on the device that shows it.",
      },
      {
        question: "Why does the text look a little different?",
        answer:
          "These files name a font but do not contain it. If your device does not have that font, the closest one is used, set to the original width. For an exact copy, convert on a computer with the font installed.",
      },
      {
        question: "Which size should I pick?",
        answer:
          "Twice the original size is a good start for screens. For print, choose a larger size or enter the width in pixels. The drawing is made again for each size, so lines stay sharp. Photos inside it cannot gain detail.",
      },
      {
        question: "Is anything left out?",
        answer:
          "Ordinary drawings, charts and clip art come through. A few rare commands, such as areas filled with a paint bucket, are not supported. When a file uses one, a note names what is missing or simplified.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "EMF to PNG Converter - Also WMF, EMZ and SVG",
      description:
        "Convert EMF, WMF, EMZ and WMZ files to PNG or SVG in your browser. Choose the size and a transparent background. Free, many files at once, and no upload.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
