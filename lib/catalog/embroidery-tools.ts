import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Stitch files for home and professional embroidery machines.
export const embroideryTools = [
  {
    slug: "embroidery-file-converter",
    name: "Embroidery File Viewer and Converter",
    shortDescription:
      "View PES, DST, JEF, VP3 and other stitch files, and convert them for your machine.",
    longDescription:
      "Open an embroidery design to see its colors, size, stitch count and thread order, and check whether it fits your hoop. Then save it as PES, DST, JEF or EXP for another machine. It reads PES, PEC, DST, JEF, EXP, VP3, HUS, XXX and SEW, and it can also save a picture and a list of the thread colors.",
    category: "image",
    keywords: [
      "embroidery file converter",
      "PES to DST",
      "DST to PES",
      "PES file viewer",
      "PES to JEF",
      "VP3 to PES",
    ],
    aliases: [
      "embroidery file viewer",
      "open DST file",
      "JEF to PES",
      "HUS to PES",
      "XXX to PES",
      "EXP file converter",
      "stitch file viewer",
    ],
    icon: "spool",
    relatedTools: [
      "image-converter",
      "images-to-pdf",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your design is read and converted on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: false,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "Choose the design file, for example one that ends in .pes, .dst or .vp3.",
      "Check the preview, the size and the thread order.",
      "Pick the format your machine reads and download the design. Sew it on scrap fabric first.",
    ],
    examples: [
      {
        name: "Use a Brother design on a Janome machine",
        input: "rose.pes, made for a 4 x 4 inch hoop",
        output: "rose.jef with the same stitches and the nearest Janome colors",
      },
      {
        name: "Get a design ready for an embroidery shop",
        input: "logo.vp3 from a Husqvarna Viking machine",
        output: "logo.dst and a text file with the thread colors in order",
      },
    ],
    faqs: [
      {
        question: "Which format does my machine need?",
        answer:
          "Brother and Baby Lock machines use PES, Janome and Elna use JEF, and Bernina and Melco use EXP. Most professional machines accept DST, and so do many home machines. The manual of your machine lists what it reads, and that is the best source.",
      },
      {
        question: "Why are the colors of my DST or EXP file wrong?",
        answer:
          "These two formats store only the places where the thread changes, not the colors. The preview uses made-up colors, and you can pick your own. When you save as DST or EXP, download the color list as well, so you know which thread comes next.",
      },
      {
        question: "Can I turn a photo or logo into an embroidery file?",
        answer:
          "No. A picture holds no stitches. Someone has to plan them in digitizing software, by hand or with its automatic tools. This converter only changes one stitch file into another.",
      },
      {
        question: "Can I resize the design or open an EMB file?",
        answer:
          "Neither. Making a stitch file larger or smaller changes how dense the stitches are, so that belongs in embroidery software. EMB and ART are working files that only their own software reads. Ask the designer for a stitch file, such as PES or DST.",
      },
      {
        question: "Is the converted design safe to sew?",
        answer:
          "Every new file is read again and compared with the original stitches before you can save it. Fabric, thread and machines still differ, so check the size on the machine's screen, sew a test on scrap fabric and stay close by. Your machine may also place cuts and stops a little differently.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Embroidery File Converter and Viewer - PES, DST, JEF, EXP",
      description:
        "Open PES, DST, JEF, EXP, VP3, HUS and XXX embroidery files. See colors, size and stitches, then convert them for your machine. Free, with no upload.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
