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
          "No. It opens winmail.dat files, which use the TNEF format. Other programs use the .dat extension for unrelated data, and signed or encrypted email files such as .p7m are not supported.",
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
] as const satisfies readonly ToolDefinition[];
