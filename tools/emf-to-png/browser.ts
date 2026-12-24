import {
  renderDrawing,
  type DecodedPicture,
  type PictureLoader,
} from "./canvas";
import { isEncoded, type Drawing, type Picture } from "./drawing";
import type { OutputSize } from "./logic";
import { createSvg } from "./svg";

function createCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser gave no canvas.");
  return { canvas, context };
}

function decodeFile(
  bytes: Uint8Array<ArrayBuffer>,
  mimeType: string,
): Promise<DecodedPicture | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
    const image = new Image();
    const finish = (picture?: DecodedPicture) => {
      URL.revokeObjectURL(url);
      resolve(picture);
    };
    image.onload = () =>
      finish({
        source: image,
        width: image.naturalWidth,
        height: image.naturalHeight,
      });
    image.onerror = () => finish();
    image.src = url;
  });
}

const loader: PictureLoader = {
  fromRaster({ width, height, data }) {
    const { canvas, context } = createCanvas(width, height);
    context.putImageData(new ImageData(data, width, height), 0, 0);
    return { source: canvas, width, height };
  },
  fromFile: ({ bytes, mimeType }) => decodeFile(bytes, mimeType),
};

/** Lets the page react between two pieces of work. */
function pause() {
  return new Promise<void>((resolve) => setTimeout(resolve));
}

export interface FinishedPicture {
  readonly blob: Blob;
  readonly hasBrokenPicture: boolean;
}

/** Draws a PNG. Returns nothing when it is no longer wanted. */
export async function createPng(
  drawing: Drawing,
  size: OutputSize,
  background: string | undefined,
  isWanted: () => boolean,
): Promise<FinishedPicture | undefined> {
  const { canvas, context } = createCanvas(size.width, size.height);
  let lastPause = performance.now();
  const { finished, hasBrokenPicture } = await renderDrawing(context, drawing, {
    ...size,
    background,
    loader,
    pause: async () => {
      if (performance.now() - lastPause > 40) {
        await pause();
        lastPause = performance.now();
      }
      return isWanted();
    },
  });
  if (!finished || !isWanted()) return undefined;
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  // Safari keeps the memory of canvases until they are made small.
  canvas.width = 0;
  if (!blob) throw new Error("The browser could not save the picture.");
  return { blob, hasBrokenPicture };
}

/** Pictures inside an SVG as data addresses, so it needs no other files. */
async function linkPicture(picture: Picture) {
  const decoded = isEncoded(picture)
    ? await loader.fromFile(picture)
    : loader.fromRaster(picture);
  if (!decoded?.width || !decoded.height) return undefined;
  const { width, height, source } = decoded;
  const { canvas, context } = createCanvas(width, height);
  context.drawImage(source, 0, 0);
  const isPhoto = isEncoded(picture) && picture.mimeType === "image/jpeg";
  const url = canvas.toDataURL(isPhoto ? "image/jpeg" : "image/png", 0.92);
  canvas.width = 0;
  return { width, height, url };
}

export async function createSvgFile(drawing: Drawing, background?: string) {
  const text = await createSvg(drawing, linkPicture, background);
  return new Blob([text], { type: "image/svg+xml" });
}
