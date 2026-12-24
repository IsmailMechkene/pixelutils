import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Mail archives and damaged Office files.
export const mailRescueTools = [
  {
    slug: "olm-opener",
    name: "OLM File Opener",
    shortDescription:
      "Open Outlook for Mac .olm archives and save the emails, attachments and contacts.",
    longDescription:
      "An .olm file is a mailbox exported from Outlook for Mac, and hardly any other program opens it. Choose yours here to browse the folders, search and read the emails, and save attachments. You can also turn a folder or the whole archive into an .mbox file for Thunderbird or Apple Mail. The archive is never uploaded.",
    category: "email",
    keywords: [
      "open OLM file",
      "OLM viewer",
      "OLM to MBOX",
      "OLM file on Windows",
      "Outlook for Mac archive",
    ],
    aliases: [
      "olm reader",
      "olm converter",
      "olm to eml",
      "convert olm file",
      "olm extractor",
    ],
    icon: "inbox",
    relatedTools: [
      "winmail-dat-opener",
      "p7m-opener",
      "word-excel-text-recovery",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your mail archive is read on your device. Emails, attachments and contacts are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the .olm file. A large archive takes a moment to open.",
      "Pick a folder, search by sender or subject, and open an email to read it.",
      "Save single emails or attachments, or save a folder or all folders as one .mbox file.",
    ],
    examples: [
      {
        name: "Move old mail from a Mac to Thunderbird",
        input: "Outlook for Mac Archive.olm",
        output: "One .mbox file with the emails and their attachments",
      },
      {
        name: "Find one invoice in an old mailbox",
        input: "An .olm backup from a previous job",
        output: "The email on screen, with its PDF attachment ready to save",
      },
    ],
    faqs: [
      {
        question: "Can I open an .olm file on Windows?",
        answer:
          "Yes, this page works in a browser on Windows, Mac and Linux. Outlook for Windows itself cannot open .olm files, because it uses the .pst format.",
      },
      {
        question: "Can I turn an .olm file into a .pst file?",
        answer:
          "No, this tool does not create .pst files. It saves .mbox, which Thunderbird and Apple Mail can import, and .eml for single emails. To get the mail into Outlook on Windows, you can import the .olm file in legacy Outlook for Mac and copy the emails into a folder of an online account.",
      },
      {
        question: "Which parts of the archive can I save?",
        answer:
          "Emails, attachments and contacts. Calendar events, tasks, notes and contact groups are not shown or exported.",
      },
      {
        question: "Does it work with archives of several gigabytes?",
        answer:
          "Yes, only the parts you look at are loaded, so opening a large archive needs little memory. Saving everything as one .mbox needs free disk space. If that fails, save one folder at a time or use a computer with Chrome or Edge.",
      },
      {
        question: "The archive is damaged. Can I still get emails out?",
        answer:
          "Often yes. If the list of contents at the end of the file is missing, for example after an interrupted copy, the tool looks for the emails one by one and shows those it finds. Emails that were never copied cannot come back.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "OLM File Opener for Windows and Mac, Save as MBOX",
      description:
        "Open an .olm file from Outlook for Mac in your browser. Read and search the emails, save attachments and contacts, or export folders as MBOX. No upload.",
    },
    status: "published",
  },
  {
    slug: "word-excel-text-recovery",
    name: "Word and Excel Text Recovery",
    shortDescription:
      "Get the text out of damaged .docx, .xlsx and .pptx files that Office will not open.",
    longDescription:
      "Word, Excel or PowerPoint says your file is corrupt? Choose it here to save what can still be read: the text as a new Word file or plain text, spreadsheets as CSV, and the pictures. The tool tells you what is missing. If only the end of the file is damaged, it can sometimes repair the whole file.",
    category: "documents",
    keywords: [
      "recover corrupted Word file",
      "repair docx",
      "recover text from docx",
      "corrupted Excel file",
      "docx will not open",
    ],
    aliases: [
      "docx repair",
      "xlsx recovery",
      "pptx recovery",
      "damaged Word document",
      "unreadable content in Word",
    ],
    icon: "bandage",
    relatedTools: [
      "unknown-file-identifier",
      "wordperfect-opener",
      "access-database-opener",
      "olm-opener",
    ],
    featured: false,
    searchWeight: 88,
    privacyNote:
      "Your document is read and rebuilt on your device. The file and its text are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the damaged .docx, .xlsx or .pptx file. Your original is not changed.",
      "Read what was recovered and what is missing.",
      "Download the text, a new Word file, the sheets as CSV or the pictures.",
    ],
    examples: [
      {
        name: "Report that was copied from a failing USB drive",
        input: "report.docx, cut off halfway",
        output: "The text up to the damaged place, as a new Word file",
      },
      {
        name: "Workbook that lost its last bytes",
        input: "budget.xlsx that Excel refuses to open",
        output: "Each sheet as CSV, and often a repaired workbook",
      },
    ],
    faqs: [
      {
        question: "Will I get my whole document back?",
        answer:
          "That depends on the damage. If only the end of the file was lost, often everything is there. If a part in the middle was overwritten, the text after that place is usually lost. The page lists what could not be read.",
      },
      {
        question: "Does the new Word file look like the original?",
        answer:
          "No. It has the text, headings, lists and tables, but not the original fonts, page layout or pictures. Pictures that are still complete can be saved separately. Only when the tool can repair the whole file does the layout stay as it was.",
      },
      {
        question: "Why do some Excel cells come back without text?",
        answer:
          "Excel keeps most text in one shared list, separate from the sheets. If that list is damaged, the numbers can survive while the words are gone. Formulas are not saved either, only the last values that Excel stored.",
      },
      {
        question: "Can it open old .doc and .xls files?",
        answer:
          "No, only .docx, .xlsx and .pptx. For a damaged .doc file, try the option Recover Text from Any File in the Open window of Word for Windows.",
      },
      {
        question: "Can it open a file with a password?",
        answer:
          "No. A document with an opening password is encrypted. Open it in Word or Excel with the password, remove the password there, and save it again.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Recover Text From a Corrupted Word or Excel File",
      description:
        "Word or Excel will not open your file? Recover the text, tables and pictures from a damaged .docx, .xlsx or .pptx in your browser, and see what is missing.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
