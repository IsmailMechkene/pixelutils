import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// PDFs that ordinary viewers cannot show properly.
export const adobePdfTools = [
  {
    slug: "please-wait-pdf-opener",
    name: "“Please Wait” PDF Opener",
    shortDescription: "Open Adobe-only PDF forms that just say “Please wait…”.",
    longDescription:
      "Some PDF forms show only “Please wait… If this message is not eventually replaced…” in browsers, phones and Mac Preview. They are Adobe XFA forms. Open one here to read it, fill it in, and save it as a normal PDF, without installing Adobe Reader.",
    category: "pdf",
    keywords: [
      "please wait PDF",
      "XFA PDF viewer",
      "open XFA PDF",
      "PDF form without Adobe",
      "flatten XFA PDF",
    ],
    aliases: [
      "please wait if this message is not eventually replaced",
      "XFA to PDF",
      "dynamic PDF form viewer",
      "LiveCycle form viewer",
    ],
    icon: "file-clock",
    relatedTools: ["pdf-portfolio-extractor", "merge-pdf", "pdf-to-images"],
    featured: false,
    searchWeight: 82,
    privacyNote:
      "Your form is opened and filled in on your device. Nothing you type is uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Download the PDF to your device, then choose it here.",
      "Read the form, and fill in the fields if you need to.",
      "Select Print or save as PDF and pick “Save as PDF” to get a copy that opens everywhere.",
    ],
    examples: [
      {
        name: "Read a government application form",
        input: "A visa form that only shows “Please wait…” in Chrome",
        output: "All pages of the form, ready to read, fill in and save",
      },
    ],
    faqs: [
      {
        question: "Why does my PDF only say “Please wait”?",
        answer:
          "The file is an Adobe XFA form. The real pages are stored in a format that only Adobe programs show, and every other app shows the “Please wait” page instead. Waiting does not help, and the file is not damaged.",
      },
      {
        question: "Can I submit a form that I filled in here?",
        answer:
          "It depends on who asked for it. A saved or printed copy is fine when they only need to read your answers. If the form has a Validate button or creates barcodes, as many Canadian immigration forms do, finish it in Adobe Reader, because those features do not run here.",
      },
      {
        question: "What is the difference between the two ways to save?",
        answer:
          "Print or save as PDF creates a normal PDF that opens anywhere and can no longer be edited. Save filled Adobe form keeps the original form with your answers inside, which still needs Adobe Reader or this tool to open.",
      },
      {
        question: "Does it work on an iPhone, Android phone or Chromebook?",
        answer:
          "Yes, in an up-to-date browser. Adobe's own phone apps usually cannot open these forms. Use the zoom buttons if the text is small.",
      },
      {
        question:
          "Why does the form look slightly different from Adobe Reader?",
        answer:
          "The form is rebuilt from its original description, and fonts that come only with Adobe Reader are replaced. Check that important answers fit their boxes before you send a copy.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Open a “Please Wait” PDF Without Adobe Reader",
      description:
        "Is your PDF stuck on “Please wait…”? Open the Adobe XFA form in your browser, fill it in, and save it as a normal PDF. Free, with no upload or install.",
    },
    status: "published",
  },
  {
    slug: "pdf-portfolio-extractor",
    name: "PDF Portfolio Extractor",
    shortDescription:
      "Save the files attached to a PDF or packed in a PDF Portfolio.",
    longDescription:
      "A PDF Portfolio is one PDF with other files packed inside, and most apps show only a cover page that asks for Adobe Acrobat. Open it here to list the original files and save them one by one or as a ZIP. It also finds attachments in ordinary PDFs.",
    category: "pdf",
    keywords: [
      "PDF portfolio extractor",
      "extract files from PDF portfolio",
      "PDF attachments",
      "open PDF portfolio",
      "save attachments from PDF",
    ],
    aliases: [
      "PDF package extractor",
      "PDF attachment extractor",
      "unpack PDF",
      "for the best experience open this PDF portfolio in Acrobat",
    ],
    icon: "folder-open",
    relatedTools: ["please-wait-pdf-opener", "merge-pdf", "winmail-dat-opener"],
    featured: false,
    searchWeight: 80,
    privacyNote:
      "The PDF is unpacked on your device. Neither it nor the files inside are uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the PDF Portfolio or the PDF with attachments.",
      "Check the list of files found inside.",
      "Download the ones you need, or save them all as one ZIP.",
    ],
    examples: [
      {
        name: "Unpack a tender sent as one PDF",
        input: "tender.pdf, which shows only a cover page",
        output: "drawings.pdf, prices.xlsx and terms.docx",
      },
    ],
    faqs: [
      {
        question:
          "Why does my PDF say “For the best experience, open this PDF portfolio in Acrobat”?",
        answer:
          "That text is the cover page of a PDF Portfolio. The documents you were sent are packed inside the same file, but browsers, phones and many PDF apps do not list them.",
      },
      {
        question: "Can it find attachments in a normal PDF?",
        answer:
          "Yes. It lists files attached to the document and files pinned to a page with a paper clip. This includes the invoice data inside electronic invoices such as ZUGFeRD and Factur-X.",
      },
      {
        question: "Why does it say there are no files inside?",
        answer:
          "The PDF contains only its own pages. Links to online files are not attachments, and pictures on a page are part of the page. To save those, use PDF to Images.",
      },
      {
        question: "Does it work with password-protected PDFs?",
        answer:
          "No. If you know the password, open the PDF in a reader, save a copy without the password, and choose that copy.",
      },
      {
        question: "Can I turn the extracted files into one normal PDF?",
        answer:
          "Yes, if the files inside are PDFs. Save them, then combine them in the order you want with Merge PDF.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "PDF Portfolio Extractor - Save Attached Files Free",
      description:
        "Open a PDF Portfolio without Acrobat and save the files packed inside, one by one or as a ZIP. Free, works on any device, and your PDF is never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
