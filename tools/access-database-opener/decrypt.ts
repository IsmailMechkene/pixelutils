import {
  AccessDatabaseError,
  applyRc4,
  encodingKeyOffset,
  encryptionInfoOffset,
  getPageSize,
  toggleHeaderMask,
  viewOf,
} from "./jet";

type Bytes = Uint8Array<ArrayBuffer>;
type PageDecoder = (page: Bytes, pageKey: Bytes) => Promise<Bytes | void>;

const unsupported =
  "This database uses a kind of encryption that this tool does not support. Open it in Access and remove the password, or export the tables there.";

export function uint32Bytes(value: number): Bytes {
  const bytes = new Uint8Array(4);
  viewOf(bytes).setUint32(0, value, true);
  return bytes;
}

async function hash(algorithm: string, ...parts: readonly Uint8Array[]) {
  const input = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    input.set(part, offset);
    offset += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest(algorithm, input));
}

function fitLength(bytes: Uint8Array, length: number, pad = 0): Bytes {
  const result = new Uint8Array(length).fill(pad);
  result.set(bytes.subarray(0, length));
  return result;
}

function equalStart(a: Uint8Array, b: Uint8Array, length: number) {
  return length > 0 && a.subarray(0, length).every((byte, i) => byte === b[i]);
}

function importAesKey(key: Bytes) {
  return crypto.subtle.importKey("raw", key, "AES-CBC", false, [
    "encrypt",
    "decrypt",
  ]);
}

/**
 * AES-CBC without padding. Web Crypto insists on padding, so this adds an
 * encrypted block that decrypts to a full block of it.
 */
async function decryptCbc(key: CryptoKey, iv: Bytes, data: Bytes) {
  const padding = await crypto.subtle.encrypt(
    { name: "AES-CBC", iv: data.slice(-16) },
    key,
    new Uint8Array(0),
  );
  const input = new Uint8Array(data.length + 16);
  input.set(data);
  input.set(new Uint8Array(padding), data.length);
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-CBC", iv }, key, input),
  );
}

/** Undoing the chaining step of CBC gives AES-ECB, which Web Crypto lacks. */
async function decryptEcb(key: CryptoKey, data: Bytes) {
  const output = await decryptCbc(key, new Uint8Array(16), data);
  for (let index = 16; index < output.length; index += 1) {
    output[index] ^= data[index - 16];
  }
  return output;
}

function parseAttributes(xml: string, tag: string) {
  const source = new RegExp(`<(?:\\w+:)?${tag}\\s([^>]*)>`).exec(xml)?.[1];
  if (!source) throw new AccessDatabaseError(unsupported);
  const values = new Map(
    [...source.matchAll(/(\w+)="([^"]*)"/g)].map((match) => [
      match[1],
      match[2],
    ]),
  );
  const text = (name: string) => values.get(name) ?? "";
  if (
    text("cipherAlgorithm") !== "AES" ||
    text("cipherChaining") !== "ChainingModeCBC" ||
    !/^SHA(1|256|384|512)$/.test(text("hashAlgorithm"))
  ) {
    throw new AccessDatabaseError(unsupported);
  }
  return {
    algorithm: text("hashAlgorithm").replace("SHA", "SHA-"),
    keyLength: Number(text("keyBits")) / 8,
    number: (name: string) => Number(text(name)),
    bytes: (name: string): Bytes =>
      Uint8Array.from(atob(text(name)), (character) => character.charCodeAt(0)),
  };
}

const verifierInputBlock = Uint8Array.of(254, 167, 210, 118, 59, 75, 158, 121);
const verifierValueBlock = Uint8Array.of(215, 170, 15, 109, 48, 97, 52, 78);
const keyValueBlock = Uint8Array.of(20, 110, 11, 231, 171, 172, 208, 214);

/** Access 2010 and later: "agile" encryption, described by a piece of XML. */
async function createAgileDecoder(
  info: Uint8Array,
  password: Uint8Array,
): Promise<PageDecoder | undefined> {
  const xml = new TextDecoder().decode(info.subarray(8));
  const data = parseAttributes(xml, "keyData");
  const access = parseAttributes(xml, "encryptedKey");
  const spinCount = access.number("spinCount");
  if (!(spinCount >= 0 && spinCount <= 10_000_000)) {
    throw new AccessDatabaseError(unsupported);
  }
  const salt = access.bytes("saltValue");
  let spun = await hash(access.algorithm, salt, password);
  for (let index = 0; index < spinCount; index += 1) {
    spun = await hash(access.algorithm, uint32Bytes(index), spun);
  }
  const unlock = async (block: Bytes, name: string) => {
    const key = await hash(access.algorithm, spun, block);
    return decryptCbc(
      await importAesKey(fitLength(key, access.keyLength, 0x36)),
      fitLength(salt, 16, 0x36),
      access.bytes(name),
    );
  };
  const input = await unlock(verifierInputBlock, "encryptedVerifierHashInput");
  const value = await unlock(verifierValueBlock, "encryptedVerifierHashValue");
  const expected = await hash(access.algorithm, input);
  if (!equalStart(expected, value, expected.length)) return undefined;

  const key = await importAesKey(
    (await unlock(keyValueBlock, "encryptedKeyValue")).slice(0, data.keyLength),
  );
  const dataSalt = data.bytes("saltValue");
  return async (page, pageKey) => {
    const iv = await hash(data.algorithm, dataSalt, pageKey);
    return decryptCbc(key, fitLength(iv, 16, 0x36), page);
  };
}

/** Access 2007 and "legacy encryption": RC4, or AES without key stretching. */
async function createLegacyDecoder(
  info: Uint8Array,
  password: Uint8Array,
): Promise<PageDecoder | undefined> {
  const view = viewOf(info);
  const headerLength = view.getUint32(8, true);
  const flags = view.getUint32(12, true);
  const cipher = view.getUint32(20, true);
  const provider = new TextDecoder("utf-16le").decode(
    info.subarray(44, 12 + headerLength),
  );
  const isRc4 = cipher === 0x6801 || (cipher === 0 && !(flags & 0x20));
  const isAes = cipher === 0x660e || cipher === 0x6610;
  // The flag marks the standard Office variant, which stretches the key.
  if ((!isRc4 && !isAes) || flags & 0x20) {
    throw new AccessDatabaseError(unsupported);
  }
  const keyBits =
    view.getUint32(28, true) || (/ base /i.test(provider) ? 40 : 128);
  const verifier = 12 + headerLength + 4;
  const salt = info.slice(verifier, verifier + 16);
  const base = await hash("SHA-1", salt, password);

  const createKey = async (block: Uint8Array) => {
    const key = await hash("SHA-1", base, block);
    if (isRc4) {
      return fitLength(
        key.subarray(0, keyBits / 8),
        keyBits === 40 ? 16 : keyBits / 8,
      );
    }
    const inner = new Uint8Array(64).fill(0x36);
    const outer = new Uint8Array(64).fill(0x5c);
    key.forEach((byte, index) => {
      inner[index] ^= byte;
      outer[index] ^= byte;
    });
    const joined = new Uint8Array(40);
    joined.set(await hash("SHA-1", inner));
    joined.set(await hash("SHA-1", outer), 20);
    return joined.slice(0, keyBits / 8);
  };

  const checkKey = await createKey(uint32Bytes(0));
  let secret = info.slice(verifier + 16, verifier + 32);
  let digest = info.slice(verifier + 36, verifier + (isRc4 ? 56 : 68));
  if (isRc4) {
    const joined = info.slice(verifier + 16, verifier + 52);
    joined.set(digest, 16);
    applyRc4(checkKey, joined);
    secret = joined.slice(0, 16);
    digest = joined.slice(16);
  } else {
    const key = await importAesKey(checkKey);
    secret = await decryptEcb(key, secret);
    digest = await decryptEcb(key, digest);
  }
  if (!equalStart(await hash("SHA-1", secret), digest, 20)) return undefined;

  return async (page, pageKey) => {
    const key = await createKey(pageKey);
    if (isRc4) applyRc4(key, page);
    else return decryptEcb(await importAesKey(key), page);
  };
}

function createOfficeDecoder(bytes: Bytes, password: string) {
  const view = viewOf(bytes);
  const start = encryptionInfoOffset + 2;
  const info = bytes.slice(
    start,
    start + view.getUint16(encryptionInfoOffset, true),
  );
  const major = view.getUint16(start, true);
  const minor = view.getUint16(start + 2, true);
  const passwordBytes = new Uint8Array(Math.min(password.length, 255) * 2);
  for (let index = 0; index < passwordBytes.length / 2; index += 1) {
    viewOf(passwordBytes).setUint16(
      index * 2,
      password.charCodeAt(index),
      true,
    );
  }
  if (major === 4 && minor === 4)
    return createAgileDecoder(info, passwordBytes);
  if (minor === 2 && major >= 2 && major <= 4) {
    return createLegacyDecoder(info, passwordBytes);
  }
  throw new AccessDatabaseError(unsupported);
}

/**
 * Removes the encryption from our copy of the file. Older .mdb passwords do not
 * encrypt anything, so those files open without asking.
 */
export async function decryptDatabase(
  bytes: Bytes,
  password: string | undefined,
  onProgress?: (percent: number) => void,
) {
  const header = bytes.slice(0, 0x100);
  toggleHeaderMask(header);
  const key = header.slice(encodingKeyOffset, encodingKeyOffset + 4);
  if (key.every((byte) => byte === 0)) return;

  let decode: PageDecoder | undefined;
  if (bytes[0x14] <= 1) {
    decode = async (page, pageKey) => applyRc4(pageKey, page);
  } else {
    if (password === undefined) {
      throw new AccessDatabaseError(
        "This database is protected with a password. Enter it to open the file.",
        "password-needed",
      );
    }
    decode = await createOfficeDecoder(bytes, password);
    if (!decode) {
      throw new AccessDatabaseError(
        "This password is not right. Check capital letters and try again.",
        "password-wrong",
      );
    }
  }

  const pageSize = getPageSize(bytes);
  const pageCount = Math.floor(bytes.length / pageSize);
  const decodePage = async (index: number) => {
    const page = bytes.subarray(index * pageSize, (index + 1) * pageSize);
    const pageKey = uint32Bytes(index).map((byte, i) => byte ^ key[i]);
    const output = await decode(page as Bytes, pageKey);
    if (output) page.set(output);
  };
  for (let first = 1; first < pageCount; first += 256) {
    const count = Math.min(256, pageCount - first);
    await Promise.all(
      Array.from({ length: count }, (_, index) => decodePage(first + index)),
    );
    onProgress?.((first / pageCount) * 100);
    await new Promise((resolve) => setTimeout(resolve));
  }

  // The file is plain now, so clear the key that says otherwise.
  header.fill(0, encodingKeyOffset, encodingKeyOffset + 4);
  toggleHeaderMask(header);
  bytes.set(header);
}
