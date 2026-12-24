import { readXml, type OlmArchive } from "./archive";
import { getAddresses, getText } from "./message";

interface PostalAddress {
  readonly street: string;
  readonly city: string;
  readonly state: string;
  readonly zip: string;
  readonly country: string;
}

type Place = "Business" | "Home" | "Other";

export interface Contact {
  readonly displayName: string;
  readonly title: string;
  readonly firstName: string;
  readonly middleName: string;
  readonly lastName: string;
  readonly suffix: string;
  readonly nickname: string;
  readonly company: string;
  readonly department: string;
  readonly jobTitle: string;
  readonly emails: readonly string[];
  readonly phones: {
    readonly business: string;
    readonly business2: string;
    readonly home: string;
    readonly home2: string;
    readonly mobile: string;
    readonly businessFax: string;
    readonly homeFax: string;
    readonly other: string;
    readonly pager: string;
    readonly main: string;
  };
  readonly addresses: Readonly<Record<Place, PostalAddress>>;
  /** YYYY-MM-DD */
  readonly birthday: string;
  readonly webPage: string;
  readonly notes: string;
}

/**
 * Birthdays are midnight on the Mac, written in UTC. East of Greenwich that
 * falls on the evening before.
 */
function parseDay(value: string) {
  const match = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.exec(value);
  const time = match ? Date.parse(`${match[0]}Z`) : Number.NaN;
  // Years such as 1604 stand for a birthday without a year.
  return time > Date.UTC(1801, 0) && time < Date.UTC(2200, 0)
    ? new Date(time + 11 * 3_600_000).toISOString().slice(0, 10)
    : "";
}

function readContact(xml: string): Contact {
  const read = (name: string) => getText(xml, `OPFContactCopy${name}`).trim();
  const emails = new Set<string>();
  for (const list of [
    "DefaultEmailAddress",
    "EmailAddressList",
    "EmailAddressList1",
    "EmailAddressList2",
  ]) {
    for (const { address } of getAddresses(xml, `OPFContactCopy${list}`)) {
      // Exchange also lists internal names that are no address.
      if (address.includes("@")) emails.add(address);
    }
    const plain = read(list);
    if (/^[^\s@]+@[^\s@]+$/.test(plain)) emails.add(plain);
  }
  const address = (place: Place): PostalAddress => ({
    street: read(`${place}StreetAddress`),
    city: read(`${place}City`),
    state: read(`${place}State`),
    zip: read(`${place}Zip`),
    country: read(`${place}Country`),
  });
  return {
    displayName: read("DisplayName"),
    title: read("Title"),
    firstName: read("FirstName"),
    middleName: read("MiddleName"),
    lastName: read("LastName"),
    suffix: read("SetNameSuffix"),
    nickname: read("NickName"),
    company: read("BusinessCompany"),
    department: read("BusinessDepartment"),
    jobTitle: read("BusinessTitle"),
    emails: [...emails],
    phones: {
      business: read("BusinessPhone"),
      business2: read("BusinessPhone2"),
      home: read("HomePhone"),
      home2: read("HomePhone2"),
      mobile: read("CellPhone"),
      businessFax: read("BusinessFax"),
      homeFax: read("HomeFax"),
      other: read("OtherPhone"),
      pager: read("Pager"),
      main: getText(xml, "OPFContactMainPhone").trim(),
    },
    addresses: {
      Business: address("Business"),
      Home: address("Home"),
      Other: address("Other"),
    },
    birthday: parseDay(read("Birthday")),
    webPage: read("BusinessHomePage") || read("HomeWebPage"),
    notes: read("NotesPlain"),
  };
}

export const getContactName = (contact: Contact) =>
  contact.displayName ||
  [contact.firstName, contact.middleName, contact.lastName]
    .filter(Boolean)
    .join(" ") ||
  contact.company ||
  contact.emails[0] ||
  "";

export function parseContacts(xml: string): Contact[] {
  const contacts: Contact[] = [];
  for (const { index } of xml.matchAll(/<contact[\s>]/g)) {
    const end = xml.indexOf("</contact>", index);
    const contact = readContact(xml.slice(index, end === -1 ? undefined : end));
    if (getContactName(contact)) contacts.push(contact);
  }
  return contacts;
}

export async function readContacts(archive: OlmArchive): Promise<Contact[]> {
  const contacts = new Map<string, Contact>();
  for (const entry of archive.contacts) {
    const xml = await readXml(archive, entry).catch(() => "");
    for (const contact of parseContacts(xml)) {
      // Archives that hold older archives repeat the same people.
      contacts.set(JSON.stringify(contact), contact);
    }
  }
  return [...contacts.values()].sort((a, b) =>
    getContactName(a).localeCompare(getContactName(b)),
  );
}

const encoder = new TextEncoder();

/** Breaks lines after 75 bytes, as the vCard standard asks. */
function foldLine(line: string) {
  let output = "";
  let bytes = 0;
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 74) {
      output += "\r\n ";
      bytes = 1;
    }
    output += character;
    bytes += size;
  }
  return `${output}\r\n`;
}

const escapeValue = (value: string) =>
  value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/[,;]/g, "\\$&")
    .replace(/[\u0000-\u001f\u007f]/g, " ");

const joinValues = (values: readonly string[]) =>
  values.map(escapeValue).join(";");

const addressTypes = {
  Business: "WORK",
  Home: "HOME",
  Other: "OTHER",
} as const;

export function createVcards(contacts: readonly Contact[]): string {
  return contacts
    .map((contact) => {
      const lines = ["BEGIN:VCARD", "VERSION:3.0"];
      const add = (name: string, ...values: string[]) => {
        if (values.some(Boolean)) lines.push(`${name}:${joinValues(values)}`);
      };
      const hasName = contact.firstName || contact.lastName;
      // The standard asks for both names, also when there is only a company.
      lines.push(
        `N:${joinValues([
          contact.lastName,
          hasName ? contact.firstName : getContactName(contact),
          contact.middleName,
          contact.title,
          contact.suffix,
        ])}`,
      );
      add("FN", getContactName(contact));
      add("NICKNAME", contact.nickname);
      add(
        "ORG",
        ...[contact.company, contact.department].slice(
          0,
          contact.department ? 2 : 1,
        ),
      );
      add("TITLE", contact.jobTitle);
      for (const email of contact.emails) add("EMAIL;TYPE=INTERNET", email);
      const { phones } = contact;
      add("TEL;TYPE=CELL", phones.mobile);
      add("TEL;TYPE=WORK,VOICE", phones.business);
      add("TEL;TYPE=WORK,VOICE", phones.business2);
      add("TEL;TYPE=HOME,VOICE", phones.home);
      add("TEL;TYPE=HOME,VOICE", phones.home2);
      add("TEL;TYPE=WORK,FAX", phones.businessFax);
      add("TEL;TYPE=HOME,FAX", phones.homeFax);
      add("TEL;TYPE=PAGER", phones.pager);
      add("TEL;TYPE=MAIN", phones.main);
      add("TEL;TYPE=VOICE", phones.other);
      for (const place of ["Business", "Home", "Other"] as const) {
        const { street, city, state, zip, country } = contact.addresses[place];
        if (street || city || state || zip || country) {
          add(
            `ADR;TYPE=${addressTypes[place]}`,
            "",
            "",
            street,
            city,
            state,
            zip,
            country,
          );
        }
      }
      add("BDAY", contact.birthday);
      add("URL", contact.webPage);
      add("NOTE", contact.notes);
      lines.push("END:VCARD");
      return lines.map(foldLine).join("");
    })
    .join("");
}

/** Column names that Outlook and Google Contacts both recognise. */
const columns: readonly (readonly [string, (contact: Contact) => string])[] = [
  ["Title", (contact) => contact.title],
  [
    "First Name",
    (contact) =>
      contact.firstName || (contact.lastName ? "" : getContactName(contact)),
  ],
  ["Middle Name", (contact) => contact.middleName],
  ["Last Name", (contact) => contact.lastName],
  ["Suffix", (contact) => contact.suffix],
  ["Nickname", (contact) => contact.nickname],
  ["Company", (contact) => contact.company],
  ["Department", (contact) => contact.department],
  ["Job Title", (contact) => contact.jobTitle],
  ["E-mail Address", (contact) => contact.emails[0] ?? ""],
  ["E-mail 2 Address", (contact) => contact.emails[1] ?? ""],
  ["E-mail 3 Address", (contact) => contact.emails[2] ?? ""],
  ["Mobile Phone", (contact) => contact.phones.mobile],
  ["Business Phone", (contact) => contact.phones.business],
  ["Business Phone 2", (contact) => contact.phones.business2],
  ["Home Phone", (contact) => contact.phones.home],
  ["Home Phone 2", (contact) => contact.phones.home2],
  ["Business Fax", (contact) => contact.phones.businessFax],
  ["Home Fax", (contact) => contact.phones.homeFax],
  ["Other Phone", (contact) => contact.phones.other],
  ["Primary Phone", (contact) => contact.phones.main],
  ["Pager", (contact) => contact.phones.pager],
  ...(["Business", "Home", "Other"] as const).flatMap(
    (place): (readonly [string, (contact: Contact) => string])[] => [
      [`${place} Street`, ({ addresses }) => addresses[place].street],
      [`${place} City`, ({ addresses }) => addresses[place].city],
      [`${place} State`, ({ addresses }) => addresses[place].state],
      [`${place} Postal Code`, ({ addresses }) => addresses[place].zip],
      [`${place} Country/Region`, ({ addresses }) => addresses[place].country],
    ],
  ),
  ["Birthday", (contact) => contact.birthday],
  ["Web Page", (contact) => contact.webPage],
  ["Notes", (contact) => contact.notes],
];

function formatCsvValue(value: string) {
  // A spreadsheet runs text that starts like a formula, so an apostrophe
  // turns it into plain text. Phone numbers with a plus stay as they are.
  const safe = /^[=@\t\r]|^[+-](?![\d\s()./-]*$)/.test(value)
    ? `'${value}`
    : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function createContactsCsv(contacts: readonly Contact[]): string {
  const rows = [
    columns.map(([name]) => name),
    ...contacts.map((contact) => columns.map(([, read]) => read(contact))),
  ];
  // The mark at the start makes Excel read accents correctly.
  return `\ufeff${rows.map((row) => row.map(formatCsvValue).join(",")).join("\r\n")}\r\n`;
}
