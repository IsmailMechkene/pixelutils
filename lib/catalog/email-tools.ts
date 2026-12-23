import type { ToolDefinition } from "./types";

const date = "2026-12-23";

export const emailTools = [
  {
    slug: "winmail-dat-opener",
    name: "Winmail.dat Opener",
    shortDescription:
      "Open winmail.dat files and save the attachments hidden inside.",
    longDescription:
      "Got a winmail.dat file instead of the attachment you were expecting? Open it here to see the original files and message text, then download them. No Outlook, account, or upload needed.",
    category: "email",
    keywords: [
      "winmail.dat",
      "open winmail.dat",
      "winmail.dat viewer",
      "TNEF",
      "extract attachments",
    ],
    aliases: [
      "winmail.dat reader",
      "winmail.dat converter",
      "TNEF viewer",
      "DAT file from email",
    ],
    icon: "mail-open",
    relatedTools: [
      "unknown-file-identifier",
      "p7m-opener",
      "pdf-portfolio-extractor",
      "merge-pdf",
    ],
    featured: false,
    searchWeight: 88,
    privacyNote:
      "Your email file is opened on this device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Save the winmail.dat attachment from your email, then choose it here.",
      "Check the files and message text found inside.",
      "Download the files you need, or save them all as one ZIP.",
    ],
    examples: [
      {
        name: "Recover an invoice sent from Outlook",
        input: "winmail.dat (240 KB)",
        output: "invoice.pdf, logo.png, and the message text",
      },
    ],
    faqs: [
      {
        question: "What is a winmail.dat file?",
        answer:
          "It is a wrapper that Microsoft Outlook or Exchange can create when a message is sent in Rich Text format. It holds the formatting and any attachments. Mail apps that do not support it show the wrapper instead of your files.",
      },
      {
        question: "Can I open winmail.dat on an iPhone, Android phone, or Mac?",
        answer:
          "Yes. Save the attachment to your device, open this page in an up-to-date browser, and choose the file. You do not need Outlook or an app.",
      },
      {
        question: "Why does it say there are no attachments?",
        answer:
          "Outlook can create winmail.dat for a message that had no attachments, so the file only contains formatting and text. If something is missing, ask the sender to send it again in HTML or Plain Text format.",
      },
      {
        question: "Is it safe to open the extracted files?",
        answer:
          "Treat them like any other email attachment. This tool does not scan for viruses. It flags file types that can run programs, but you should only open files you expected from someone you trust.",
      },
      {
        question: "Can it open every .dat file?",
        answer:
          "No. It opens winmail.dat files, which use the TNEF format. Other programs use the .dat extension for unrelated data, such as video recorders. For signed files ending in .p7m, use the P7M File Opener.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Winmail.dat Opener - Open winmail.dat Files Online Free",
      description:
        "Open a winmail.dat file and download the attachments inside. Works on iPhone, Android, Mac and Windows without Outlook, and your file is never uploaded.",
    },
    status: "published",
  },
  {
    slug: "unknown-file-identifier",
    name: "Unknown File Identifier",
    shortDescription:
      "Find out what an ATT00001.bin or nameless attachment really is.",
    longDescription:
      "Did an email arrive with ATT00001.bin, a .dat file, or an attachment without an ending? This tool looks at the content instead of the name, tells you what the file is and how to open it, and gives you a copy with the right name.",
    category: "email",
    keywords: [
      "ATT00001.bin",
      "ATT00001",
      "unknown file type",
      "open BIN attachment",
      "identify file type",
    ],
    aliases: [
      "ATT00001.htm",
      "ATT00002.bin",
      "file type checker",
      "file without extension",
      "what is this file",
    ],
    icon: "file-question",
    relatedTools: [
      "winmail-dat-opener",
      "p7m-opener",
      "pdf-portfolio-extractor",
      "image-metadata-viewer",
    ],
    featured: false,
    searchWeight: 81,
    privacyNote:
      "The file is checked on your device and never uploaded, so private attachments stay private.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Save the attachment from your email, then choose it here.",
      "Read what the file is and how to open it.",
      "Save the copy with the right name and open it as usual.",
    ],
    examples: [
      {
        name: "Open a photo that arrived as a BIN file",
        input: "ATT00001.bin (2.1 MB)",
        output: "A JPG photo, saved as ATT00001.jpg",
      },
    ],
    faqs: [
      {
        question: "What is ATT00001.bin?",
        answer:
          "It is a name your mail program made up because the attachment arrived without one. The content can be anything: a photo, a PDF, a signature picture, or a few lines of text from a mailing list.",
      },
      {
        question: "Which file types does it recognise?",
        answer:
          "More than 80, including PDF, photos such as JPG, PNG and HEIC, Word, Excel and PowerPoint files, ZIP and other archives, audio, video, emails, contacts, calendar invitations, and Windows, Mac and Android programs.",
      },
      {
        question: "Is ATT00001.bin a virus?",
        answer:
          "Usually not, but the name tells you nothing either way. This tool warns you when a file is a program, a shortcut or a disc image, or can hold macros. It does not scan for viruses, so do not open files you did not expect.",
      },
      {
        question: "Can I just rename the file myself?",
        answer:
          "Yes, if you know what it is. Changing the ending does not convert anything; it only tells your device which app to use. That is why the right ending matters.",
      },
      {
        question: "What if the file is not recognised?",
        answer:
          "It may be damaged, encrypted, or made by an uncommon program. Save it from the email again, and ask the sender which program they used or for a PDF copy.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "ATT00001.bin Opener - Identify an Unknown File",
      description:
        "Got ATT00001.bin or a file that will not open? See what it really is, how to open it, and save it with the right name. Free, and nothing is uploaded.",
    },
    status: "published",
  },
  {
    slug: "p7m-opener",
    name: "P7M File Opener",
    shortDescription:
      "Open signed .p7m and .p7s files and save the document inside.",
    longDescription:
      "A .p7m file is a normal document or email wrapped in a digital signature, so PDF readers and phones refuse it. Open it here to save the original PDF, XML or other file and see who signed it. No certificate, signature program or upload needed.",
    category: "email",
    keywords: [
      "P7M opener",
      "open P7M file",
      "P7M to PDF",
      "smime.p7m",
      "P7S file",
    ],
    aliases: [
      "P7M viewer",
      "aprire file P7M",
      "P7M in PDF",
      "open P7S file",
      "CAdES viewer",
    ],
    icon: "file-badge",
    relatedTools: [
      "unknown-file-identifier",
      "winmail-dat-opener",
      "xml-formatter-validator",
    ],
    featured: false,
    searchWeight: 85,
    privacyNote:
      "The signed file is opened on your device, so contracts and invoices are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Save the .p7m or .p7s file to your device, then choose it here.",
      "Download the original document, or read the signed email and save its attachments.",
      "Check the names of the signers. Keep the .p7m as well, because it carries the signature.",
    ],
    examples: [
      {
        name: "Read a signed contract from Italy",
        input: "contratto.pdf.p7m",
        output: "contratto.pdf, and the name of the person who signed it",
      },
    ],
    faqs: [
      {
        question: "What is a .p7m file?",
        answer:
          "It is a container that holds a document together with one or more digital signatures. Italian public offices, companies and lawyers use it for contracts, tenders and electronic invoices. Email programs use the same format for signed messages, usually named smime.p7m.",
      },
      {
        question: "Can I just remove the .p7m ending?",
        answer:
          "Sometimes a PDF reader then opens the file, because it skips the signature data around the document. Often it reports a damaged file instead. This tool takes the document out properly.",
      },
      {
        question: "Does it check that the signature is valid?",
        answer:
          "No. It shows the names written in the file, but does not verify them. When validity matters, for example before you pay or sign something, use an official verification service or the program of a certificate provider.",
      },
      {
        question: "Why does it say that my smime.p7m is encrypted?",
        answer:
          "The same file name is used for signed and for encrypted emails. An encrypted one can only be opened by the person it was sent to, in a mail program that holds their private key. No website can open it for you.",
      },
      {
        question: "What is the difference between .p7m and .p7s?",
        answer:
          "A .p7m usually contains the document. A .p7s is usually only the signature, and the document is a separate file sent with it. Some programs mix the two up, so this tool checks the content and tells you which one you have.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "P7M File Opener - Open P7M Files Online Free",
      description:
        "Open a .p7m or smime.p7m file and save the PDF, XML or email inside, with the signer names. Free, works on any device, and nothing is uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
