import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Data locked in the file format of one program.
export const dataFileTools = [
  {
    slug: "access-database-opener",
    name: "Access Database Opener",
    shortDescription:
      "Open .mdb and .accdb files without Access and save the tables as CSV.",
    longDescription:
      "Someone sent you a Microsoft Access database, but you do not have Access? Choose the .mdb or .accdb file here to look through its tables, search them, and save one table or all of them as CSV files for Excel. It also works on a Mac, and the database is never uploaded.",
    category: "documents",
    keywords: [
      "open accdb without Access",
      "open mdb file",
      "MDB viewer",
      "ACCDB viewer",
      "Access to CSV",
    ],
    aliases: [
      "Access database viewer",
      "mdb to csv",
      "accdb to csv",
      "convert Access to Excel",
      "accdb reader",
    ],
    icon: "database",
    relatedTools: [
      "spss-sav-to-csv",
      "csv-to-json-converter",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your database is read on your device. The file, its password and its contents are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "structured-data",
    usageSteps: [
      "Choose the .mdb or .accdb file. If it has a password, enter it when asked.",
      "Pick a table to look through its rows, or search in it.",
      "Download that table as a CSV file, or all tables together in a ZIP.",
    ],
    examples: [
      {
        name: "Get a customer list out of an old database",
        input: "club-members.mdb from Access 2003",
        output: "Members.csv, ready to open in Excel or Google Sheets",
      },
      {
        name: "Look into a database on a Mac",
        input: "inventory.accdb sent by a colleague",
        output: "All tables on screen, and a ZIP with one CSV file per table",
      },
    ],
    faqs: [
      {
        question: "Can I open an Access file without Microsoft Access?",
        answer:
          "Yes. This tool reads the tables of databases from Access 97 up to the current version, on Windows, Mac, Linux, and phones. You can look at the data and save it, but not change the database itself.",
      },
      {
        question: "What is not included?",
        answer:
          "Only tables are read. Forms, reports, queries, macros and program code need Access. Linked tables show up by name, but their rows are in another file, often with a name that ends in _be.accdb. Open that file to see them.",
      },
      {
        question: "Can it open a database with a password?",
        answer:
          "Yes, if you know the password. Enter it when asked. It stays on your device. Passwords cannot be recovered or removed here. Older .mdb files often open without asking, because their password never encrypted the data.",
      },
      {
        question: "What happens to pictures and attachments?",
        answer:
          "Files in an attachment field can be saved together as a ZIP, and the CSV lists their names. Pictures and documents in older OLE object fields cannot be saved here. The CSV shows their size, so you can see where they are.",
      },
      {
        question: "Why is there an apostrophe in front of some cells?",
        answer:
          "Spreadsheets can run a cell as a formula if its text starts with an equals sign, or calls a function after a plus, minus or @ sign. The apostrophe stops that. Negative numbers, phone numbers and ordinary notes stay exactly as they are.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Open ACCDB and MDB Files Without Access - Free Viewer",
      description:
        "No Microsoft Access? Open .accdb and .mdb files in your browser, search the tables and save them as CSV for Excel. Free, and your data is never uploaded.",
    },
    status: "published",
  },
  {
    slug: "spss-sav-to-csv",
    name: "SPSS SAV to CSV Converter",
    shortDescription:
      "Convert SPSS .sav and .zsav files to CSV, with labels and a codebook.",
    longDescription:
      "Turn an SPSS data file into a CSV that opens in Excel, Google Sheets, R or Python, without SPSS. Choose whether answers appear as labels, such as Female, or as codes, such as 2. A separate codebook lists what every variable means. The data is never uploaded.",
    category: "documents",
    keywords: [
      "SAV to CSV",
      "SPSS to CSV",
      "open SAV file",
      "SPSS to Excel",
      "open SPSS file without SPSS",
    ],
    aliases: [
      "ZSAV to CSV",
      "SAV viewer",
      "SPSS file reader",
      "SAV to Excel",
      "SPSS codebook",
    ],
    icon: "sigma",
    relatedTools: [
      "access-database-opener",
      "csv-to-json-converter",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your survey or research data is converted on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "structured-data",
    usageSteps: [
      "Choose a .sav or .zsav file and check the preview.",
      "Pick labels if people will read the data, or codes if a program will.",
      "Download the data as CSV, and the codebook if you need the meaning of each variable.",
    ],
    examples: [
      {
        name: "Read survey results in Excel",
        input: "survey-2026.sav with codes 1 and 2 for yes and no",
        output: "survey-2026.csv with Yes and No written out",
      },
      {
        name: "Prepare data for R or Python",
        input: "A .zsav file from a research archive",
        output: "A CSV with codes, and a codebook that explains them",
      },
    ],
    faqs: [
      {
        question: "Should I choose labels or codes?",
        answer:
          "Choose labels to read the answers or to make charts in Excel. Choose codes to calculate or to import the data into a statistics program. With codes, download the codebook too, because a CSV has no room for the meaning of each number.",
      },
      {
        question: "What is the difference between .sav, .zsav, .por and .spv?",
        answer:
          "A .sav file holds the data and its labels. A .zsav file is the same, packed smaller. Both work here. A .por file is an older exchange format, and a .spv file holds finished tables and charts instead of data. Those two do not work here.",
      },
      {
        question: "What happens to missing values?",
        answer:
          "Empty answers become empty cells. Codes that the author marked as missing, such as 99 for no answer, are kept unless you choose to leave them blank. The codebook lists those codes for every variable.",
      },
      {
        question: "Why are some letters wrong?",
        answer:
          "Files from old SPSS versions often do not say which alphabet they use. The tool then assumes Western European and shows a list where you can pick another one, such as Cyrillic or Greek. The preview changes right away.",
      },
      {
        question: "How are dates written?",
        answer:
          "SPSS stores dates as seconds since 1582. The CSV gets normal dates, such as 2026-12-23, or 2026-12-23 14:30:00 with a time. Spreadsheets recognize both. Durations are written as hours, minutes and seconds.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "SAV to CSV - Convert SPSS Files Without SPSS",
      description:
        "Convert SPSS .sav and .zsav files to CSV in your browser. Keep value labels or codes, and get a codebook. Free, no SPSS needed, and nothing is uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
