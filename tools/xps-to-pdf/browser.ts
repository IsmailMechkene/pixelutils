import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";

import { convertXps, type ConvertedXps } from "./logic";

interface HdPhotoDecoder {
  decode(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array | undefined>;
  close(): void;
}

/** The decoder is large, so it only loads for documents that need it. */
function createHdPhotoDecoder(): HdPhotoDecoder {
  let pending:
    Promise<import("../jxr-to-jpg/jxr-client").JxrClient> | undefined;
  let hasFailed = false;
  return {
    async decode(bytes) {
      if (hasFailed) return undefined;
      pending ??= import("../jxr-to-jpg/jxr-client").then(
        ({ JxrClient }) => new JxrClient(),
      );
      const client = await pending;
      try {
        await client.open(new File([bytes], "picture.jxr"));
        const { blob } = await client.convert({
          brightness: 0,
          mimeType: "image/png",
          quality: 0.92,
        });
        return new Uint8Array(await blob.arrayBuffer());
      } catch {
        // A closed client answers no more requests.
        hasFailed = client.closed;
        return undefined;
      }
    },
    close() {
      void pending?.then((client) => client.close());
    },
  };
}

export async function convertFile(
  file: File,
  isWanted: () => boolean,
  onProgress: (page: number, pageCount: number) => void,
): Promise<ConvertedXps | undefined> {
  const lib = await loadPdfLib();
  const decoder = createHdPhotoDecoder();
  let lastPause = performance.now();
  try {
    return await convertXps(file, {
      lib,
      parseXml: (text) => new DOMParser().parseFromString(text, "text/xml"),
      decodeHdPhoto: (bytes) => decoder.decode(bytes),
      onProgress,
      pause: async () => {
        if (performance.now() - lastPause > 40) {
          await new Promise<void>((resolve) => setTimeout(resolve));
          lastPause = performance.now();
        }
        return isWanted();
      },
    });
  } finally {
    decoder.close();
  }
}
