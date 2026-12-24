import type { GuideDefinition } from "./types";

export const embroideryGuides: readonly GuideDefinition[] = [
  {
    slug: "embroidery-machine-does-not-show-design",
    title: "Embroidery machine does not show your design? What to check",
    description:
      "Your machine shows an empty USB stick or refuses a design? Check the format, the hoop size and the stick, and find out how to get a file that it can sew.",
    summary:
      "Most of the time, the design is fine. It is in a format made for another brand, too large for the hoop, or in a folder that the machine does not look in. You can check all three in a few minutes.",
    category: "Embroidery guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "embroidery-file-converter",
    relatedToolSlugs: ["unknown-file-identifier", "image-converter"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "why",
        heading: "Why the machine hides a design",
        paragraphs: [
          "Embroidery machines do not say much when they dislike a file. Many leave it out of the list, so the USB stick looks empty although your computer shows the design.",
          "There are three common reasons. Each brand grew up with its own file format, and a machine shows only the ones it knows. A design larger than the biggest hoop may be left out or refused, even by a fraction of a millimeter. And shops often sell designs as a ZIP file, which has to be unpacked on a computer first.",
        ],
      },
      {
        id: "check",
        heading: "Find the reason",
        paragraphs: [
          "Go through these points in order. The first ones are the most common.",
        ],
        steps: [
          "Look at the ending of the file. If it is .zip, unpack it and look inside. Designs often come in several formats, so the right one may already be there.",
          "Compare the ending with the list in your machine's manual. PES is for Brother and Baby Lock, JEF for Janome and Elna, VP3 for newer Husqvarna Viking and Pfaff machines, and EXP for Bernina. DST works on most professional machines and on many home machines.",
          "Check the size of the design against the sewing field of your hoop. The field is smaller than the frame. A hoop sold as 4 x 4 inches usually sews 100 x 100 mm, which is a little less than 4 inches.",
          "Copy the design to the top level of the stick, outside any folder, unless your manual asks for a certain folder. Use a short name with plain letters and numbers.",
          "Try a small, older USB stick that is formatted as FAT32. Many machines do not read large ones.",
        ],
      },
      {
        id: "get-the-right-file",
        heading: "Get the format your machine reads",
        paragraphs: [
          "Ask the shop or the designer first if you can. Many offer all common formats at no extra cost, and a file made for your machine is always the best choice.",
          "If that is not possible, convert the design. Our Embroidery File Viewer and Converter shows the design and its size, and saves it as PES, DST, JEF or EXP. The stitches stay the same.",
          "Ink/Stitch, a free extension for the drawing program Inkscape, opens and saves many formats too, including VP3. It takes more time to learn, but it can also edit designs. The software that came with your machine may be able to do the same.",
          "Renaming a file from .dst to .pes does not help. The content stays the same, and the machine will still refuse it.",
        ],
      },
      {
        id: "first-test",
        heading: "Test before you use the good fabric",
        paragraphs: [
          "Formats describe thread cuts, stops and colors in different ways. That is why a converted design can behave a little differently on the machine, even when each stitch is in the right place.",
        ],
        steps: [
          "Compare the size on the machine's screen with the size you expect.",
          "Follow the designer's color list and not the colors on the screen. DST and EXP store no colors at all, and other formats may show only the nearest thread of the machine's own brand.",
          "Sew the design once on scrap fabric of the same kind, with the same stabilizer.",
          "Stay with the machine, and stop it if the thread bunches up or the needle hits something.",
        ],
      },
      {
        id: "limits",
        heading: "What converting cannot fix",
        paragraphs: [
          "A design that is too large needs more than a new format. A small change in size, up to about 10 percent, often works on the machine itself. Anything beyond that needs embroidery software that works out the stitches again, or a smaller version from the designer.",
          "Files that end in .emb or .art are working files from digitizing software. Machines cannot sew them, and converters cannot read them. Ask the person who sent it to export a stitch file. A JPG or PNG is only a picture, so it has to be digitized first.",
          "If a design sews badly in its original format too, with gaps or very thick areas, then the design itself is the problem. Converting keeps those faults.",
        ],
      },
    ],
  },
];
