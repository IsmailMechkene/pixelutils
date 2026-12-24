"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";

import type { ToolSlug } from "@/lib/catalog/registry";

export interface ToolWorkspaceProps {
  slug: string;
}

// Every entry spells out its own dynamic import, because that is what gives a
// tool its own script. The page then loads only the tool it shows. Add an entry
// in the same change that publishes the tool.
export const toolWorkspaces = {
  "access-database-opener": dynamic(
    () => import("./access-database-opener/workspace"),
  ),
  "spss-sav-to-csv": dynamic(() => import("./spss-sav-to-csv/workspace")),
  "wordperfect-opener": dynamic(() => import("./wordperfect-opener/workspace")),
  "medical-record-viewer": dynamic(
    () => import("./medical-record-viewer/workspace"),
  ),
  "google-timeline-viewer": dynamic(
    () => import("./google-timeline-viewer/workspace"),
  ),
  "shipping-label-cropper": dynamic(
    () => import("./shipping-label-cropper/workspace"),
  ),
  "pdf-tile-printer": dynamic(() => import("./pdf-tile-printer/workspace")),
  "fdf-to-pdf": dynamic(() => import("./fdf-to-pdf/workspace")),
  "jxr-to-jpg": dynamic(() => import("./jxr-to-jpg/workspace")),
  "motion-photo-extractor": dynamic(
    () => import("./motion-photo-extractor/workspace"),
  ),
  "lrv-to-mp4": dynamic(() => import("./lrv-to-mp4/workspace")),
  "mp4-repair": dynamic(() => import("./mp4-repair/workspace")),
  "embroidery-file-converter": dynamic(
    () => import("./embroidery-file-converter/workspace"),
  ),
  "olm-opener": dynamic(() => import("./olm-opener/workspace")),
  "word-excel-text-recovery": dynamic(
    () => import("./word-excel-text-recovery/workspace"),
  ),
  "xps-to-pdf": dynamic(() => import("./xps-to-pdf/workspace")),
  "emf-to-png": dynamic(() => import("./emf-to-png/workspace")),
  "qta-to-mp3": dynamic(() => import("./qta-to-mp3/workspace")),
  "dav-to-mp4": dynamic(() => import("./dav-to-mp4/workspace")),
  "p7m-opener": dynamic(() => import("./p7m-opener/workspace")),
  "please-wait-pdf-opener": dynamic(
    () => import("./please-wait-pdf-opener/workspace"),
  ),
  "pdf-portfolio-extractor": dynamic(
    () => import("./pdf-portfolio-extractor/workspace"),
  ),
  "unknown-file-identifier": dynamic(
    () => import("./unknown-file-identifier/workspace"),
  ),
  "winmail-dat-opener": dynamic(() => import("./winmail-dat-opener/workspace")),
  "video-compressor": dynamic(() => import("./video-compressor/workspace")),
  "mkv-to-mp4": dynamic(() => import("./mkv-to-mp4/workspace")),
  "merge-pdf": dynamic(() => import("./merge-pdf/workspace")),
  "split-pdf": dynamic(() => import("./split-pdf/workspace")),
  "pdf-reorder-rotate-pages": dynamic(
    () => import("./pdf-reorder-rotate/workspace"),
  ),
  "images-to-pdf": dynamic(() => import("./images-to-pdf/workspace")),
  "pdf-to-images": dynamic(() => import("./pdf-to-images/workspace")),
  "remove-image-metadata": dynamic(
    () => import("./image-metadata-remover/workspace"),
  ),
  "image-metadata-viewer": dynamic(
    () => import("./image-metadata-viewer/workspace"),
  ),
  "image-cropper": dynamic(() => import("./image-cropper/workspace")),
  "rotate-flip-image": dynamic(() => import("./rotate-flip-image/workspace")),
  "favicon-generator": dynamic(() => import("./favicon-generator/workspace")),
  "image-converter": dynamic(() => import("./image-converter/workspace")),
  "image-resizer": dynamic(() => import("./image-resizer/workspace")),
  "png-to-jpg": dynamic(() => import("./image-converter/workspace")),
  "jpg-to-png": dynamic(() => import("./image-converter/workspace")),
  "png-to-webp": dynamic(() => import("./image-converter/workspace")),
  "jpg-to-webp": dynamic(() => import("./image-converter/workspace")),
  "webp-to-png": dynamic(() => import("./image-converter/workspace")),
  "webp-to-jpg": dynamic(() => import("./image-converter/workspace")),
  "image-compressor": dynamic(() => import("./image-compressor/workspace")),
  "json-formatter": dynamic(() => import("./json-formatter/workspace")),
  "json-minifier": dynamic(() => import("./json-minifier/workspace")),
  "base64-encoder-decoder": dynamic(() => import("./base64/workspace")),
  "url-encoder-decoder": dynamic(() => import("./url-encoder/workspace")),
  "url-parser-query-editor": dynamic(
    () => import("./url-parser-query-editor/workspace"),
  ),
  "uuid-generator": dynamic(() => import("./uuid-generator/workspace")),
  "unix-timestamp-converter": dynamic(
    () => import("./unix-timestamp/workspace"),
  ),
  "word-character-counter": dynamic(() => import("./word-counter/workspace")),
  "text-case-converter": dynamic(
    () => import("./text-case-converter/workspace"),
  ),
  "duplicate-line-remover": dynamic(
    () => import("./duplicate-line-remover/workspace"),
  ),
  "password-generator": dynamic(() => import("./password-generator/workspace")),
  "html-escape-unescape": dynamic(() => import("./html-escape/workspace")),
  "html-formatter": dynamic(() => import("./html-formatter/workspace")),
  "markdown-previewer": dynamic(() => import("./markdown-previewer/workspace")),
  "lorem-ipsum-generator": dynamic(() => import("./lorem-ipsum/workspace")),
  "qr-code-generator": dynamic(() => import("./qr-code-generator/workspace")),
  "color-converter": dynamic(() => import("./color-converter/workspace")),
  "hash-generator": dynamic(() => import("./hash-generator/workspace")),
  "jwt-decoder": dynamic(() => import("./jwt-decoder/workspace")),
  "percentage-calculator": dynamic(
    () => import("./percentage-calculator/workspace"),
  ),
  "age-calculator": dynamic(() => import("./age-calculator/workspace")),
  "yaml-formatter-validator": dynamic(
    () => import("./yaml-formatter/workspace"),
  ),
  "xml-formatter-validator": dynamic(() => import("./xml-formatter/workspace")),
  "csv-to-json-converter": dynamic(() => import("./csv-to-json/workspace")),
  "text-cleaner": dynamic(() => import("./text-cleaner/workspace")),
  "slug-generator": dynamic(() => import("./slug-generator/workspace")),
  "color-contrast-checker": dynamic(
    () => import("./color-contrast-checker/workspace"),
  ),
  "discount-calculator": dynamic(
    () => import("./discount-calculator/workspace"),
  ),
  "date-difference-calculator": dynamic(
    () => import("./date-difference-calculator/workspace"),
  ),
} satisfies Record<ToolSlug, ComponentType<ToolWorkspaceProps>>;

export const toolWorkspaceSlugs = Object.freeze(
  Object.keys(toolWorkspaces) as ToolSlug[],
);
