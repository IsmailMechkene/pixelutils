import type { GuideDefinition } from "./types";

export const hdrGuides: readonly GuideDefinition[] = [
  {
    slug: "why-hdr-screenshots-look-washed-out",
    title: "Why HDR screenshots look washed out, and how to fix them",
    description:
      "HDR screenshots on Windows often come out pale, gray or far too bright. Learn why it happens, how to rescue the .jxr file, and how to avoid it next time.",
    summary:
      "The picture on your screen was fine. The brightness was lost when it was squeezed into a normal image file. If you still have the .jxr file, you can do that step again and get a better result.",
    category: "Image guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "jxr-to-jpg",
    relatedToolSlugs: ["image-compressor", "unknown-file-identifier"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "why",
        heading: "What goes wrong",
        paragraphs: [
          "A normal picture has a fixed top: white is the brightest thing it can show. An HDR screen goes much further, so that sunlight and lamps can be several times brighter than a white page.",
          "When HDR is on, Windows also raises ordinary white, often to two or three times the level that image files expect. You set this yourself with the SDR content brightness slider. A program that does not correct for it saves a picture in which white is far off the scale. Bright areas turn into blank white, or the whole image is pressed down until it looks grey.",
          "Nothing is wrong with your monitor or your graphics card, and editing the pale copy rarely helps much, because the bright details are already gone from it.",
        ],
      },
      {
        id: "find-the-original",
        heading: "Find the original HDR file",
        paragraphs: [
          "The Xbox Game Bar saves two files for each HDR screenshot: a .png for sharing and a .jxr with the full brightness. NVIDIA's screenshot tool can write .jxr files for HDR games too. The .jxr is the one worth converting.",
        ],
        steps: [
          "Open the Videos folder and then Captures. That is where the Game Bar normally saves. For NVIDIA, look in the folder shown in its recording settings.",
          "Sort by date and look for two files with nearly the same name.",
          "If you cannot see the endings, switch on File name extensions in the View menu of File Explorer.",
        ],
      },
      {
        id: "convert",
        heading: "Turn it into a normal picture",
        paragraphs: [
          "The JXR to JPG Converter reads the HDR file on your device. It looks for the level of white that your screen used, keeps everything up to that point as it was, and compresses the light above it. The preview shows the result before you save.",
          "Dark scenes and very bright ones are partly a matter of taste. If the automatic result is not what you remember, move the brightness slider and compare.",
          "You can also do this without our tool. On a Windows PC, try opening the .jxr file in Photos and saving it as JPG. Bright areas may be cut off there. Free programs such as HDR + WCG Image Viewer from the Microsoft Store show the file properly on an HDR screen.",
        ],
      },
      {
        id: "avoid",
        heading: "Avoid the problem next time",
        paragraphs: [
          "The surest way is to take the screenshot without HDR. For games that only look right in HDR, use the Game Bar so that you always have the .jxr file as well.",
        ],
        steps: [
          "Press Windows + Alt + B to switch HDR off, take the screenshot, and press the same keys to switch it on again.",
          "If you use the Snipping Tool on Windows 11, open its settings and try the option HDR screenshot color corrector. It helps on many PCs, but not on all.",
          "Use Windows + Alt + Print Screen for a Game Bar screenshot of a game.",
          "Keep the .jxr file. You can always make a new JPG from it, but never the other way round.",
        ],
      },
      {
        id: "limits",
        heading: "What a converted picture cannot do",
        paragraphs: [
          "A normal JPG has no room for HDR brightness. In the converted picture, the sun is white but it does not glow, and very strong colors become a little calmer. That is a limit of the format and not a mistake in the conversion.",
          "If you want others to see real HDR, send them the .jxr file and tell them that they need Windows and an HDR screen. Most websites and phones do not accept it.",
        ],
      },
    ],
  },
];
