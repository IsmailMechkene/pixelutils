import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Pictures made for HDR screens.
export const hdrTools = [
  {
    slug: "jxr-to-jpg",
    name: "JXR to JPG Converter",
    shortDescription:
      "Turn HDR screenshots (.jxr) into JPG, PNG or WebP that look right.",
    longDescription:
      "HDR screenshots from the Xbox Game Bar and from NVIDIA are saved as .jxr files, which most apps and websites refuse. The copy saved next to them often looks washed out. This tool reads the original HDR file and fits its brightness into a normal picture, with a preview and a brightness control. Older .wdp and .hdp photos work too.",
    category: "image",
    keywords: [
      "JXR to JPG",
      "JXR to PNG",
      "HDR screenshot washed out",
      "open JXR file",
      "convert HDR screenshot",
    ],
    aliases: [
      "JPEG XR converter",
      "HDR to SDR screenshot",
      "WDP to JPG",
      "HDP to JPG",
      "Xbox Game Bar HDR screenshot",
    ],
    icon: "sun-medium",
    relatedTools: [
      "image-compressor",
      "image-converter",
      "image-cropper",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your screenshots are converted on your device and are never uploaded.",
    browserProcessing: true,
    sensitive: false,
    inputType: "image",
    outputType: "image",
    usageSteps: [
      "Choose the .jxr file, not the PNG next to it. Game Bar screenshots are normally in Videos, in the Captures folder.",
      "Look at the preview. If it is too bright or too dark, move the Brightness slider.",
      "Pick JPG, PNG or WebP, convert, and download the picture.",
    ],
    examples: [
      {
        name: "Share a screenshot from an HDR game",
        input: "A .jxr file from the Xbox Game Bar with a bright sunset",
        output: "A JPG with normal colors and detail in the sky",
      },
      {
        name: "Open an old HD Photo",
        input: "Holiday.wdp, saved years ago on a Windows PC",
        output: "Holiday.jpg with the same brightness as the original",
      },
    ],
    faqs: [
      {
        question: "What is a .jxr file?",
        answer:
          "JXR stands for JPEG XR, a picture format from Microsoft. Unlike a normal JPG it can store very bright light and more colors, so Windows programs use it for HDR screenshots. Files ending in .wdp or .hdp are older versions of the same format.",
      },
      {
        question: "Why do my HDR screenshots look washed out or too bright?",
        answer:
          "With HDR switched on, Windows gives white a much higher number than a normal picture allows. Programs that ignore this cut the bright parts off or squeeze everything into grey. This tool looks for the white level used on your screen and scales the picture back from there.",
      },
      {
        question: "Does the JPG still have HDR?",
        answer:
          "No. A normal JPG cannot hold HDR brightness, so the sun or a lamp will not glow as it did on your screen. Windows, menus and normal colors keep their look, and brighter light is gently compressed. Keep the .jxr file if you want the HDR version later.",
      },
      {
        question: "Should I choose JPG, PNG or WebP?",
        answer:
          "JPG is small and works everywhere. PNG keeps text and sharp edges perfectly clean, but the file is much larger. WebP is small as well, but some older programs cannot open it, and Safari cannot create it.",
      },
      {
        question: "Can I convert several screenshots at once?",
        answer:
          "Yes, up to 30 at a time. Each one gets its own automatic brightness, and the slider makes all of them brighter or darker by the same amount. You can download them one by one or together as a ZIP.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "JXR to JPG Converter - Fix HDR Screenshots Free",
      description:
        "Convert .jxr HDR screenshots from Xbox Game Bar or NVIDIA to JPG, PNG or WebP without the washed-out look. Free, with a live preview, and never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
