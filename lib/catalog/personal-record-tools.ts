import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Personal papers and records in formats that few programs open.
export const personalRecordTools = [
  {
    slug: "wordperfect-opener",
    name: "WordPerfect File Opener",
    shortDescription:
      "Open old .wpd and .wp files, read the text and save it for Word.",
    longDescription:
      "Found old letters, contracts or a thesis in WordPerfect format? Choose the .wpd or .wp file to read it here and save it as a Word document or plain text. It works with files from WordPerfect 4.2 up to today's versions, on Mac and phones too. The file is never uploaded.",
    category: "documents",
    keywords: [
      "open WPD file",
      "WPD to DOCX",
      "WordPerfect to Word",
      "WPD viewer",
      "open WordPerfect file",
    ],
    aliases: [
      "wpd to word converter",
      "wpd reader",
      "wp5 file opener",
      "convert WordPerfect documents",
      "open wpd on Mac",
    ],
    icon: "file-type",
    relatedTools: [
      "word-excel-text-recovery",
      "unknown-file-identifier",
      "access-database-opener",
      "emf-to-png",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your document is read on your device. The file and its text are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the WordPerfect file. It may end in .wpd, .wp, .wp5, .doc or nothing at all.",
      "Read the text on the page and check that it is the document you need.",
      "Download it for Word, or as plain text.",
    ],
    examples: [
      {
        name: "Rescue a thesis from the 1990s",
        input: "THESIS.WP, saved in WordPerfect 5.1",
        output: "THESIS.docx with its headings, footnotes and tables",
      },
      {
        name: "Read a legal document on a Mac",
        input: "agreement.wpd from a law office",
        output: "The text on screen, and a copy that opens in Pages or Word",
      },
    ],
    faqs: [
      {
        question: "Which WordPerfect versions can it open?",
        answer:
          "Documents from WordPerfect 4.2, 5.0, 5.1 and 5.2, version 6 and everything after it, and WordPerfect for Mac 2 to 4. Files from the very first Mac version are not supported.",
      },
      {
        question: "What does the Word file keep?",
        answer:
          "Paragraphs, bold, italic, underlined text, text sizes, alignment, tables, footnotes, endnotes, and the first header and footer. Fonts, columns and exact page breaks are not kept, so the pages will not look exactly like the original.",
      },
      {
        question: "Are pictures included?",
        answer:
          "No. The tool reads the text only, and tells you when a document has pictures. LibreOffice, a free office program, can show many of them.",
      },
      {
        question: "Can it open a document with a password?",
        answer:
          "No. WordPerfect scrambles the text of such a document, and this tool cannot undo that. Open the file in WordPerfect with the password, save a copy without one, and use that copy here.",
      },
      {
        question: "My file ends in .doc. Can it still be WordPerfect?",
        answer:
          "Yes. In the days of DOS, people chose the ending themselves, and .doc was popular. Choose the file here. The tool looks at the content and tells you if it is something else.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Open WPD Files Online - Free WordPerfect to Word",
      description:
        "Open old WordPerfect .wpd and .wp files in your browser, read the text and save it as a Word document. Free, works on a Mac, and nothing is uploaded.",
    },
    status: "published",
  },
  {
    slug: "medical-record-viewer",
    name: "Medical Record XML Viewer",
    shortDescription:
      "Read the CCD or C-CDA file from your patient portal as a normal page.",
    longDescription:
      "You downloaded your health record, but the XML file shows only code? Choose the file, or the whole ZIP, to read your allergies, medications, test results, vaccines and notes as a page that you can print. The record stays on your device and is never uploaded.",
    category: "documents",
    keywords: [
      "CCD viewer",
      "C-CDA viewer",
      "open medical records XML",
      "health record XML file",
      "read CCDA file",
    ],
    aliases: [
      "ccda reader",
      "cda xml viewer",
      "health summary xml",
      "open doc0001.xml",
      "patient portal xml file",
    ],
    icon: "file-heart",
    relatedTools: [
      "xml-formatter-validator",
      "winmail-dat-opener",
      "merge-pdf",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your record is read on your device. It is never uploaded, stored or added to a history.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "text",
    usageSteps: [
      "Choose the XML file, or the ZIP that you downloaded from the portal.",
      "If there are several records, pick one. Then read all sections, or choose one section.",
      "Print the page, save it as a PDF, or download it as text.",
    ],
    examples: [
      {
        name: "Open a download from a patient portal",
        input: "HealthSummary.zip with DOC0001.XML and STYLE.XSL",
        output: "A page with allergies, medications, results and visits",
      },
      {
        name: "Follow a value over time",
        input: "A record with several blood tests",
        output: "A CSV file with every value, its unit, range and date",
      },
    ],
    faqs: [
      {
        question: "Which files can it open?",
        answer:
          "Health records in the CDA format, which are often called CCD or C-CDA. The file usually ends in .xml and comes from a patient portal, often inside a ZIP. Records in FHIR JSON or the older CCR format do not work here.",
      },
      {
        question: "Does it explain my test results?",
        answer:
          "No. It shows what the file says, including the ranges and flags that the lab wrote down. It does not judge or explain anything. Ask your doctor or the clinic what a result means for you.",
      },
      {
        question: "Something is missing or wrong. What can I do?",
        answer:
          "The tool can only show what the clinic put into the file, and an export is often a summary. Contact the clinic that wrote the record. Only they can add or correct something.",
      },
      {
        question: "Is my health record uploaded?",
        answer:
          "No. The file is opened by your browser and stays on your device. The tool keeps no history. If you save a PDF or a text file, store it in a safe place, above all on a shared computer.",
      },
      {
        question: "How do I turn the record into a PDF?",
        answer:
          "Choose Print or save as PDF. In the print window, pick Save as PDF as the printer. On an iPhone, open the preview and use the share button. On paper you get only the record, without the rest of this website.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "CCD and C-CDA Viewer - Read Your Medical Record XML",
      description:
        "Open the XML or ZIP file from your patient portal as a readable page. See medications, results and vaccines, and print them. Free and never uploaded.",
    },
    status: "published",
  },
  {
    slug: "google-timeline-viewer",
    name: "Google Timeline Viewer",
    shortDescription:
      "Look through your Google Maps Timeline export day by day.",
    longDescription:
      "Open the Timeline file from your phone, or an older Google Takeout, and see where you were each day, how you travelled and how far. Get totals per month, and save visits and trips as CSV, GPX or KML. Your location history stays on your device.",
    category: "documents",
    keywords: [
      "Google Timeline JSON viewer",
      "open Timeline.json",
      "location history viewer",
      "location-history.json",
      "Google Maps Timeline export",
    ],
    aliases: [
      "records.json viewer",
      "timeline to csv",
      "timeline to gpx",
      "timeline to kml",
      "semantic location history",
    ],
    icon: "map-pinned",
    relatedTools: [
      "image-metadata-viewer",
      "csv-to-json-converter",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your location history is read on your device. It is never uploaded, and no map service is asked about your places.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "structured-data",
    usageSteps: [
      "Export your Timeline on your phone, then choose the JSON file here. Older Google Takeout ZIP files work too.",
      "Go to a date to see its visits, trips and a drawing of the route.",
      "Open Months for totals, or Download to save a range of days.",
    ],
    examples: [
      {
        name: "Fill in a mileage log",
        input: "Timeline.json from an Android phone, range January to March",
        output:
          "A CSV with date, start, end, travel mode and miles of each trip",
      },
      {
        name: "Look back at a holiday",
        input: "location-history.json from an iPhone, 12 to 20 July",
        output:
          "Each day as a list and a line, and a KML file for Google Earth",
      },
    ],
    faqs: [
      {
        question: "How do I get my Timeline file?",
        answer:
          "On Android, open the phone's Settings, then Location, Location services, Timeline, and tap Export Timeline data. On an iPhone, open Google Maps, tap your picture, then Settings, Location & Privacy, and Export Timeline data.",
      },
      {
        question: "Why do I see coordinates and not the names of places?",
        answer:
          "The newer exports from phones leave out most names. They hold only coordinates and an ID that Google uses for the place. Looking up the names would send your places to a server, so the tool does not do that. Older Takeout files often include names.",
      },
      {
        question: "Why is there no map behind the route?",
        answer:
          "Maps on websites are made of small images from a server. Loading them would tell that server where you have been. For a real map, download the KML file and open it in Google Earth or another program you trust.",
      },
      {
        question: "Which files can it read?",
        answer:
          "Timeline.json from Android, location-history.json from iPhone, and from older Google Takeouts Records.json and the monthly files such as 2023_MAY.json. You can choose the whole ZIP, or several files at once. Files of hundreds of megabytes work, but take a while.",
      },
      {
        question: "Can I use the distances for taxes?",
        answer:
          "Use them as a memory aid, not as proof. Phones measure roughly, and Google guesses whether you drove, cycled or took a bus. Check every trip, and ask your tax office or employer what a mileage log must contain.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Google Timeline Viewer - Open Timeline.json Files",
      description:
        "Open your Google Maps Timeline export and see visits, trips and distances for each day. Save them as CSV, GPX or KML. Free, and never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
