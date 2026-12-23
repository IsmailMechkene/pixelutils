/** A file taken out of an email or a document. */
export interface ExtractedFile {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
  readonly mimeType: string;
  readonly risky: boolean;
}

const riskyExtensions = new Set(
  "app bat cmd com cpl dll dmg exe hta iso jar js jse lnk msc msi msp pif ps1 reg scr url vb vbe vbs wsf wsh docm dotm pptm xlsm xltm".split(
    " ",
  ),
);

/** Removes paths, control characters, and text-direction tricks from names. */
export function sanitizeFilename(value: string): string {
  const leaf = value.split(/[\\/]/).pop() ?? "";
  const cleaned = leaf
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .replace(/[<>:"|?*]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (cleaned.length <= 180) return cleaned;
  const extension = /\.[^.]{1,12}$/.exec(cleaned)?.[0] ?? "";
  return cleaned.slice(0, 180 - extension.length) + extension;
}

export function isRiskyFilename(name: string): boolean {
  return riskyExtensions.has(name.split(".").pop()?.toLowerCase() ?? "");
}

/** Adds a number when the name is taken, and remembers the result. */
export function createUniqueName(name: string, used: Set<string>) {
  const extension = /\.[^.]+$/.exec(name)?.[0] ?? "";
  const stem = name.slice(0, name.length - extension.length);
  let candidate = name;
  for (let suffix = 2; used.has(candidate.toLowerCase()); suffix += 1) {
    candidate = `${stem} (${suffix})${extension}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
