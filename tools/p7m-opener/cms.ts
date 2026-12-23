import {
  DerError,
  getBytes,
  getObjectId,
  getOctets,
  getText,
  getTime,
  readChildren,
  readNode,
  type DerNode,
} from "./der";

const objectIds = {
  signedData: "1.2.840.113549.1.7.2",
  timeStampedData: "1.2.840.113549.1.9.16.1.31",
  signingTime: "1.2.840.113549.1.9.5",
  commonName: "2.5.4.3",
  surname: "2.5.4.4",
  organization: "2.5.4.10",
  givenName: "2.5.4.42",
} as const;

const encryptedIds = new Set([
  "1.2.840.113549.1.7.3",
  "1.2.840.113549.1.7.4",
  "1.2.840.113549.1.7.6",
  "1.2.840.113549.1.9.16.1.23",
]);

/** Someone named in the signature. Nothing here has been verified. */
export interface Signer {
  readonly name: string;
  readonly organization?: string;
  readonly issuer?: string;
  readonly signedAt?: Date;
}

export interface CmsContent {
  readonly kind: "signed" | "encrypted" | "unsupported";
  /** Missing when the signature was sent apart from the document. */
  readonly content?: Uint8Array<ArrayBuffer>;
  readonly signers: readonly Signer[];
}

function toHex(node: DerNode) {
  return Array.from(getBytes(node), (value) =>
    value.toString(16).padStart(2, "0"),
  ).join("");
}

function readName(node: DerNode): ReadonlyMap<string, string> {
  const parts = new Map<string, string>();
  for (const set of readChildren(node)) {
    for (const attribute of readChildren(set)) {
      const [type, value] = readChildren(attribute);
      if (type && value) parts.set(getObjectId(type), getText(value));
    }
  }
  return parts;
}

function getDisplayName(name: ReadonlyMap<string, string>) {
  const person = [name.get(objectIds.givenName), name.get(objectIds.surname)]
    .filter(Boolean)
    .join(" ");
  return (
    person ||
    name.get(objectIds.commonName) ||
    name.get(objectIds.organization) ||
    ""
  );
}

interface Certificate {
  /** Issuer and serial number, which is how signers point to it. */
  readonly key: string;
  readonly subject: ReadonlyMap<string, string>;
  readonly issuer: ReadonlyMap<string, string>;
}

function readCertificate(node: DerNode): Certificate {
  const fields = readChildren(readChildren(node)[0]);
  if (fields[0]?.tag === 0xa0) fields.shift();
  const [serial, , issuer, , subject] = fields;
  if (!serial || !issuer || !subject) throw new DerError();
  return {
    key: `${toHex(issuer)}:${toHex(serial)}`,
    subject: readName(subject),
    issuer: readName(issuer),
  };
}

function readSigningTime(signer: readonly DerNode[]) {
  const attributes = signer.find((field) => field.tag === 0xa0);
  for (const attribute of attributes ? readChildren(attributes) : []) {
    const [type, values] = readChildren(attribute);
    if (type && values && getObjectId(type) === objectIds.signingTime) {
      const [time] = readChildren(values);
      return time ? getTime(time) : undefined;
    }
  }
  return undefined;
}

function readSigners(
  signerInfos: DerNode | undefined,
  certificates: readonly Certificate[],
): Signer[] {
  return (signerInfos ? readChildren(signerInfos) : []).map((info) => {
    const [, id, , ...rest] = readChildren(info);
    let certificate: Certificate | undefined;
    let issuer: ReadonlyMap<string, string> | undefined;
    if (id?.tag === 0x30) {
      const [issuerNode, serial] = readChildren(id);
      issuer = readName(issuerNode);
      const key = `${toHex(issuerNode)}:${toHex(serial)}`;
      certificate = certificates.find((item) => item.key === key);
    } else if (certificates.length === 1) {
      certificate = certificates[0];
    }
    const signedAt = readSigningTime(rest);
    const organization = certificate?.subject.get(objectIds.organization);
    const issuerNames = certificate?.issuer ?? issuer;
    const issuerName = issuerNames ? getDisplayName(issuerNames) : "";
    return {
      name: certificate ? getDisplayName(certificate.subject) : "",
      ...(organization ? { organization } : {}),
      ...(issuerName ? { issuer: issuerName } : {}),
      ...(signedAt ? { signedAt } : {}),
    };
  });
}

/** Signer details are extra. Unusual ones must not hide the document. */
function attempt<Value>(read: () => Value, fallback: Value): Value {
  try {
    return read();
  } catch {
    return fallback;
  }
}

/** Opens one layer of a CMS (PKCS #7) file. The signature is not checked. */
export function readCms(data: Uint8Array): CmsContent {
  const [typeNode, wrapper] = readChildren(readNode(data));
  if (!typeNode) throw new DerError();
  const type = getObjectId(typeNode);
  if (encryptedIds.has(type)) return { kind: "encrypted", signers: [] };

  if (type === objectIds.timeStampedData && wrapper) {
    const [timeStamped] = readChildren(wrapper);
    const content = (timeStamped ? readChildren(timeStamped) : []).find(
      (node) => (node.tag & 0xdf) === 0x04,
    );
    return {
      kind: "signed",
      signers: [],
      ...(content ? { content: getOctets(content) } : {}),
    };
  }
  if (type !== objectIds.signedData || !wrapper) {
    return { kind: "unsupported", signers: [] };
  }

  const [signedData] = readChildren(wrapper);
  if (!signedData) throw new DerError();
  const fields = readChildren(signedData);
  const encapsulated = fields[2];
  if (!encapsulated) throw new DerError();
  const [, explicit] = readChildren(encapsulated);
  const [content] = explicit ? readChildren(explicit) : [];

  const rest = fields.slice(3);
  const certificates = attempt(() => {
    const list = rest.find((node) => node.tag === 0xa0);
    return (list ? readChildren(list) : []).flatMap((node) => {
      const certificate = attempt(() => readCertificate(node), undefined);
      return certificate ? [certificate] : [];
    });
  }, []);
  const signerInfos = rest.find((node) => node.tag === 0x31);

  return {
    kind: "signed",
    signers: attempt(() => readSigners(signerInfos, certificates), []),
    // Old PKCS #7 files may hold something else than an octet string here.
    ...(content
      ? {
          content:
            (content.tag & 0xdf) === 0x04
              ? getOctets(content)
              : new Uint8Array(getBytes(content)),
        }
      : {}),
  };
}
