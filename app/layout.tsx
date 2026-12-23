import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { Footer } from "@/components/layout/footer";
import { Header } from "@/components/layout/header";
import { Overlays } from "@/components/layout/overlays";
import { TabBar } from "@/components/layout/tab-bar";
import { getSiteUrl, siteConfig } from "@/lib/site";
import { publishedCategories, publishedTools } from "@/lib/catalog/registry";
import { staticPageSeo } from "@/lib/seo/static-pages";
import { assertValidSeoCatalog } from "@/lib/seo/validation";
import { brand } from "@/lib/ui/brand";

import "./globals.css";

// Inter Tight, SIL Open Font License 1.1 (see app/fonts/OFL.txt). Cut down to
// Latin text and the weights 400 to 600.
const grotesk = localFont({
  src: "./fonts/inter-tight-latin.woff2",
  weight: "400 600",
  display: "swap",
  variable: "--font-grotesk",
});

const themeScript = `(()=>{try{const key="pixelutils-theme";const stored=localStorage.getItem(key);const preference=stored==="light"||stored==="dark"||stored==="system"?stored:"system";const resolved=preference==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):preference;document.documentElement.dataset.theme=resolved;document.documentElement.style.colorScheme=resolved}catch{}})();`;

assertValidSeoCatalog(publishedTools, publishedCategories);

export const metadata: Metadata = {
  metadataBase: getSiteUrl(),
  title: {
    default: staticPageSeo.home.title,
    template: "%s | PixelUtils",
  },
  description: staticPageSeo.home.description,
  applicationName: siteConfig.name,
  alternates: { canonical: staticPageSeo.home.canonical },
  openGraph: {
    type: "website",
    siteName: siteConfig.name,
    title: staticPageSeo.home.title,
    description: staticPageSeo.home.description,
    url: staticPageSeo.home.canonical,
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "PixelUtils: free online tools for files, text and code",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    site: siteConfig.xHandle,
    title: staticPageSeo.home.title,
    description: staticPageSeo.home.description,
    images: ["/opengraph-image"],
  },
  icons: {
    icon: [{ url: "/icon.svg", sizes: "64x64", type: "image/svg+xml" }],
    shortcut: ["/icon.svg"],
    apple: [{ url: "/apple-icon", sizes: "180x180", type: "image/png" }],
  },
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  // Lets the tab bar use the space around the home indicator.
  viewportFit: "cover",
  // Android shortens the page for the keyboard, so nothing hides behind it.
  interactiveWidget: "resizes-content",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: brand.canvas },
    { media: "(prefers-color-scheme: dark)", color: brand.canvasDark },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html
      className={grotesk.variable}
      data-scroll-behavior="smooth"
      lang="en"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <a
          className="fixed top-4 left-4 z-(--layer-skip-link) -translate-y-24 rounded-full bg-accent px-5 py-3 text-base font-medium text-accent-ink transition-transform focus:translate-y-0"
          href="#main-content"
        >
          Skip to main content
        </a>
        <div className="app-shell flex min-h-dvh flex-col">
          <Header />
          <main className="flex-1" id="main-content">
            {children}
          </main>
          <Footer />
        </div>
        <TabBar />
        <Overlays />
      </body>
    </html>
  );
}
