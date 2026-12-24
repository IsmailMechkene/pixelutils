import type { GuideDefinition } from "./types";

const shared = {
  byline: "PixelUtils editorial team",
  publishedAt: "2026-12-23",
  updatedAt: "2026-12-23",
} as const;

export const printPdfGuides: readonly GuideDefinition[] = [
  {
    ...shared,
    slug: "print-letter-or-a4-shipping-label-on-4x6",
    title: "How to print a Letter or A4 shipping label on a 4x6 printer",
    description:
      "Your label sits on a full page, but your thermal printer takes 4 x 6 inch labels. How to crop it, which print settings to use, and how to fix common problems.",
    summary:
      "Look for a 4 x 6 option first. If there is none, crop the label out of the page and print it at 100% on the right paper size.",
    category: "Printing guide",
    readingTime: "4 min read",
    primaryToolSlug: "shipping-label-cropper",
    relatedToolSlugs: ["split-pdf", "pdf-reorder-rotate-pages"],
    relatedGuideSlugs: ["print-a0-pattern-on-a4-or-letter"],
    sections: [
      {
        id: "why",
        heading: "Why the label comes out tiny",
        paragraphs: [
          "Many labels are made for people with an ordinary office printer. The label fills part of a Letter or A4 page, and the rest is empty or holds instructions.",
          "If the print settings fit the page to the paper, a label printer shrinks that whole page onto one label. The bar code can then become too small to scan.",
        ],
      },
      {
        id: "ask-first",
        heading: "Check for a smaller format first",
        paragraphs: [
          "Some shops and carriers can create the label in the right size. Before you print, look in your account for a setting such as label format, printer type, thermal or 4 x 6, and download the label again. That is the best source, because nothing has to be cropped.",
          "A return label that someone else sent you usually comes in one format, and you have to work with that.",
        ],
      },
      {
        id: "crop",
        heading: "Crop the label out of the page",
        paragraphs: [
          "The Shipping Label Cropper finds the label, turns it upright and saves a PDF in the size of your labels. Names and addresses stay on your device.",
        ],
        steps: [
          "Save the label as a PDF. Avoid screenshots, because they blur the bars.",
          "Choose it in the Shipping Label Cropper and check that the frame surrounds the whole label.",
          "Pick the size of your labels, for example 4 x 6 inch or 100 x 150 mm, and create the PDF.",
          "Read the part you cut off. Some returns need a slip inside the parcel.",
        ],
      },
      {
        id: "print-settings",
        heading: "Print it at the right size",
        paragraphs: [
          "In the print window, choose your label printer, set the paper size to the size of your labels and the scale to 100% or “Actual size”. If your size is missing, look for a way to add it in the settings of the printer driver.",
          "If the label comes out turned, change the direction in the print window. If it moves further with every label, run the calibration described in the manual of the printer so that it finds the gaps again.",
        ],
      },
      {
        id: "other-ways",
        heading: "Other ways",
        paragraphs: [
          "Adobe Reader can print a selection: use its snapshot tool, draw a frame around the label, and print the selected graphic. This can be enough for a single label, but you have to draw the frame again each time.",
          "You can also print the page on plain paper, cut the label out and stick it on the parcel. Do not put shiny tape over the bar code, because reflections can disturb the scanner.",
        ],
      },
    ],
  },
  {
    ...shared,
    slug: "print-a0-pattern-on-a4-or-letter",
    title: "How to print an A0 pattern or large PDF on A4 or Letter",
    description:
      "Print a sewing pattern, plan or poster from one large page on ordinary paper: true size, test square, overlap, taping, and what to do when the size is wrong.",
    summary:
      "Split the large page into sheets, check a test square before you print them all, and tape the sheets together row by row.",
    category: "Printing guide",
    readingTime: "5 min read",
    primaryToolSlug: "pdf-tile-printer",
    relatedToolSlugs: ["split-pdf", "images-to-pdf"],
    relatedGuideSlugs: ["print-letter-or-a4-shipping-label-on-4x6"],
    sections: [
      {
        id: "check-the-download",
        heading: "Look for a home version first",
        paragraphs: [
          "Sewing patterns often come with several files. Names such as “A4”, “Letter” or “print at home” usually mean that the pattern is already split. A file called “A0” or “copy shop” is usually one large page for a wide printer.",
          "To be sure, open the file in a PDF app and look at the page size in its properties. A0 measures 84.1 x 118.9 cm, or about 33.1 x 46.8 inches.",
        ],
      },
      {
        id: "split",
        heading: "Split the page into sheets",
        paragraphs: [
          "The PDF Tile Printer cuts the page into sheets that your printer can handle and shows how many you need. It can leave out sheets with nothing on them.",
        ],
        steps: [
          "Choose the large PDF and your paper size, and keep the original size.",
          "If the pattern lists its sizes as layers, switch off the ones you do not need.",
          "Keep a margin around each sheet. Make it wider if your printer cuts off edges.",
          "Create the PDF and print only its first page.",
        ],
      },
      {
        id: "test-square",
        heading: "Measure before you print everything",
        paragraphs: [
          "Measure the printed test square with a ruler. If a square that should be 5 cm wide measures 4.8 cm, a hem of 100 cm would come out 4 cm too short.",
          "If it is wrong, the print window scales the page. Choose 100%, “Actual size” or “None”, and switch off “Fit to page”. If a browser keeps changing the size, download the PDF and print it from a PDF app.",
        ],
      },
      {
        id: "tape",
        heading: "Cut and tape",
        paragraphs: [
          "Lay out all sheets by their names before you cut anything. Row A is at the top.",
          "Cut only along the cutting lines and leave the overlap on the neighbouring sheet, because it goes under the next one. Tape each row first and then join the rows. Check long lines with a ruler as you go, so that small errors do not add up.",
        ],
      },
      {
        id: "other-ways",
        heading: "Other ways",
        paragraphs: [
          "Adobe Reader and Acrobat have a Poster option in the print window. It splits a page over several sheets and can add an overlap, cut marks and labels. It is a good choice if you print from a computer that has the program.",
          "A copy shop with a wide printer can print the A0 file on one sheet. Ask for printing at 100% and tell them how large the test square must be. For a pattern that you will use often, this can be worth the price.",
        ],
      },
    ],
  },
  {
    ...shared,
    slug: "how-to-open-an-fdf-file",
    title: "How to open an FDF or XFDF file and get a filled PDF",
    description:
      "An FDF or XFDF file is not a PDF. It holds the answers from a form. Learn how to read them, put them back into the PDF, and what to do when the PDF is missing.",
    summary:
      "You need two files: the one with the answers and the PDF form they came from. Together they give the filled form.",
    category: "PDF guide",
    readingTime: "4 min read",
    primaryToolSlug: "fdf-to-pdf",
    relatedToolSlugs: ["please-wait-pdf-opener", "unknown-file-identifier"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "what-it-is",
        heading: "What the file is",
        paragraphs: [
          "FDF stands for Forms Data Format. When someone fills in a PDF form and exports or submits it, some programs send only the answers. That keeps the file small, but you need the form to see them in place.",
          "XFDF is the same idea written as XML. Both can also carry comments on a PDF instead of answers.",
        ],
      },
      {
        id: "find-the-pdf",
        heading: "Find the PDF it belongs to",
        paragraphs: [
          "Some of these files note the name of their PDF. The FDF and XFDF to PDF tool shows it as soon as you choose the file. You can also open the file in a text editor and look for a name that ends in .pdf.",
          "Search for that name in the same email, in your downloads or on the website of the office that made the form. Try to get the same version of the form, because another one may use other field names.",
        ],
      },
      {
        id: "merge",
        heading: "Put the answers into the form",
        paragraphs: [
          "Forms often hold personal details, so the tool works on your device and uploads nothing.",
        ],
        steps: [
          "Choose the .fdf or .xfdf file and the PDF form.",
          "Pick the fillable PDF to go on editing, or the flattened PDF to send or archive it.",
          "Create the PDF and read any notes about fields that were not found.",
          "Compare a few answers with the table before you send the form on.",
        ],
      },
      {
        id: "without-pdf",
        heading: "If you cannot get the PDF",
        paragraphs: [
          "The questions and the layout are usually not in the file, so the form cannot be rebuilt from it. You can read the field names and answers in the table and save them as CSV for a spreadsheet.",
          "It is often quicker to ask the sender for a filled PDF, or for a copy that was printed to PDF.",
        ],
      },
      {
        id: "other-ways",
        heading: "Other ways",
        paragraphs: [
          "Adobe Acrobat can import form data into an open PDF form. If you receive such files regularly, the free command line program PDFtk fills a form with one command, which is easy to repeat.",
          "If the PDF only shows “Please wait”, it is probably an Adobe LiveCycle form. Those use data in another format, often in files that end in .xml or .xdp.",
        ],
        codeExample: {
          label: "Fill a form with PDFtk",
          language: "bash",
          value: "pdftk form.pdf fill_form answers.fdf output filled.pdf",
        },
      },
    ],
  },
];
