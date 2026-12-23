import { gzipSync } from "node:zlib";

import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadWasm } from "./wasm-download";

const engine = Uint8Array.from({ length: 5000 }, (_, index) => index % 251);
const compressed = new Uint8Array(gzipSync(engine));
const manifest = {
  byteLength: engine.byteLength,
  parts: 2,
  compressedByteLength: compressed.byteLength,
};

function serve(overrides: Record<string, () => Response> = {}) {
  const files: Record<string, () => Response> = {
    "ffmpeg-core.manifest.json": () => Response.json(manifest),
    "ffmpeg-core.wasm.gz": () => new Response(compressed),
    "ffmpeg-core.wasm.0": () => new Response(engine.slice(0, 3000)),
    "ffmpeg-core.wasm.1": () => new Response(engine.slice(3000)),
    ...overrides,
  };
  const requested: string[] = [];
  vi.stubGlobal("fetch", async (path: string) => {
    const name = path.split("/").at(-1) ?? "";
    requested.push(name);
    return files[name]?.() ?? new Response("", { status: 404 });
  });
  return requested;
}

async function bytes(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

afterEach(() => vi.unstubAllGlobals());

describe("downloadWasm", () => {
  it("unpacks the compressed engine and reports progress up to 100", async () => {
    const requested = serve();
    const percents: number[] = [];
    const wasm = await downloadWasm("/engine", (value) => percents.push(value));

    expect(await bytes(wasm)).toEqual(engine);
    expect(wasm.type).toBe("application/wasm");
    expect(requested).toEqual([
      "ffmpeg-core.manifest.json",
      "ffmpeg-core.wasm.gz",
    ]);
    expect(percents.at(-1)).toBe(100);
    expect(percents).toEqual(percents.toSorted((a, b) => a - b));
  });

  it("does not unpack twice when the server declares the compression", async () => {
    serve({
      "ffmpeg-core.wasm.gz": () =>
        new Response(engine, { headers: { "Content-Encoding": "gzip" } }),
    });
    expect(await bytes(await downloadWasm("/engine", () => {}))).toEqual(
      engine,
    );
  });

  it("uses the plain chunks where streams cannot be decompressed", async () => {
    vi.stubGlobal("DecompressionStream", undefined);
    const requested = serve();
    expect(await bytes(await downloadWasm("/engine", () => {}))).toEqual(
      engine,
    );
    expect(requested).not.toContain("ffmpeg-core.wasm.gz");
  });

  it("rejects an engine of the wrong size and a missing file", async () => {
    serve({
      "ffmpeg-core.wasm.gz": () =>
        new Response(new Uint8Array(gzipSync(engine.slice(1)))),
    });
    await expect(downloadWasm("/engine", () => {})).rejects.toThrow("verified");
    serve({
      "ffmpeg-core.wasm.gz": () => new Response("", { status: 404 }),
    });
    await expect(downloadWasm("/engine", () => {})).rejects.toThrow("loaded");
  });
});
