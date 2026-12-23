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
    relatedTools: ["merge-pdf", "pdf-to-images", "image-converter"],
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
] as const satisfies readonly ToolDefinition[];
