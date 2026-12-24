import { createStoredZip, type BinaryFile } from "@/lib/file-tools/zip";

import {
  decodeXml,
  getRelationsPath,
  readRelations,
  type OfficePackage,
} from "./package";

const maxRepairedBytes = 300 * 1024 * 1024;

/**
 * Packs the file again when only its wrapping was damaged. Every part has to be
 * unchanged, and every part that another one asks for has to be there, so that
 * Office opens the copy without complaints.
 */
export async function repairPackage(
  source: OfficePackage,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const files = new Map<string, BinaryFile>();
  let total = 0;
  for (const name of source.names) {
    const part = await source.read(name);
    // Empty parts cannot be told from lost ones.
    if (!part?.intact) return undefined;
    total += part.data.length;
    if (total > maxRepairedBytes) return undefined;
    files.set(name, part);
  }

  const types = files.get("[Content_Types].xml");
  if (!types || !files.has("_rels/.rels")) return undefined;
  for (const [name, { data }] of files) {
    if (/\.rels$/.test(name)) {
      const part = name.replace(/_rels\/([^/]*)\.rels$/, "$1");
      for (const target of readRelations(decodeXml(data), part).values()) {
        if (target && !files.has(target)) return undefined;
      }
    } else if (/\.xml$/.test(name)) {
      const xml = decodeXml(data);
      const relations = readRelations(
        decodeXml(files.get(getRelationsPath(name))?.data ?? new Uint8Array()),
        name,
      );
      for (const [, id] of xml.matchAll(/\sr:[a-z]+="([^"]+)"/gi)) {
        if (!relations.has(id)) return undefined;
      }
    }
  }
  // Some programs expect the list of types first.
  return createStoredZip([
    types,
    ...[...files.values()].filter((file) => file !== types),
  ]);
}
