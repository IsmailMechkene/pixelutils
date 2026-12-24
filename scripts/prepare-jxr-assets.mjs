import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import ts from "typescript";

// The decoder needs a worker with its own headers, because the pages of the
// site do not allow WebAssembly. See tools/jxr-to-jpg/worker-source.mjs.
const root = process.cwd();
const targetDirectory = join(
  root,
  "public",
  "wasm",
  "media",
  "jxr",
  "1.1.0-build.1",
);
const packageDirectory = join(
  root,
  "node_modules",
  "@kreijstal",
  "jxrlib-wasm",
);
const toolDirectory = join(root, "tools", "jxr-to-jpg");

/** The worker loads the same modules that the unit tests cover. */
async function transpile(name) {
  const source = await readFile(join(toolDirectory, `${name}.ts`), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  if (/^import /m.test(outputText)) {
    throw new Error(`tools/jxr-to-jpg/${name}.ts may only import types.`);
  }
  await writeFile(join(targetDirectory, `${name}.js`), outputText);
}

await rm(targetDirectory, { force: true, recursive: true });
await mkdir(targetDirectory, { recursive: true });
await Promise.all([
  cp(join(packageDirectory, "jxrlib.mjs"), join(targetDirectory, "jxrlib.js")),
  cp(
    join(packageDirectory, "jxrlib.wasm"),
    join(targetDirectory, "jxrlib.wasm"),
  ),
  cp(
    join(packageDirectory, "LICENSES", "jxrlib-LICENSE"),
    join(targetDirectory, "LICENSE.txt"),
  ),
  cp(
    join(toolDirectory, "worker-source.mjs"),
    join(targetDirectory, "worker.js"),
  ),
  transpile("container"),
  transpile("logic"),
]);
