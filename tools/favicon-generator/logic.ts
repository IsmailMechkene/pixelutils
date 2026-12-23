export const faviconPngSizes = [16, 32, 48, 180, 192, 512] as const;

export type FaviconPngSize = (typeof faviconPngSizes)[number];

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

export function getFaviconPngName(size: FaviconPngSize) {
  if (size === 180) return "apple-touch-icon.png";
  if (size === 192) return "android-chrome-192x192.png";
  if (size === 512) return "android-chrome-512x512.png";
  return `favicon-${size}x${size}.png`;
}

export function createIco(
  images: readonly { readonly size: 16 | 32 | 48; readonly data: Uint8Array }[],
) {
  const headerBytes = 6 + images.length * 16;
  const output = new Uint8Array(
    headerBytes + images.reduce((total, image) => total + image.data.length, 0),
  );
  const view = new DataView(output.buffer);
  writeUint16(view, 0, 0);
  writeUint16(view, 2, 1);
  writeUint16(view, 4, images.length);
  let dataOffset = headerBytes;
  images.forEach((image, index) => {
    const entryOffset = 6 + index * 16;
    output[entryOffset] = image.size;
    output[entryOffset + 1] = image.size;
    output[entryOffset + 2] = 0;
    output[entryOffset + 3] = 0;
    writeUint16(view, entryOffset + 4, 1);
    writeUint16(view, entryOffset + 6, 32);
    writeUint32(view, entryOffset + 8, image.data.length);
    writeUint32(view, entryOffset + 12, dataOffset);
    output.set(image.data, dataOffset);
    dataOffset += image.data.length;
  });
  return output;
}

export function createWebManifest(siteName: string) {
  const name = siteName.trim() || "Website";
  return `${JSON.stringify(
    {
      name,
      short_name: name.slice(0, 48),
      icons: [
        {
          src: "/android-chrome-192x192.png",
          sizes: "192x192",
          type: "image/png",
        },
        {
          src: "/android-chrome-512x512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ],
    },
    null,
    2,
  )}\n`;
}

export function createInstallSnippet() {
  return `<!-- Place these files in your site root. -->
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
`;
}
