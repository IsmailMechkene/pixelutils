import type { GuideDefinition } from "./types";

export const mediaRescueGuides: readonly GuideDefinition[] = [
  {
    slug: "get-video-out-of-motion-photo",
    title: "How to get the video out of a motion photo",
    description:
      "Save the clip inside a Samsung or Google Pixel motion photo as an MP4, on the phone or on a computer, and find out why the video sometimes disappears.",
    summary:
      "Your phone can often export the clip itself. On a computer, the photo file has to be split.",
    category: "Image guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "motion-photo-extractor",
    relatedToolSlugs: ["image-metadata-viewer", "video-compressor"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "what-is-inside",
        heading: "What a motion photo really is",
        paragraphs: [
          "When motion photos are switched on, an Android phone records a few seconds of video around the moment you press the button. It stores the picture and the video in one file that ends in .jpg or .heic.",
          "Your computer only shows the picture, because image programs stop reading where the picture ends. The video is still there, and it is why the file is larger than a normal photo.",
          "The name can give it away. Google Pixel phones write names such as PXL_20240712_101500.MP.jpg, and older ones started with MVIMG. Samsung phones use ordinary names, so look for the play symbol in the Gallery app.",
        ],
      },
      {
        id: "on-the-phone",
        heading: "Export it on the phone",
        paragraphs: [
          "For one or two photos, the phone is the quickest way. The names of the menus differ a little between versions.",
        ],
        steps: [
          "Samsung: open the photo in Gallery, tap View motion photo, and look for Export in the three-dot menu. Choose Video.",
          "Google Pixel: open the photo in Google Photos, swipe up or open the three-dot menu, tap Export and choose Video.",
          "The clip appears as a separate video in your gallery. The motion photo stays as it was.",
        ],
      },
      {
        id: "on-a-computer",
        heading: "Split the files on a computer",
        paragraphs: [
          "If the photos are already on a computer, or there are many of them, our Motion Photo Extractor finds the video inside each file and saves it as an MP4. It works in the browser and does not upload the photos. People who like the command line can do the same with the free program ExifTool.",
          "Use the original files, copied with a USB cable or downloaded from your cloud backup. The clip has the quality in which the phone recorded it. That is often lower than a normal video, and some phones record no sound.",
        ],
      },
      {
        id: "video-is-gone",
        heading: "When the video is gone",
        paragraphs: [
          "Chat apps, social networks and many editors save a new copy of the picture and leave the video out. If the file has about the size of your other photos, that is probably what happened. No program can bring the video back from such a copy, so look for the original on the phone or in the backup.",
          "A Google Takeout export may contain files that end in .MP next to the photos. These are the videos. Change the ending to .mp4 and they open normally.",
        ],
      },
      {
        id: "apple-live-photos",
        heading: "Apple Live Photos are different",
        paragraphs: [
          "An iPhone keeps a Live Photo as two files: the picture, and a .mov video with the same name. There is nothing to extract from the .heic file.",
          "On the iPhone, open the Live Photo, tap the three dots and choose Save as Video. On a Mac, select it in Photos and use File, Export, Export Unmodified Original. You then get both files.",
        ],
      },
    ],
  },
  {
    slug: "open-lrv-insv-lrf-files",
    title: "What LRV, LRF and INSV files are, and how to open them",
    description:
      "Find out what the .lrv, .lrf, .insv, .insp and .thm files on your camera's memory card contain, how to open them, and which ones you can delete.",
    summary:
      "Most of these files are normal videos under another name. The one you want is probably next to them.",
    category: "Video guide",
    readingTime: "4 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "lrv-to-mp4",
    relatedToolSlugs: ["mp4-repair", "video-compressor"],
    relatedGuideSlugs: [],
    sections: [
      {
        id: "what-they-are",
        heading: "What the endings mean",
        paragraphs: [
          "LRV stands for low resolution video. GoPro and Insta360 cameras record it along with the real video, so that the app on your phone can play a preview without loading the large file. DJI cameras do the same with the ending .lrf. All of these are MP4 videos inside.",
          "THM is the small still picture that a GoPro shows in its menu. It is a JPG.",
          "INSV is the full recording of an Insta360 camera, and INSP is a photo. They are also MP4 and JPG inside, but they show the round pictures of the two lenses, not a finished 360 view.",
        ],
      },
      {
        id: "find-the-original",
        heading: "Find the full recording first",
        paragraphs: [
          "Before you convert a preview, check that you are not looking at the wrong file. The full recording is in the same folder and many times larger.",
        ],
        steps: [
          "Newer GoPro: GL010123.LRV belongs to GX010123.MP4 or GH010123.MP4. The digits are the same.",
          "Older GoPro and DJI: the name is the same, and only the ending is .MP4.",
          "Insta360: the preview starts with LRV and the recording with VID. The date and time in the name are the same.",
        ],
      },
      {
        id: "open-them",
        heading: "Open the file",
        paragraphs: [
          "The free player VLC opens most of these files as they are. For other programs, change the ending: .lrv and .lrf become .mp4, and .thm becomes .jpg. Windows warns you that the file may become unusable. It does not, as you can always change the ending back.",
          "If Windows hides the endings, open File Explorer, choose View, Show, and switch on File name extensions. Our LRV to MP4 Converter does the renaming for you. It also checks that the video is complete and tells you what kind of file it is.",
        ],
      },
      {
        id: "insta360-files",
        heading: "Turn INSV files into a normal video",
        paragraphs: [
          "Renaming an .insv file lets you watch it, but you see two circles. To get a normal or a 360 video, the two pictures have to be joined, and only the maker's software knows the exact data of your lenses. Open the file in the Insta360 app or in Insta360 Studio, which are both free, and export it from there.",
          "Keep the original names. Some cameras split one recording into two .insv files, with _00_ and _10_ in the names, and the software looks for both in the same folder.",
        ],
      },
      {
        id: "can-i-delete-them",
        heading: "Can you delete them?",
        paragraphs: [
          "Once the full recordings are safely on your computer and in a backup, you no longer need the .lrv, .lrf and .thm files. Only the preview in the app becomes slower if you delete them from the card.",
          "Never delete .insv and .insp files, because they are the recording itself. And if a full recording turns out to be damaged or missing, a preview is much better than nothing: it shows the same scene in lower quality.",
        ],
      },
    ],
  },
  {
    slug: "fix-moov-atom-not-found",
    title: "How to fix “moov atom not found” and other broken MP4 files",
    description:
      "Why a camera or phone video suddenly does not play, what to do first so that nothing more is lost, and which ways there are to repair the MP4 file.",
    summary:
      "The pictures are often still in the file. What is missing is the list that tells a player where they are.",
    category: "Video guide",
    readingTime: "5 min read",
    byline: "PixelUtils editorial team",
    publishedAt: "2026-12-23",
    updatedAt: "2026-12-23",
    primaryToolSlug: "mp4-repair",
    relatedToolSlugs: ["lrv-to-mp4", "unknown-file-identifier"],
    relatedGuideSlugs: ["open-lrv-insv-lrf-files"],
    sections: [
      {
        id: "why-it-happens",
        heading: "Why the video does not play",
        paragraphs: [
          "An MP4 file has two important parts. One holds the pictures and the sound. The other, called moov atom, is an index that says where each picture starts and how long it is shown.",
          "Most cameras write the index only when you stop the recording. If the battery dies, the card is pulled out or the phone crashes, the index is never written. The pictures are there, but no player can find them, and programs report “moov atom not found”.",
          "Other files were fine once and lost a part later, for example when a download or a copy stopped before the end.",
        ],
      },
      {
        id: "do-this-first",
        heading: "Do this first",
        paragraphs: [
          "Do not record anything else on the memory card, and do not format it. Then try these steps, because a complete file is always better than a repaired one.",
        ],
        steps: [
          "Copy or download the video again, and compare the size of both files.",
          "Try the free player VLC. It copes with small errors that stop other programs.",
          "GoPro: put the card back into the same camera with a full battery and switch it on. If the camera notices the broken recording, it tries to repair it.",
          "Look for a small preview of the same recording. GoPro and Insta360 call it .lrv, DJI calls it .lrf.",
        ],
      },
      {
        id: "repair-the-file",
        heading: "Repair the file",
        paragraphs: [
          "Our MP4 Repair first tells you what is wrong. If only the end is missing, it corrects the index, and the part that you have plays again. You need nothing else for that.",
          "If the index is missing, it needs a second video that plays, recorded with the same camera, resolution, frame rate and format. A few seconds are enough, and you can record them now. The tool learns from it how the pictures are encoded, finds the pictures in your damaged file and writes a new index.",
          "The free program untrunc works in a similar way. It has to be installed, but it is worth a try if one of the two does not succeed.",
        ],
      },
      {
        id: "check-the-result",
        heading: "Check the result",
        paragraphs: [
          "Watch the repaired video to the end, and listen to it. When an index is rebuilt, the exact times of the pictures are lost, so the speed is taken from the second video. If picture and sound drift apart, that second video probably had other settings.",
          "Sound is harder to find than pictures. If it cannot be recognized with certainty, you get a silent video. Keep the damaged file until you are sure that you do not want to try anything else.",
        ],
      },
      {
        id: "beyond-repair",
        heading: "What no program can bring back",
        paragraphs: [
          "A file that has 0 bytes, or that contains only zeros, has no video left. This also happens when a card reports the right size but never stored the data. Stop using the card. If the video was on it before, a data recovery program such as PhotoRec may still find it.",
          "Pictures that were overwritten stay lost, and so do parts that were never downloaded. A repair also does not improve a video that plays but looks blurred or blocky, because it was recorded that way. For a recording that you cannot repeat, ask a data recovery company before you try more on the card itself.",
        ],
      },
    ],
  },
];
