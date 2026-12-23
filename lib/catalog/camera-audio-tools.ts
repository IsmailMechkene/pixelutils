import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Recordings that ordinary players refuse.
export const cameraAudioTools = [
  {
    slug: "qta-to-mp3",
    name: "QTA to MP3 Converter",
    shortDescription: "Turn iPhone .qta voice memos into MP3, M4A or WAV.",
    longDescription:
      "Newer iPhones save some voice memos as .qta files, which Windows PCs, Android phones and many apps cannot open. Choose one here to get an MP3, M4A or WAV that plays everywhere. Memos with several layers can be mixed or saved one layer at a time.",
    category: "video",
    keywords: [
      "QTA to MP3",
      "convert QTA",
      "QTA file",
      "iPhone voice memo to MP3",
      "QTA to M4A",
    ],
    aliases: [
      "QuickTime Audio converter",
      "QTA to WAV",
      "open QTA file",
      "voice memo converter",
      "M4A to MP3",
    ],
    icon: "file-audio",
    relatedTools: ["dav-to-mp4", "video-compressor", "unknown-file-identifier"],
    featured: false,
    searchWeight: 86,
    privacyNote:
      "Your recording is converted on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "file",
    outputType: "file",
    usageSteps: [
      "In Voice Memos, share the recording and save it to Files, or send it to your computer.",
      "Choose the .qta file here and pick a format. MP3 is right for most people.",
      "Convert it, listen to the result, and download it.",
    ],
    examples: [
      {
        name: "Send an interview to someone on Windows",
        input: "New Recording 5.qta from an iPhone",
        output: "New Recording 5.mp3, which plays on any device",
      },
    ],
    faqs: [
      {
        question: "What is a .qta file?",
        answer:
          "QTA stands for QuickTime Audio. It is an Apple container that can hold several sound tracks, for example a spatial and a standard version of a recording, or music and a voice recorded on top of it. An older .m4a memo holds only one.",
      },
      {
        question: "Can I just rename .qta to .m4a or .mp3?",
        answer:
          "Renaming to .mp3 never works, because the content stays the same. Renaming to .m4a may satisfy a few players, but others still refuse the file or ignore the extra layers. Converting it avoids that.",
      },
      {
        question: "Which format should I choose?",
        answer:
          "MP3 plays on almost everything. M4A keeps the original sound without any quality loss when the memo has a single layer. WAV is meant for editing programs and makes a much larger file.",
      },
      {
        question: "What happens to layers and spatial audio?",
        answer:
          "Layers are mixed together unless you pick just one. Spatial audio is stored in a format that only Apple devices read, so the converter uses the standard version saved next to it.",
      },
      {
        question: "Why is the first conversion slower?",
        answer:
          "Your browser first downloads the conversion engine, about 10 MB. After that, most memos take a few seconds. The recording itself stays on your device.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "QTA to MP3 - Convert iPhone Voice Memos Free",
      description:
        "Cannot open a .qta voice memo from an iPhone? Convert it to MP3, M4A or WAV in your browser, with all layers. Free, and your recording is never uploaded.",
    },
    status: "published",
  },
  {
    slug: "dav-to-mp4",
    name: "DAV to MP4 Converter",
    shortDescription:
      "Convert security camera video (.dav, .264, .h265) to MP4.",
    longDescription:
      "Security cameras and recorders often export .dav, .264 or .h265 files that normal players refuse. This tool puts the original picture into an MP4 without losing quality, so you can watch the footage, send it, or hand over a copy. The recording is never uploaded.",
    category: "video",
    keywords: [
      "DAV to MP4",
      "CCTV video converter",
      "convert DAV file",
      "264 to MP4",
      "h265 file to MP4",
    ],
    aliases: [
      "DAV player",
      "Dahua video converter",
      "Hikvision video converter",
      "security camera footage converter",
      "DVR file to MP4",
    ],
    icon: "cctv",
    relatedTools: ["video-compressor", "mkv-to-mp4", "qta-to-mp3"],
    featured: false,
    searchWeight: 87,
    privacyNote:
      "Your footage is converted on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "video",
    outputType: "video",
    usageSteps: [
      "Copy the recording from your camera or recorder to your device, then choose it here.",
      "Select Create MP4. The picture is copied as it is, so this is usually quick.",
      "Check the video, download it, and keep the original file as well.",
    ],
    examples: [
      {
        name: "Watch footage from a door camera",
        input: "A .dav file exported from a Dahua recorder",
        output: "An MP4 with the same picture that plays on a phone or PC",
      },
    ],
    faqs: [
      {
        question: "Which cameras and recorders does it work with?",
        answer:
          "It reads .dav files from Dahua recorders, which are also sold under names such as Amcrest and Lorex, Hikvision files that refuse to play as MP4, and bare H.264 or H.265 files from many other brands. Recorders with a private or encrypted format need their own program.",
      },
      {
        question: "Does converting reduce the quality?",
        answer:
          "Not normally. The picture is copied into the MP4 unchanged, and only the sound is saved again. It is encoded again only if the camera used a format that does not fit in MP4, or if you ask for a version for every device.",
      },
      {
        question: "Can I use the MP4 as evidence?",
        answer:
          "Use the MP4 for viewing and always keep the original file. Police, insurers and courts may ask for the untouched export, and they decide what they accept. The date and time are kept only if the camera draws them in the picture.",
      },
      {
        question: "Why does the video play too fast or too slow?",
        answer:
          "Files such as .264 and .h265 often store no speed, or a wrong one. Choose the frame rate set on your camera under Speed and convert again. Many cameras record 12, 15, 20 or 25 pictures a second.",
      },
      {
        question: "What can I do if the file is not recognised?",
        answer:
          "Export the recording again and look for a file type option such as MP4 or AVI, and switch off any export password. If there is no such option, use the player that the recorder often saves next to the footage.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "DAV to MP4 Converter - Free CCTV Video Converter",
      description:
        "Convert .dav, .264 and .h265 security camera footage to MP4 in your browser. Original picture quality, free, and your recording is never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
