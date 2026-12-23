import { isWasmChunkManifest, joinWasmChunks } from "./wasm-chunks";

const wasmType = "application/wasm";

async function fetchAsset(path: string): Promise<Response> {
  const response = await fetch(path);
  if (!response.ok || !response.body) {
    throw new Error("The local FFmpeg runtime could not be loaded.");
  }
  return response;
}

/** Passes a stream through and reports how much of it has arrived. */
function countBytes(total: number, onPercent: (percent: number) => void) {
  let received = 0;
  let reported = 0;
  return new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      const percent = Math.min(99, Math.floor((received / total) * 100));
      if (percent > reported) onPercent((reported = percent));
      controller.enqueue(chunk);
    },
  });
}

/**
 * Fetches the video engine: compressed where the browser can unpack a stream,
 * otherwise as plain chunks (Safari before 16.4). The size is checked in both
 * cases. Reports whole percents and ends with 100.
 */
export async function downloadWasm(
  basePath: string,
  onPercent: (percent: number) => void,
): Promise<Blob> {
  const manifest: unknown = await (
    await fetchAsset(`${basePath}/ffmpeg-core.manifest.json`)
  ).json();
  if (!isWasmChunkManifest(manifest)) {
    throw new Error("The local FFmpeg runtime manifest is invalid.");
  }

  let wasm: Blob;
  if (typeof DecompressionStream === "function") {
    const response = await fetchAsset(`${basePath}/ffmpeg-core.wasm.gz`);
    const counted = response.body!.pipeThrough(
      countBytes(manifest.compressedByteLength, onPercent),
    );
    // A server that declares the compression makes the browser unpack it.
    const unpacked = response.headers.get("Content-Encoding")
      ? counted
      : counted.pipeThrough(new DecompressionStream("gzip"));
    const data = await new Response(unpacked).blob();
    if (data.size !== manifest.byteLength) {
      throw new Error("The local FFmpeg runtime could not be verified.");
    }
    wasm = new Blob([data], { type: wasmType });
  } else {
    const chunks = await Promise.all(
      Array.from({ length: manifest.parts }, async (_, index) => {
        const response = await fetchAsset(
          `${basePath}/ffmpeg-core.wasm.${index}`,
        );
        return new Uint8Array(await response.arrayBuffer());
      }),
    );
    wasm = new Blob([joinWasmChunks(chunks, manifest.byteLength)], {
      type: wasmType,
    });
  }
  onPercent(100);
  return wasm;
}
