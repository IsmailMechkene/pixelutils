// Decodes JPEG XR pictures and turns them into normal ones.
// scripts/prepare-jxr-assets.mjs copies this file to public/wasm/media/jxr/,
// where it gets the headers that allow WebAssembly, together with the decoder
// and plain JavaScript versions of container.ts and logic.ts.
import {
  maxPicturePixels,
  PictureError,
  readPictureHeader,
} from "./container.js";
import createDecoder from "./jxrlib.js";
import {
  createPicture,
  createPreview,
  createToneSettings,
  measureLight,
  nitsPerUnit,
  readPixelLayout,
  renderRows,
} from "./logic.js";

const infoWords = 16;
const outOfMemory = -101;
const unsupportedFormat = -106;
const rowsAtOnce = 256;

let compiled;
let current;

function compile() {
  compiled ??= fetch(new URL("jxrlib.wasm", import.meta.url), {
    credentials: "same-origin",
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      return WebAssembly.compile(await response.arrayBuffer());
    })
    .catch(() => {
      compiled = undefined;
      throw new PictureError("engine");
    });
  return compiled;
}

/**
 * Every picture gets a fresh decoder, because the memory of a WebAssembly
 * instance never shrinks. The pixels stay in that memory and are not copied.
 */
async function decode(data) {
  const wasm = await compile();
  const decoder = await new Promise((resolve, reject) => {
    createDecoder({
      instantiateWasm(imports, receive) {
        WebAssembly.instantiate(wasm, imports).then(receive, reject);
      },
      // The decoder comments on every tag that it does not know.
      print() {},
      printErr() {},
    }).then(resolve, reject);
  }).catch(() => {
    throw new PictureError("memory");
  });
  try {
    const input = decoder._malloc(data.length);
    const info = decoder._malloc(infoWords * 4);
    if (!input || !info) throw new PictureError("memory");
    decoder.HEAPU8.set(data, input);
    const pixels = decoder._jxr_decode(input, data.length, info) >>> 0;
    const words = decoder.HEAP32.slice(info >>> 2, (info >>> 2) + infoWords);
    decoder._free(input);
    if (!pixels) {
      throw new PictureError(
        words[0] === outOfMemory
          ? "memory"
          : words[0] === unsupportedFormat
            ? "unsupported"
            : "damaged",
      );
    }
    const layout = readPixelLayout(words);
    // The compressed data has its own size, and the header may lie about it.
    if (layout.width * layout.height > maxPicturePixels) {
      throw new PictureError("too-many-pixels");
    }
    return {
      layout,
      bytes: decoder.HEAPU8.subarray(
        pixels,
        pixels + layout.stride * layout.height,
      ),
    };
  } catch (error) {
    // A crash inside the decoder means that the file is broken.
    throw error instanceof PictureError ? error : new PictureError("damaged");
  }
}

async function open({ file }) {
  current = undefined;
  let data;
  try {
    data = new Uint8Array(await file.arrayBuffer());
  } catch {
    throw new PictureError("memory");
  }
  const header = readPictureHeader(data);
  const { layout, bytes } = await decode(data);
  const picture = createPicture(layout, bytes, header);
  if (!picture) throw new PictureError("unsupported");
  const light = measureLight(picture);
  current = { picture, light };
  return {
    width: picture.width,
    height: picture.height,
    peakNits: picture.linear ? light.peak * nitsPerUnit : undefined,
  };
}

function preview({ maxSide, brightness, opaque }) {
  const { picture, light } = current;
  current.preview ??= createPreview(picture, light.peak, maxSide);
  const { width, height } = current.preview;
  const data = new Uint8ClampedArray(width * height * 4);
  renderRows(
    current.preview,
    createToneSettings(light, brightness),
    0,
    height,
    opaque,
    data,
  );
  return { width, height, data };
}

async function convert({ brightness, mimeType, quality }) {
  const { picture, light } = current;
  const { width, height } = picture;
  const tone = createToneSettings(light, brightness);
  // Safari before 16.4 cannot draw in a worker, so the page saves the picture.
  if (typeof OffscreenCanvas === "undefined") {
    let data;
    try {
      data = new Uint8ClampedArray(width * height * 4);
    } catch {
      throw new PictureError("memory");
    }
    renderRows(picture, tone, 0, height, mimeType === "image/jpeg", data);
    return { width, height, data };
  }
  let blob;
  try {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    for (let row = 0; row < height; row += rowsAtOnce) {
      const rows = Math.min(rowsAtOnce, height - row);
      const strip = new ImageData(width, rows);
      renderRows(
        picture,
        tone,
        row,
        rows,
        mimeType === "image/jpeg",
        strip.data,
      );
      context.putImageData(strip, 0, row);
    }
    blob = await canvas.convertToBlob({ type: mimeType, quality });
  } catch {
    throw new PictureError("memory");
  }
  // Browsers answer with a PNG when they cannot write the format.
  if (blob.type !== mimeType) throw new PictureError("encode");
  return { blob };
}

const actions = { open, preview, convert };

// One request at a time: a picture must not change while it is being read.
let queue = Promise.resolve();

addEventListener("message", ({ data: request }) => {
  queue = queue.then(async () => {
    try {
      const result = await actions[request.action](request);
      postMessage(
        { id: request.id, result },
        result.data ? [result.data.buffer] : [],
      );
    } catch (error) {
      postMessage({
        id: request.id,
        problem: error instanceof PictureError ? error.problem : "damaged",
        foundType: error.foundType,
      });
    }
  });
});
