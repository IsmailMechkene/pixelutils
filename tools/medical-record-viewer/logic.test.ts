import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import {
  decodeXml,
  findProblem,
  getCell,
  getResults,
  getUsedColumns,
  readRecord,
  RecordError,
  recordToText,
  resultsToCsv,
} from "./logic";
import { narrativeToText, type NarrativeNode } from "./narrative";
import { formatTime } from "./xml";

const parse = (xml: string) =>
  new DOMParser().parseFromString(xml, "text/xml") as unknown as Document;

const header = `
  <title>Summary of  care</title>
  <effectiveTime value="20230512143000-0500"/>
  <recordTarget><patientRole>
    <addr use="HP"><streetAddressLine>1 Main St</streetAddressLine><city>Springfield</city></addr>
    <telecom value="tel:+1(555)555-0100"/><telecom value="mailto:x@example.org"/>
    <patient>
      <name><given>Zoë</given><given>M.</given><family>Example</family></name>
      <administrativeGenderCode code="F"/><birthTime value="19750501000000"/>
    </patient>
  </patientRole></recordTarget>
  <author><assignedAuthor>
    <assignedPerson><name>Dr. Test</name></assignedPerson>
    <representedOrganization><name>Test Clinic</name></representedOrganization>
  </assignedAuthor></author>`;

const wrap = (body: string, start = header) =>
  `<?xml version="1.0"?><ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${start}<component>${body}</component></ClinicalDocument>`;
const wrapSections = (...sections: string[]) =>
  wrap(
    `<structuredBody>${sections.map((section) => `<component><section>${section}</section></component>`).join("")}</structuredBody>`,
  );
const readSection = (section: string) =>
  readRecord(parse(wrapSections(section))).sections[0];
const readText = (text: string) =>
  readSection(`<title>T</title><text>${text}</text>`).narrative;

const glucose = `
  <title>Results</title>
  <entry><organizer classCode="BATTERY" moodCode="EVN">
    <code displayName="Metabolic panel"/>
    <component><observation classCode="OBS" moodCode="EVN">
      <code code="2345-7"><originalText><reference value="#g1"/></originalText></code>
      <statusCode code="completed"/><effectiveTime value="202305120815"/>
      <value xsi:type="PQ" value="105" unit="mg/dL"/>
      <interpretationCode code="H"/>
      <referenceRange><observationRange><value xsi:type="IVL_PQ"><low value="70" unit="mg/dL"/><high value="99" unit="mg/dL"/></value></observationRange></referenceRange>
    </observation></component>
  </organizer></entry>`;

describe("the head of a record", () => {
  it("reads the patient, dates and author", () => {
    const record = readRecord(parse(wrapSections("<title>A</title>")));
    expect(record).toMatchObject({
      title: "Summary of care",
      date: "12 May 2023",
      patientName: "Zoë M. Example",
    });
    expect(
      Object.fromEntries(
        record.facts.map(({ label, value }) => [label, value]),
      ),
    ).toEqual({
      Patient: "Zoë M. Example",
      "Date of birth": "1 May 1975",
      Sex: "Female",
      Address: "1 Main St, Springfield",
      Phone: "+1(555)555-0100",
      "Record created": "12 May 2023, 14:30",
      Author: "Dr. Test, Test Clinic",
    });
  });

  it("reads a record with a prefix on every element", () => {
    const xml = `<n:ClinicalDocument xmlns:n="urn:hl7-org:v3"><n:component><n:structuredBody><n:component><n:section><n:title>Notes</n:title><n:text>Fine</n:text></n:section></n:component></n:structuredBody></n:component></n:ClinicalDocument>`;
    expect(findProblem(xml)).toBeUndefined();
    expect(recordToText(readRecord(parse(xml)))).toContain(
      "Notes\n-----\nFine",
    );
  });

  it.each([
    ["2023", "2023"],
    ["202305", "May 2023"],
    ["20230512", "12 May 2023"],
    ["20230512000000", "12 May 2023"],
    ["202305120815+0000", "12 May 2023, 08:15"],
    ["", ""],
    ["unknown", ""],
  ])("formats the time %s", (value, expected) => {
    expect(formatTime(value)).toBe(expected);
  });
});

describe("the readable text", () => {
  it("keeps tables, lists and formatting", () => {
    const nodes = readText(`
      <table border="1">
        <colgroup><col width="5"/></colgroup>
        <thead><tr><th>Name</th><th colspan="2">Dose</th></tr></thead>
        <tbody><tr><td ID="m1"><content styleCode="Bold">Aspirin</content></td><td>1<br/>daily</td></tr></tbody>
      </table>
      <list listType="ordered"><caption>Plan</caption><item>Rest</item><item>Water</item></list>
      <paragraph>H<sub>2</sub>O</paragraph>`);
    const tags = nodes.map((node) =>
      typeof node === "string" ? node : node.tag,
    );
    expect(tags.filter((tag) => tag !== " ")).toEqual([
      "table",
      "paragraph",
      "ordered-list",
      "paragraph",
    ]);
    expect(narrativeToText(nodes).trim()).toBe(
      "Name\tDose\nAspirin\t1; daily\nPlan\n- Rest\n- Water\nH2O",
    );
  });

  it("drops everything that is not on the list", () => {
    const nodes = readText(
      `<paragraph onclick="alert(1)">Hi <script>alert(2)</script><a href="javascript:alert(3)">there</a> <iframe src="x">you</iframe></paragraph><linkHtml href="javascript:alert(4)">Leaflet</linkHtml> <linkHtml href="https://example.org/a">Site</linkHtml><img src="x" onerror="alert(5)"/>`,
    );
    const json = JSON.stringify(nodes);
    expect(json).not.toMatch(/alert|script|onclick|iframe|img/);
    expect(narrativeToText(nodes).trim()).toBe(
      "Hi there you\nLeaflet Site (https://example.org/a)",
    );
  });

  it("puts stray content of tables into cells", () => {
    const [table] = readText(
      "<table><tr><content>Loose</content><td>Cell</td></tr><tbody>text</tbody></table>",
    ) as Exclude<NarrativeNode, string>[];
    expect(table).toEqual({
      tag: "table",
      children: [
        {
          tag: "body",
          children: [
            {
              tag: "row",
              children: [
                { tag: "cell", children: ["Loose"] },
                { tag: "cell", children: ["Cell"] },
              ],
            },
          ],
        },
        {
          tag: "body",
          children: [
            {
              tag: "row",
              children: [{ tag: "cell", children: ["text"] }],
            },
          ],
        },
      ],
    });
  });

  it("keeps the line ends of plain notes", () => {
    expect(
      narrativeToText(
        readText("Seen today.\n  Feels well.\n\nPlan: rest"),
      ).trim(),
    ).toBe("Seen today.\nFeels well.\nPlan: rest");
  });

  it("survives very deep nesting", () => {
    const deep = `${"<content>".repeat(2000)}deep${"</content>".repeat(2000)}`;
    expect(narrativeToText(readText(deep))).toBe("deep");
  });

  it("reads sections inside sections", () => {
    const { sections } = readRecord(
      parse(
        wrapSections(
          "<title>Exam</title><component><section><title>Heart</title><text>Normal</text></section></component>",
        ),
      ),
    );
    expect(sections.map(({ title, level }) => [title, level])).toEqual([
      ["Exam", 1],
      ["Heart", 2],
    ]);
  });
});

describe("coded entries", () => {
  it("reads results with units, ranges and flags", () => {
    const section = readSection(glucose);
    expect(section.narrative).toEqual([]);
    expect(section.rows).toEqual([
      {
        group: "Metabolic panel",
        name: "2345-7",
        value: "105",
        unit: "mg/dL",
        range: "70 to 99 mg/dL",
        flag: "High",
        date: "12 May 2023, 08:15",
        status: "",
        details: "",
      },
    ]);
    expect(getUsedColumns(section.rows).map(({ key }) => key)).toEqual([
      "name",
      "value",
      "range",
      "flag",
      "date",
    ]);
    expect(getCell(section.rows[0], "value")).toBe("105 mg/dL");
  });

  it("finds names that are only in the readable text", () => {
    const section = readSection(
      glucose.replace(
        "</title>",
        '</title><text><content ID="g1">Glucose,  fasting</content></text>',
      ),
    );
    expect(section.rows[0].name).toBe("Glucose, fasting");
  });

  it("never hides that something was ruled out", () => {
    const { rows } = readSection(`<title>Allergies</title><entry><act>
      <code code="CONC"/><statusCode code="active"/>
      <entryRelationship typeCode="SUBJ"><observation negationInd="true">
        <code code="ASSERTION"/><statusCode code="completed"/>
        <effectiveTime><low value="2011"/></effectiveTime>
        <value xsi:type="CD" code="1" displayName="Drug allergy"/>
        <participant typeCode="CSM"><participantRole><playingEntity><code displayName="Penicillin"/></playingEntity></participantRole></participant>
        <entryRelationship typeCode="MFST" inversionInd="true"><observation><code code="ASSERTION"/><value xsi:type="CD" displayName="Hives"/></observation></entryRelationship>
      </observation></entryRelationship></act></entry>`);
    expect(rows).toMatchObject([
      {
        name: "Penicillin",
        value: "Drug allergy",
        date: "From 2011",
        status: "Recorded as not present or not done",
        details: "Reaction: Hives",
      },
    ]);
  });

  it("reads problems and medications", () => {
    const { sections } = readRecord(
      parse(
        wrapSections(
          `<title>Problems</title><entry><act><code code="CONC"/><entryRelationship typeCode="SUBJ"><observation><code code="64572001" displayName="Condition"/><statusCode code="completed"/><value xsi:type="CD" displayName="Asthma"/></observation></entryRelationship></act></entry>`,
          `<title>Medications</title><entry><substanceAdministration><statusCode code="active"/><effectiveTime xsi:type="IVL_TS"><low value="20120806"/><high value="20120813"/></effectiveTime><effectiveTime xsi:type="PIVL_TS"><period value="12" unit="h"/></effectiveTime><routeCode displayName="Oral"/><doseQuantity value="1"/><consumable><manufacturedProduct><manufacturedMaterial><code displayName="Atenolol 25 MG"/></manufacturedMaterial></manufacturedProduct></consumable></substanceAdministration></entry>`,
        ),
      ),
    );
    expect(sections[0].rows).toMatchObject([
      { name: "Asthma", value: "", status: "" },
    ]);
    expect(sections[1].rows).toMatchObject([
      {
        name: "Atenolol 25 MG",
        date: "6 August 2012 to 13 August 2012",
        status: "active",
        details: "Dose: 1; Route: Oral; Every 12 h",
      },
    ]);
  });

  it("exports results without formulas", () => {
    const record = readRecord(
      parse(
        wrapSections(
          glucose.replace(
            'displayName="Metabolic panel"',
            'displayName="=1+1, &quot;x&quot;"',
          ),
        ),
      ),
    );
    expect(getResults(record)).toHaveLength(1);
    expect(resultsToCsv(record)).toBe(
      '\ufeffSection,Group,Test,Value,Unit,Normal range,Flag,Date,Status\r\nResults,"\'=1+1, ""x""",2345-7,105,mg/dL,70 to 99 mg/dL,High,"12 May 2023, 08:15",\r\n',
    );
  });
});

describe("records around another document", () => {
  const body = (attributes: string, content: string) =>
    wrap(`<nonXMLBody><text ${attributes}>${content}</text></nonXMLBody>`);

  it("takes out a PDF", () => {
    const { file, sections } = readRecord(
      parse(
        body('mediaType="application/pdf" representation="B64"', "JVBE\nRi0x"),
      ),
    );
    expect(sections).toEqual([]);
    expect(file?.name).toBe("record-document.pdf");
    expect(new TextDecoder().decode(file?.data)).toBe("%PDF-1");
  });

  it("explains damaged and unknown content", () => {
    expect(() =>
      readRecord(
        parse(body('mediaType="application/pdf" representation="B64"', "%%%")),
      ),
    ).toThrow(/damaged/);
    expect(() =>
      readRecord(
        parse(
          body(
            'mediaType="application/x-msdownload" representation="B64"',
            "TVo=",
          ),
        ),
      ),
    ).toThrow(/application\/x-msdownload/);
  });
});

describe("files that are not records", () => {
  it.each([
    ["", /empty/],
    ["%PDF-1.7", /PDF/],
    ['{"resourceType":"Bundle"}', /FHIR/],
    ["[1]", /JSON/],
    ["<!DOCTYPE html><html></html>", /web page/],
    ["hello", /not an XML/],
    ['<?xml version="1.0"?><note/>', /not a health record/],
    ["<ContinuityOfCareRecord/>", /CCR/],
    ['<!DOCTYPE x [<!ENTITY a "b">]><ClinicalDocument/>', /abbreviations/],
  ])("explains %s", (text, message) => {
    expect(findProblem(text)).toMatch(message);
  });

  it("does not accept other XML or a record without content", () => {
    expect(() => readRecord(parse("<note/>"))).toThrow(RecordError);
    expect(() => readRecord(parse(wrap("<structuredBody/>")))).toThrow(
      /no sections/,
    );
  });

  it("follows the stated encoding", () => {
    const bytes = (text: string) =>
      Uint8Array.from(text, (character) => character.charCodeAt(0));
    expect(
      decodeXml(
        bytes('<?xml version="1.0" encoding="ISO-8859-1"?><a>\xe9</a>'),
      ),
    ).toContain("é");
    expect(decodeXml(new TextEncoder().encode("<a>é</a>"))).toBe("<a>é</a>");
    expect(decodeXml(bytes('<?xml encoding="utf-16"?><a/>'))).toContain("<a/>");
    expect(decodeXml(Uint8Array.from([0xff, 0xfe, 0x3c, 0, 0xe9, 0]))).toBe(
      "<é",
    );
  });
});
