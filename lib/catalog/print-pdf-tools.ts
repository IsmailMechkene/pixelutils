import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// PDFs that need another shape before they can be printed or sent.
export const printPdfTools = [
  {
    slug: "shipping-label-cropper",
    name: "Shipping Label Cropper",
    shortDescription: "Turn Letter or A4 label PDFs into 4 x 6 labels.",
    longDescription:
      "Many shops and carriers put a shipping label on a full Letter or A4 page, which a thermal label printer cannot use. This tool finds the label, cuts it out, turns it upright and saves it as a 4 x 6 inch, 100 x 150 mm or A6 PDF. Bar codes keep their original sharpness.",
    category: "pdf",
    keywords: [
      "shipping label cropper",
      "crop label to 4x6",
      "8.5x11 label to 4x6",
      "A4 label to 4x6",
      "thermal printer label PDF",
    ],
    aliases: [
      "label cropper",
      "convert shipping label to 4x6",
      "return label to thermal printer",
      "A6 shipping label",
      "100x150 label",
    ],
    icon: "package",
    relatedTools: [
      "pdf-tile-printer",
      "split-pdf",
      "merge-pdf",
      "pdf-reorder-rotate-pages",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Labels show names and addresses. They are cropped on your device and never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose one or more label PDFs. The tool looks for the label on every page.",
      "Check the frame. Drag it or use the sliders if it is not right, and pick your label size.",
      "Create the labels, then print them at 100% on paper set to the same size.",
    ],
    examples: [
      {
        name: "Print a return label on a thermal printer",
        input: "A Letter page with a sideways label and instructions below it",
        output: "A 4 x 6 inch PDF that holds only the label, turned upright",
      },
      {
        name: "Prepare a batch",
        input: "Ten A4 pages with two labels on each page",
        output: "One PDF with 20 label pages",
      },
    ],
    faqs: [
      {
        question: "Will the bar code still scan?",
        answer:
          "The label is not turned into a picture, so bars and text stay as sharp as in the original. Size matters more: if the label prints much smaller than the original, scan one with your phone before you print the rest.",
      },
      {
        question: "Which printer settings should I use?",
        answer:
          "Choose your label size as the paper size and 100% or “Actual size” as the scale. Settings such as “Fit to page” can shrink the label or move it. If the label comes out cut off, check the paper size in the printer driver first.",
      },
      {
        question: "What if the tool finds the wrong area?",
        answer:
          "Drag the frame or its corners, or use the sliders. If all your pages look alike, use the same area on all pages. Check every page before you print, because invoices and packing slips can look like labels too.",
      },
      {
        question: "May I crop a shipping label?",
        answer:
          "Cropping only removes the empty paper and the instructions around it. Keep the whole label with every bar code, and follow the instructions that came with it. Some returns also need a slip inside the parcel, which is often on the part you cut off.",
      },
      {
        question: "Can I crop several labels at once?",
        answer:
          "Yes. Choose up to 50 PDFs with 300 pages in total. You get one PDF with a label on each page, so you can print them all in one go.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Shipping Label Cropper - Letter or A4 to 4x6 PDF",
      description:
        "Crop shipping labels from Letter or A4 PDFs to 4 x 6 inch, 100 x 150 mm or A6 for thermal printers. Finds the label for you. Free and never uploaded.",
    },
    status: "published",
  },
  {
    slug: "pdf-tile-printer",
    name: "PDF Tile Printer",
    shortDescription: "Print a large PDF on several sheets to tape together.",
    longDescription:
      "Split a sewing pattern, plan or poster into A4, Letter, A3 or Tabloid sheets at its true size, or enlarge it to the width you want. Every sheet gets a name, cutting lines and an overlap for tape. A first page shows the plan and two squares to check that your printer keeps the size.",
    category: "pdf",
    keywords: [
      "PDF tile printer",
      "print large PDF on multiple pages",
      "A0 pattern to A4",
      "print sewing pattern at home",
      "poster on multiple sheets",
    ],
    aliases: [
      "split A0 PDF into A4",
      "copy shop pattern to Letter",
      "tiled printing",
      "poster printer",
      "large format PDF to A4",
    ],
    icon: "layout-grid",
    relatedTools: [
      "split-pdf",
      "images-to-pdf",
      "pdf-reorder-rotate-pages",
      "shipping-label-cropper",
    ],
    featured: false,
    searchWeight: 85,
    privacyNote: "Your file is split on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: false,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose a PDF, or a PNG or JPG for a poster. You see at once how many sheets it needs.",
      "Pick your paper and keep the true size, or set a width or a number of sheets.",
      "Print the first page at 100% and measure its squares. If they are right, print the rest.",
    ],
    examples: [
      {
        name: "Sew from a copy shop file",
        input: "A pattern on one A0 page",
        output: "A4 sheets at 100%, named A1, A2, B1 and so on",
      },
      {
        name: "Make a wall poster",
        input: "A photo, three Letter sheets wide",
        output: "Sheets with an overlap for tape",
      },
    ],
    faqs: [
      {
        question: "How do I make sure the size is right?",
        answer:
          "Print the first page and measure the squares: one is 5 x 5 cm, the other 2 x 2 inches. If they are smaller, your printer settings scale the page. Choose 100%, “Actual size” or “None” under scaling and try again before you print the rest.",
      },
      {
        question: "How do I put the sheets together?",
        answer:
          "The letter is the row and the number is the position in it. Cut along the cutting lines, lay each sheet over the overlap of its neighbour, and tape it. Finish each row first, then join the rows.",
      },
      {
        question: "Can I print only my size of a sewing pattern?",
        answer:
          "If the designer saved the sizes as layers, the tool lists them and you can switch off the ones you do not need. If there is no list, the sizes cannot be separated.",
      },
      {
        question: "Why does a normal A4 page need several sheets?",
        answer:
          "Most printers cannot print to the edge of the paper. At true size, a page as large as the sheet no longer fits inside the margins, so its edges move to further sheets. Print such a page as it is.",
      },
      {
        question: "Do lines and text stay sharp?",
        answer:
          "Yes. A PDF with drawn lines and text stays that way at any size. Photos and scans only have the detail they were saved with, so they look softer the more you enlarge them.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "PDF Tile Printer - Print Large PDFs on A4 or Letter",
      description:
        "Split a large PDF, sewing pattern or poster into A4, Letter, A3 or Tabloid sheets at true size, with overlap and cutting lines. Free and never uploaded.",
    },
    status: "published",
  },
  {
    slug: "fdf-to-pdf",
    name: "FDF and XFDF to PDF",
    shortDescription: "Put .fdf or .xfdf form answers back into the PDF.",
    longDescription:
      "An .fdf or .xfdf file holds only the answers from a PDF form, not the form itself. Add the PDF it belongs to and you get the form with its answers filled in, either still editable or flattened. Without the PDF, you can read the answers as a table or save them as CSV.",
    category: "pdf",
    keywords: [
      "FDF to PDF",
      "XFDF to PDF",
      "open FDF file",
      "merge FDF with PDF",
      "FDF to CSV",
    ],
    aliases: [
      "FDF viewer",
      "XFDF viewer",
      "import form data into PDF",
      "convert FDF file",
      "fill PDF form from FDF",
    ],
    icon: "text-cursor-input",
    relatedTools: [
      "please-wait-pdf-opener",
      "unknown-file-identifier",
      "merge-pdf",
      "csv-to-json-converter",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your form and its answers are read on your device and never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the .fdf or .xfdf file. You see its answers and, if it says so, the name of its PDF.",
      "Add the PDF form. It can be the empty form or an older filled copy.",
      "Choose a fillable or flattened PDF, create it, and check the answers.",
    ],
    examples: [
      {
        name: "Open an application sent as FDF",
        input: "application.fdf and the empty application.pdf",
        output: "The application form with its answers in place",
      },
      {
        name: "Collect answers in a spreadsheet",
        input: "survey.xfdf without its PDF",
        output: "A CSV file with field names and values",
      },
    ],
    faqs: [
      {
        question: "Can I convert an FDF to PDF without the original PDF?",
        answer:
          "Not as the finished form, because the file holds only field names and answers, not the questions or the layout. You can still read the answers here and save them as CSV. If the file names its PDF, you see that name and can ask the sender for it.",
      },
      {
        question: "Why are some fields reported as not found?",
        answer:
          "The PDF has no field with that name. It may be a newer or older version of the form. Look for the exact version that was filled in, or copy the few missing answers by hand from the table.",
      },
      {
        question: "What does flattened mean?",
        answer:
          "The answers become part of the page and the fields disappear, so nobody changes an answer by accident. Choose the fillable PDF if you still want to edit it.",
      },
      {
        question: "Does it work with signed or Adobe-only forms?",
        answer:
          "A signed form can be filled in, but its signature is no longer valid in the new copy, so keep the original. Forms that only show “Please wait” in other apps use another Adobe format and cannot be filled in from an FDF here.",
      },
      {
        question: "Are totals calculated?",
        answer:
          "No. The tool fills in what the file contains and does not run the scripts of the form. Totals that were exported with the answers are kept, but check them before you send the form on.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "FDF to PDF - Merge FDF or XFDF Data Into a PDF Form",
      description:
        "Open .fdf and .xfdf files: fill their answers into the original PDF form, flatten it, or save the data as CSV. Free, and your files are never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
