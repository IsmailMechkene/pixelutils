import type { GuideDefinition } from "./types";

export const dataFileGuides: readonly GuideDefinition[] = [
  {
    slug: "how-to-open-an-accdb-or-mdb-file-without-access",
    title: "How to open an .accdb or .mdb file without Microsoft Access",
    description:
      "No Access on your computer, or a Mac? See how to read an .accdb or .mdb file, get the tables into Excel, and what to do about passwords and missing data.",
    summary:
      "You can read the tables of an Access database without buying Access. Which way is best depends on your computer and on what you need from the file.",
    category: "Document guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "access-database-opener",
    relatedToolSlugs: ["unknown-file-identifier", "csv-to-json-converter"],
    relatedGuideSlugs: ["how-to-open-an-spss-sav-file-without-spss"],
    sections: [
      {
        id: "why",
        heading: "Why the file does not open",
        paragraphs: [
          "Access is a Windows program. It is not part of every Microsoft 365 plan, and there is no version for the Mac. Without it, an .accdb file has no program that opens it on a double click.",
          "The older .mdb format brings one more problem. Access 2013 and later refuse databases from Access 97, so even people who own Access can be stuck with a file from the 1990s.",
        ],
      },
      {
        id: "browser",
        heading: "Read the tables in your browser",
        paragraphs: [
          "The Access Database Opener shows every table in the file and saves them as CSV, a simple format that all spreadsheets open. The database stays on your device.",
        ],
        steps: [
          "Choose the .accdb or .mdb file. Enter the password if you are asked for one.",
          "Pick a table from the list and check that it holds the data you expect.",
          "Download the table as CSV, or all tables as a ZIP.",
          "Open the CSV in Excel, Google Sheets, Numbers or LibreOffice Calc.",
        ],
      },
      {
        id: "excel",
        heading: "Use Excel on Windows instead",
        paragraphs: [
          "Excel for Windows can import Access tables directly. Open a new workbook, go to Data, then Get Data, From Database, From Microsoft Access Database. Choose the file, then the tables you want.",
          "This is handy when you want to refresh the data later, or when leading zeros matter. A postcode such as 01234 loses its zero when you double-click a CSV file. To keep it, import the CSV through the Data menu and set that column to Text.",
          "If a colleague has Access, they can also select a table, open the External Data tab and export it to Excel for you.",
        ],
      },
      {
        id: "missing",
        heading: "When tables are empty or missing",
        paragraphs: [
          "Many databases are split in two. The file you received holds the forms, and the data sits in a second file, often with _be at the end of its name. Ask the sender for that one.",
          "A file that ends in .laccdb or .ldb is not a database at all. Access creates it while somebody has the real database open. Look for a file with the same name that ends in .accdb or .mdb.",
          "If the file is reported as damaged, download or copy it again first. The Compact and Repair Database command in Access can fix some damage. Always run it on a copy.",
        ],
      },
      {
        id: "limits",
        heading: "What you cannot get without Access",
        paragraphs: [
          "Forms, reports, macros and program code only work in Access. The same goes for saved queries, although you can often rebuild their result by filtering the tables in a spreadsheet.",
          "A forgotten password is a real obstacle in newer files. An .accdb with a password is encrypted, and nobody can read it without that password. Ask the person who created it.",
        ],
      },
    ],
  },
  {
    slug: "how-to-open-an-spss-sav-file-without-spss",
    title: "How to open an SPSS .sav file without SPSS",
    description:
      "Got a .sav file from a survey or a data archive? Learn how to open it in Excel, R, Python or a free program, and how to keep the labels that explain the codes.",
    summary:
      "A .sav file holds answers as numbers, plus the labels that explain them. You can read both without a licence for SPSS.",
    category: "Document guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "spss-sav-to-csv",
    relatedToolSlugs: ["unknown-file-identifier", "csv-to-json-converter"],
    relatedGuideSlugs: ["how-to-open-an-accdb-or-mdb-file-without-access"],
    sections: [
      {
        id: "what-it-is",
        heading: "What is inside a .sav file",
        paragraphs: [
          "SPSS is a statistics program that many universities, market researchers and public offices use. Its data files end in .sav. Excel cannot open them.",
          "The file is more than a table. Next to the answers it stores the full question for every column, the meaning of each code, such as 1 for yes and 2 for no, and which codes count as missing. A good conversion keeps that information.",
        ],
      },
      {
        id: "convert",
        heading: "Turn it into a CSV file",
        paragraphs: [
          "For a look at the data in a spreadsheet, a CSV file is enough. The SPSS SAV to CSV Converter creates one on your device, so personal answers are not sent to anyone.",
        ],
        steps: [
          "Choose the .sav or .zsav file and check the first rows.",
          "Select labels to see words, or codes to see the original numbers.",
          "Download the data.",
          "Download the codebook too. It lists the question, the codes and the missing values for each column.",
        ],
      },
      {
        id: "free-programs",
        heading: "Free programs that read .sav directly",
        paragraphs: [
          "PSPP is a free program that looks and works much like SPSS. JASP and jamovi are free as well, easier to learn, and open .sav files without converting them. Pick one of these if you want to analyse the data and not only read it.",
          "If you write code, use the haven package in R or pyreadstat in Python. Both keep the value labels.",
        ],
      },
      {
        id: "other-files",
        heading: "If your file is a .por, .spv or .sps",
        paragraphs: [
          "A .por file holds data in an older exchange format. PSPP opens it, and you can then save it as .sav.",
          "A .spv file is a report with finished tables and charts. The single answers are not in it. Ask the sender for the .sav file, or for the report as a PDF.",
          "A .sps file is plain text with commands for SPSS. Any text editor opens it, but it contains no data.",
        ],
      },
      {
        id: "check",
        heading: "Check these points after converting",
        paragraphs: [
          "Compare the number of rows with the number of people the report mentions. Then look at the codes for missing answers. If 99 stands for no answer and you calculate an average, those 99s make it far too high. Leave them blank or filter them out first.",
          "Weights are another trap. Some surveys have a column with a weight for each person, and published percentages are based on it. A plain average in a spreadsheet will then differ slightly from the published figures.",
        ],
      },
    ],
  },
];
