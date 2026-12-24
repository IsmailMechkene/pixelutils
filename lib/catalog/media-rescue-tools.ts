import type { ToolDefinition } from "./types";

const date = "2026-12-23";

// Photos and videos that hide something or refuse to play.
export const mediaRescueTools = [
  {
    slug: "motion-photo-extractor",
    name: "Motion Photo Extractor",
    shortDescription:
      "Save the hidden video from Samsung and Pixel motion photos.",
    longDescription:
      "Motion photos from Samsung, Google Pixel and other Android phones hide a short video inside the photo file. This tool takes it out as an MP4 and also saves the photo without it. Nothing is compressed again, so both keep their quality. You can do many photos at once.",
    category: "image",
    keywords: [
      "motion photo to video",
      "motion photo extractor",
      "Samsung motion photo to MP4",
      "Pixel motion photo to MP4",
      "extract video from JPG",
    ],
    aliases: [
      "MVIMG file",
      ".MP.jpg to MP4",
      "remove video from motion photo",
      "motion photo splitter",
      "live photo from Android",
    ],
    icon: "circle-play",
    relatedTools: [
      "image-converter",
      "video-compressor",
      "image-metadata-viewer",
      "mp4-repair",
    ],
    featured: false,
    searchWeight: 84,
    privacyNote:
      "Your photos and videos are read on your device and are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "image",
    outputType: "video",
    usageSteps: [
      "Copy the original motion photos from your phone. Photos sent through a chat app have often lost their video.",
      "Choose one or more .jpg or .heic files here.",
      "Watch the video, then download it, the photo without it, or everything as a ZIP.",
    ],
    examples: [
      {
        name: "Keep the moment before the photo",
        input: "PXL_20240712_101500.MP.jpg from a Pixel phone",
        output: "PXL_20240712_101500.mp4 and a smaller photo without the video",
      },
    ],
    faqs: [
      {
        question: "Which phones does it work with?",
        answer:
          "It was tested with motion photos from Samsung Galaxy and Google Pixel phones, in JPG and HEIC. Other Android phones, and older files whose names start with MVIMG, work too if the photo contains a complete MP4.",
      },
      {
        question: "Does it work with Apple Live Photos?",
        answer:
          "No, because nothing is hidden in the .heic file. A Live Photo consists of two files, the photo and a separate .mov video with the same name. Export both from the Photos app or your computer, and you already have the video.",
      },
      {
        question: "Why does it say that there is no video?",
        answer:
          "Many apps and websites drop the video when a photo is sent, edited or uploaded. A normal photo has none either. Look for the original on the phone, in its cloud backup, or on the memory card.",
      },
      {
        question: "Is the photo changed?",
        answer:
          "The picture itself stays exactly the same and is not compressed again. Only the video and the notes that point to it are removed, so gallery apps no longer look for a video. Details such as date and location stay in the photo.",
      },
      {
        question: "The video does not play on my computer. Is it broken?",
        answer:
          "Probably not. Many phones record it in H.265, which some browsers and older PCs cannot show. VLC plays it for free, and the Video Compressor can make an H.264 version.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "Motion Photo to Video - Samsung & Pixel, Free",
      description:
        "Take the hidden MP4 out of Samsung and Google Pixel motion photos (.jpg, .heic) and save the photo without it. Many at once, free, never uploaded.",
    },
    status: "published",
  },
  {
    slug: "lrv-to-mp4",
    name: "LRV to MP4 Converter",
    shortDescription:
      "Open GoPro .lrv, Insta360 .insv and DJI .lrf files as MP4.",
    longDescription:
      "Action cameras save files that no player seems to know: .lrv, .lrf, .insv, .insp and .thm. Most of them are ordinary MP4 videos or JPG photos under another name. This tool checks what yours really is, gives you a copy with the right name at once, and tells you where the full recording is.",
    category: "video",
    keywords: [
      "LRV to MP4",
      "open LRV file",
      "GoPro LRV",
      "INSV to MP4",
      "LRF to MP4",
    ],
    aliases: [
      "LRV player",
      "Insta360 insv file",
      "DJI LRF file",
      "GoPro THM file",
      "insp to JPG",
    ],
    icon: "clapperboard",
    relatedTools: ["mp4-repair", "video-compressor", "dav-to-mp4"],
    featured: false,
    searchWeight: 83,
    privacyNote:
      "Your recording is checked on your device and is never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "video",
    outputType: "video",
    usageSteps: [
      "Copy the file from the memory card to your device and choose it here.",
      "Read what it is: a small preview, unstitched 360 video, or a thumbnail.",
      "Download the copy, which plays like any other MP4 or opens like any other JPG.",
    ],
    examples: [
      {
        name: "Watch a GoPro preview",
        input: "GL010123.LRV",
        output:
          "GL010123-preview.mp4, and the likely names of the full recording",
      },
    ],
    faqs: [
      {
        question: "What is an LRV file?",
        answer:
          "LRV stands for low resolution video. A GoPro or Insta360 camera saves it next to the real recording so that the phone app can show a preview quickly. DJI cameras do the same and call it .lrf.",
      },
      {
        question: "Can I just rename .lrv to .mp4?",
        answer:
          "Usually yes. The content already is MP4 video, so if you have many files, renaming them yourself is quickest. This tool also checks that the file is complete, and it removes the extra data that Insta360 cameras add behind the video.",
      },
      {
        question: "Where is the full-quality video?",
        answer:
          "On the same memory card, in a much larger file. For GL010123.LRV from a GoPro it is GX010123.MP4 or GH010123.MP4. For older GoPro and DJI files the name is the same, with .MP4 at the end.",
      },
      {
        question: "I lost the original. Can the LRV replace it?",
        answer:
          "Yes, in lower quality. It shows the same recording and often has sound, but with far fewer pixels, and no tool can bring back the missing detail. If the card has not been used since, try a data recovery program first.",
      },
      {
        question: "Why do I see two round pictures from my Insta360?",
        answer:
          "An .insv or .insp file holds what the two lenses saw, before the pictures are joined. This tool does not stitch them. For a normal or 360 view, open the original file in the free Insta360 app or Insta360 Studio.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "LRV to MP4 - Open GoPro, Insta360 & DJI Files",
      description:
        "Open .lrv, .lrf, .insv and .thm files from GoPro, Insta360 and DJI cameras as normal MP4 or JPG. No quality loss, free, and nothing is uploaded.",
    },
    status: "published",
  },
  {
    slug: "mp4-repair",
    name: "MP4 Repair",
    shortDescription:
      "Fix MP4 and MOV videos that do not play or have no moov atom.",
    longDescription:
      "Finds out why an .mp4 or .mov video does not play and saves what is still there. It repairs videos that were cut off, have empty stretches, or lost their index because the camera stopped while recording. You see how much was saved, and whether the sound was. The video is never uploaded.",
    category: "video",
    keywords: [
      "MP4 repair",
      "repair corrupted video",
      "moov atom not found",
      "fix MP4 file",
      "MOV repair",
    ],
    aliases: [
      "video repair",
      "corrupted MP4 fix",
      "GoPro video repair",
      "damaged video recovery",
      "video will not play",
    ],
    icon: "wrench",
    relatedTools: [
      "lrv-to-mp4",
      "video-compressor",
      "dav-to-mp4",
      "unknown-file-identifier",
    ],
    featured: false,
    searchWeight: 88,
    privacyNote:
      "Your videos are read and repaired on your device and are never uploaded.",
    browserProcessing: true,
    sensitive: true,
    inputType: "video",
    outputType: "video",
    usageSteps: [
      "Copy the damaged video to your computer and choose it. The tool tells you what is wrong with it.",
      "If the index is missing, add a second video that plays, made with the same camera and the same settings.",
      "Watch the repaired video to the end, download it, and keep the damaged file as well.",
    ],
    examples: [
      {
        name: "The battery died while recording",
        input: "A GoPro video with the error “moov atom not found”",
        output:
          "A playable MP4 with the pictures and sound up to the interruption",
      },
      {
        name: "A download that stopped",
        input: "An MP4 of which the last third is missing",
        output: "The first two thirds as a complete video",
      },
    ],
    faqs: [
      {
        question: "Which damage can it repair?",
        answer:
          "Videos whose end is missing, videos with empty stretches in between, wrong lengths inside the file, and a missing or cut index. It cannot restore pictures that were never saved or were overwritten, and it cannot repair a file that contains only zeros.",
      },
      {
        question: "Why do I need a second video?",
        answer:
          "Without its index, a file does not say how the pictures were encoded. A good video from the same camera with the same resolution, frame rate and format does. You can record a few seconds now. None of its pictures or sound end up in the result.",
      },
      {
        question: "Is the sound saved as well?",
        answer:
          "Yes when the index is intact. Without an index, the tool can find AAC sound in mono or stereo, which most phones and action cameras use, and simple uncompressed sound. If it is not sure, it leaves the sound out and tells you.",
      },
      {
        question: "Which formats work?",
        answer:
          "A cut MP4 or MOV can be repaired with any video format inside, as long as its index is there. Rebuilding a missing index works for H.264 and H.265, which nearly all phones, drones and action cameras record. Copy-protected videos are not supported.",
      },
      {
        question: "Is there a size limit?",
        answer:
          "Files up to 64 GB are accepted, because the video is read piece by piece. Use a computer for long recordings. The tool checks a new index with a decoder, for which your browser downloads about 10 MB once.",
      },
    ],
    publishedAt: date,
    updatedAt: date,
    seo: {
      title: "MP4 Repair - Fix Videos That Will Not Play, Free",
      description:
        "Repair MP4 and MOV videos that were cut off or show “moov atom not found”. See what was saved before you download. Free, and never uploaded.",
    },
    status: "published",
  },
] as const satisfies readonly ToolDefinition[];
