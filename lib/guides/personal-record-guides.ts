import type { GuideDefinition } from "./types";

export const personalRecordGuides: readonly GuideDefinition[] = [
  {
    slug: "how-to-open-wordperfect-files",
    title: "How to open old WordPerfect files (.wpd, .wp) today",
    description:
      "Old .wpd or .wp documents and no WordPerfect? See how to recognize them, read them on any computer, and turn them into Word files that will last.",
    summary:
      "WordPerfect was the usual word processor in many offices and law firms, and its files still turn up on old disks. You can read them without buying the program.",
    category: "Document guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "wordperfect-opener",
    relatedToolSlugs: ["word-excel-text-recovery", "unknown-file-identifier"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "recognize",
        heading: "How to tell that a file is from WordPerfect",
        paragraphs: [
          "Newer WordPerfect documents end in .wpd. Older ones can end in anything. People using DOS typed the ending themselves, so you will find .wp, .wp5, .doc, the initials of the writer, or no ending at all.",
          "Open the file in a simple text editor to check. If the first line contains the letters WPC, it was made by WordPerfect 5 or later. Files from version 4.2 have no such mark, but you can usually read words between the strange characters. Close the editor without saving.",
        ],
      },
      {
        id: "browser",
        heading: "Read the file in your browser",
        paragraphs: [
          "The WordPerfect File Opener shows the text and saves a copy for Word. It reads WordPerfect 4.2 to the current version, and most Mac files. The document stays on your device.",
        ],
        steps: [
          "Copy the file from the disk or email to your computer first.",
          "Choose it in the tool and look through the text, the tables and the notes.",
          "Download the Word file, and open it once to check it.",
          "Keep the original as well, in case you need something that was not carried over.",
        ],
      },
      {
        id: "programs",
        heading: "Programs that open WordPerfect files",
        paragraphs: [
          "LibreOffice is free and runs on Windows, Mac and Linux. Its Writer opens most WordPerfect documents, including many pictures, and saves them as .docx or PDF. It is the better choice when the look of the page matters.",
          "Microsoft Word for Windows can open some WordPerfect files, depending on the version and its security settings. WordPerfect itself is still sold for Windows, and it is the only sure way to see a document exactly as it was, or to open one with a password.",
        ],
      },
      {
        id: "many",
        heading: "When you have a whole box of disks",
        paragraphs: [
          "Copy the disks first, before you open anything. Old floppy disks fail, and each attempt to read one may be the last. A USB floppy drive is enough for 3.5-inch disks from a PC.",
          "For hundreds of files, LibreOffice can convert a whole folder with one command: soffice --headless --convert-to docx *.wpd. Look at a few of the results before you rely on them.",
          "For papers that you must keep for years, save a PDF next to the Word file. A PDF looks the same on every computer.",
        ],
      },
      {
        id: "limits",
        heading: "What often gets lost",
        paragraphs: [
          "No conversion is perfect. Fonts from the 1990s are missing on today's computers, so lines and pages break in other places. Text in columns, drawings and formulas may need work by hand.",
          "Compare numbers, dates and names with a printed copy if the document matters in court or for money. Strange characters in one spot often mean that the writer used a special font for symbols.",
        ],
      },
    ],
  },
  {
    slug: "how-to-open-medical-records-xml-file",
    title: "How to open the XML file with your medical records",
    description:
      "Your patient portal gave you an XML or ZIP file full of code? Learn what a CCD or C-CDA file is, how to read and print it, and who can fix mistakes in it.",
    summary:
      "Many portals offer your health record as an XML file. It is made for computers, but everything in it can be shown as a normal page.",
    category: "Document guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "medical-record-viewer",
    relatedToolSlugs: ["unknown-file-identifier", "merge-pdf"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "what-it-is",
        heading: "What kind of file this is",
        paragraphs: [
          "The file is a CCD or C-CDA document, a standard that clinics use to send a health summary to each other. It is meant to be read by the software of the next clinic. A browser that opens it directly often shows only code.",
          "A typical download is a ZIP. The records inside have names like DOC0001.XML. Files such as METADATA.XML and STYLE.XSL only describe or decorate them.",
        ],
      },
      {
        id: "read",
        heading: "Read and print the record",
        paragraphs: [
          "The Medical Record XML Viewer turns the file into a page with headings and tables. It opens the file on your device and sends nothing away.",
        ],
        steps: [
          "Download the record from the portal. You do not need to unpack the ZIP.",
          "Choose the ZIP or the XML file in the viewer.",
          "Pick a record from the list if there are several.",
          "Read it, and choose Print or save as PDF if you want a copy for an appointment.",
        ],
      },
      {
        id: "portal",
        heading: "Look for an easier download first",
        paragraphs: [
          "Many portals can also give you a PDF of the same record, or show it on the website. If you only want to read it, look for words such as View, Print or PDF next to the download.",
          "Some ZIP files contain a page called INDEX.HTM and a PDF. Unpack the ZIP and look for them. The XML file is still worth keeping, because another clinic may be able to import it.",
        ],
      },
      {
        id: "locked",
        heading: "When the file does not open",
        paragraphs: [
          "If the ZIP asks for a password, the portal showed or sent it to you, or you chose it when you asked for the download. Unpack the ZIP on your computer with that password, then choose the XML files.",
          "If the file is reported as damaged, download it again and wait until the download has ended. Portals often delete a prepared file after some days, so you may have to ask for a new one.",
          "Some apps and portals export a different format called FHIR, with files that end in .json. Look for a setting with the words CCD, C-CDA or XML instead.",
        ],
      },
      {
        id: "questions",
        heading: "Questions about the content",
        paragraphs: [
          "No website or viewer can tell you what a result means for you. Labs use different ranges, and a flagged value is not a diagnosis. Take the printout to your doctor and ask.",
          "If something is wrong or missing, write to the clinic that made the record and ask for a correction. Changing the file yourself changes nothing at the clinic.",
          "Treat the file like a letter from your doctor. Do not leave it in the download folder of a shared computer, and think twice before you send it by email.",
        ],
      },
    ],
  },
  {
    slug: "how-to-export-and-view-google-timeline",
    title: "How to export and view your Google Maps Timeline",
    description:
      "Google Maps Timeline now lives on your phone. See how to export it on Android and iPhone, open the JSON file on a computer, and keep a copy that lasts.",
    summary:
      "Your location history has moved from Google's servers to your phone. The export is one JSON file, and it needs a viewer to be of any use.",
    category: "Travel guide",
    readingTime: "6 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "google-timeline-viewer",
    relatedToolSlugs: ["csv-to-json-converter", "image-metadata-viewer"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "android",
        heading: "Export on Android",
        paragraphs: [
          "The export is in the settings of the phone, not in Google Maps. Names of menus can differ a little between phones. If you cannot find it, search the settings for Timeline.",
        ],
        steps: [
          "Open the Settings app and tap Location.",
          "Tap Location services, then Timeline.",
          "Tap Export Timeline data, then Continue.",
          "Choose a folder and tap Save. The file is usually called Timeline.json.",
        ],
      },
      {
        id: "iphone",
        heading: "Export on an iPhone",
        paragraphs: [
          "On an iPhone, the export is inside the Google Maps app. In some versions of the app, the menu is called Personal content instead of Location & Privacy.",
        ],
        steps: [
          "Open Google Maps and tap your picture or initial.",
          "Tap Settings, then Location & Privacy.",
          "Tap Export Timeline data.",
          "Tap Save to Files, choose a folder, and tap Save. The file is called location-history.json.",
        ],
      },
      {
        id: "view",
        heading: "Look at the file",
        paragraphs: [
          "The Google Timeline Viewer lists your visits and trips for each day and adds up the distance per month. You can open the file on the phone itself, or move it to a computer first.",
          "The routes are drawn as plain lines. A real map would have to be loaded from a server, piece by piece, and the server would learn where you have been. If that is fine for you, download the KML file and open it in Google Earth.",
        ],
        steps: [
          "Choose the JSON file, or a ZIP from an older Google Takeout.",
          "Enter a date, or move from day to day.",
          "Open the Download tab to save a range as CSV, GPX or KML.",
        ],
      },
      {
        id: "names",
        heading: "Why names and older years may be missing",
        paragraphs: [
          "Exports from phones contain coordinates and an ID for most places, but not their names. Home and work are marked. Older Takeout files with months, such as 2023_MAY.json, often do have names and addresses. If you still have one, keep it.",
          "The phone only holds what was moved to it. If Timeline was switched off, set to delete old data automatically, or not moved to the new phone, those days are gone from the export too. Google Takeout does not bring them back.",
          "Some people report exports with only the last day or a few weeks. Update Google Maps and the Google Play services, wait a while, and export again.",
        ],
      },
      {
        id: "keep",
        heading: "Keep a copy",
        paragraphs: [
          "Google Maps can back up your Timeline in encrypted form. You have to turn this on for each phone, and auto-delete must be off. It is meant for moving to a new phone. An export of your own is a second safety net.",
          "Export once or twice a year and put the file in a safe place. It shows where you live, work and sleep, so do not share it, and do not upload it to a website that does not say what happens with it.",
        ],
      },
    ],
  },
];
