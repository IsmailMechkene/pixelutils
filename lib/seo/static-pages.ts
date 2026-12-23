/**
 * Titles are written without the site name: the layout adds "| PixelUtils",
 * except on the home page, which uses its title as it stands.
 */
export const staticPageSeo = {
  home: {
    title: "Free Online PDF, Image, Text & Code Tools | PixelUtils",
    description:
      "Merge PDFs, compress images, format JSON, count words and more. Free online tools that run in your browser: no account, no upload, no watermark.",
    canonical: "/",
  },
  tools: {
    title: "All Free Online Tools by Category",
    description:
      "Browse every PixelUtils tool in one list: PDF, image, video, text, developer, color, date and calculator tools that work in your browser for free.",
    canonical: "/tools",
  },
  about: {
    title: "About Our Private Browser Tools",
    description:
      "PixelUtils makes small, free browser tools that do one job well without an account or an upload. Read how the tools work and how they are checked.",
    canonical: "/about",
  },
  contact: {
    title: "Contact and Feedback",
    description:
      "Tell PixelUtils about a problem with a tool, an unclear result or a tool you are missing. Here is what to include so it can be fixed quickly.",
    canonical: "/contact",
  },
  guides: {
    title: "How-To Guides for PDF, Image and Data Files",
    description:
      "Step-by-step guides for merging and splitting PDFs, shrinking images for email, removing photo metadata, converting CSV to JSON and more.",
    canonical: "/guides",
  },
  privacy: {
    title: "Privacy Policy",
    description:
      "What PixelUtils stores in your browser, what it never sends anywhere, and how it handles analytics and advertising. Your files stay on your device.",
    canonical: "/privacy",
  },
  terms: {
    title: "Terms of Use",
    description:
      "The terms for using the free PixelUtils browser tools: acceptable use, checking your results, availability and the limits of what is promised.",
    canonical: "/terms",
  },
} as const;
