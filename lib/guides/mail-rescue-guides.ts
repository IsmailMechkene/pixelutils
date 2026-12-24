import type { GuideDefinition } from "./types";

const date = "2026-12-23";

export const mailRescueGuides: readonly GuideDefinition[] = [
  {
    slug: "how-to-open-an-olm-file-on-windows-or-mac",
    title: "How to open an .olm file on Windows or without Outlook for Mac",
    description:
      "An .olm file is an export from Outlook for Mac that Outlook for Windows cannot open. See how to read it, save attachments and move the mail to another program.",
    summary:
      "An .olm file holds a whole mailbox, but only one program was made to open it. Here is how to read the mail anyway, and how to move it somewhere else.",
    category: "Email guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: date,
    updatedAt: date,
    primaryToolSlug: "olm-opener",
    relatedToolSlugs: ["winmail-dat-opener", "p7m-opener"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "why",
        heading: "Why nothing opens the file",
        paragraphs: [
          "Outlook for Mac exports mail to a format of its own, called .olm. Outlook for Windows uses .pst files instead and cannot import .olm.",
          "On a Mac it can fail too. Microsoft describes the import and export of .olm files for legacy Outlook only, so the new Outlook for Mac may not offer it. Apple Mail and Thunderbird do not read the format without help.",
        ],
      },
      {
        id: "read",
        heading: "Read the mail in your browser",
        paragraphs: [
          "The OLM File Opener shows the folders and emails of the archive, on Windows, Mac or Linux. The file stays on your device.",
        ],
        steps: [
          "Copy the .olm file to your computer first if it is on a USB drive or in a cloud folder.",
          "Choose it in the tool and pick a folder.",
          "Search by sender or subject, and open an email to read it.",
          "Save the attachments you need, or save the email as an .eml file.",
        ],
      },
      {
        id: "move",
        heading: "Move the emails to another mail program",
        paragraphs: [
          "Save a folder as .mbox. This is an old, simple format that many mail programs understand. One file per folder keeps your mail sorted. If you save all folders at once, everything ends up in one long list.",
          "In Apple Mail, put the .mbox file in a folder of its own, choose File, then Import Mailboxes, select Files in mbox format and pick that folder. The emails appear in a new mailbox called Import.",
          "For Thunderbird, the free add-on ImportExportTools NG can import .mbox files into Local Folders. Try it with a small folder first and check that the emails and attachments look right.",
        ],
      },
      {
        id: "outlook",
        heading: "Use Outlook on a Mac instead",
        paragraphs: [
          "If you can use a Mac with legacy Outlook, it can import the file with all its content, including the calendar. Go to File, then Import, and choose Outlook for Mac archive file (.olm).",
          "From there you can move mail to Windows. Copy the emails into a folder of an online account, such as Microsoft 365 or Outlook.com, and wait until they are uploaded. They then show up in Outlook on every computer that uses the account. Your emails go through that provider, and the account needs enough space.",
        ],
      },
      {
        id: "limits",
        heading: "What can be missing",
        paragraphs: [
          "Our tool reads emails, attachments and contacts. It does not show calendar events, tasks or notes. For those you need Outlook on a Mac.",
          "An .olm file does not keep the technical headers that show which servers an email passed through. Emails you save from it have the sender, recipients, date, subject and text, but they are of little use as proof of how a message was delivered.",
          "If the archive is reported as damaged, copy or download it again. An export that stopped early has only part of the mail, so check the number of emails before you delete the original mailbox.",
        ],
      },
    ],
  },
  {
    slug: "how-to-recover-text-from-a-corrupted-word-or-excel-file",
    title: "How to recover text from a corrupted Word or Excel file",
    description:
      "Word or Excel says the file is corrupt or has unreadable content? Follow these steps in the right order to find a good copy, repair it or save the text.",
    summary:
      "Do not save over the damaged file. Look for an older copy, let Office try a repair, and save the text if both fail.",
    category: "Document guide",
    readingTime: "6 min read",
    byline: "PixelUtils editorial team",
    publishedAt: date,
    updatedAt: date,
    primaryToolSlug: "word-excel-text-recovery",
    relatedToolSlugs: ["unknown-file-identifier", "wordperfect-opener"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "why",
        heading: "Why one small error blocks the whole file",
        paragraphs: [
          "A .docx, .xlsx or .pptx file is really a ZIP file with many small files inside. One holds the text, others hold the styles, the pictures and the sheets. The list of all these parts is at the very end.",
          "If a download stops early or a USB drive is pulled out too soon, that list is missing. Office then refuses the file, although most of the text may still be in it.",
        ],
      },
      {
        id: "copy",
        heading: "Look for a good copy first",
        paragraphs: [
          "An older copy is nearly always better than a repaired file. Make a copy of the damaged file, leave the original alone, and check these places.",
        ],
        steps: [
          "Download the file again, or ask the sender to send it again. Putting it in a ZIP first can protect it on the way.",
          "If it was in OneDrive, SharePoint, Dropbox or Google Drive, open the version history on the website and restore an older version.",
          "Look in your sent emails for a copy you sent to somebody.",
          "In Word for Windows, go to File, Info, Manage Document, then Recover Unsaved Documents. Excel has the same option under Manage Workbook.",
          "Check your backups, such as File History on Windows or Time Machine on a Mac.",
        ],
      },
      {
        id: "office",
        heading: "Let Word or Excel try a repair",
        paragraphs: [
          "On Windows, start Word or Excel and go to File, then Open, then Browse. Click the file once, select the arrow next to the Open button and choose Open and Repair. In Excel, choose Repair first. If that fails, try again with Extract Data.",
          "It is also worth opening the file in LibreOffice, which is free, or in Google Docs or Sheets. They sometimes accept a file that Office rejects. With Google, the file is uploaded to your account.",
        ],
      },
      {
        id: "text",
        heading: "Save the text from the damaged file",
        paragraphs: [
          "If no program opens the file, the Word and Excel Text Recovery tool looks for the parts that are still readable. It runs in your browser and does not upload the document.",
        ],
        steps: [
          "Choose the damaged file.",
          "If the tool offers a repaired file, download that one first. It has the original layout.",
          "Otherwise download the text or the new Word file. For Excel, download the sheets as CSV.",
          "Read the list of missing parts, and compare the end of the text with what you remember.",
        ],
      },
      {
        id: "limits",
        heading: "When nothing can be recovered",
        paragraphs: [
          "Sometimes a file has the right size and holds nothing but zeros. This can happen when a computer loses power while saving. No tool can bring text back from such a file, so an older copy is the only way.",
          "Text after a damaged place inside a document is usually lost as well, because the parts are compressed. In Excel, words can be gone while the numbers survive. Check numbers in a recovered sheet before you rely on them.",
          "If the file was on a drive that makes strange noises or keeps disconnecting, stop using the drive. For something important, ask a data recovery service before you try more things yourself.",
        ],
      },
    ],
  },
];
