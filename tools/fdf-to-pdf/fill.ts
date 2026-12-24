import type {
  PDFAcroChoice,
  PDFAcroField,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFHexString,
  PDFName,
  PDFObject,
  PDFOptionList,
  PDFTextField,
  PDFWidgetAnnotation,
} from "pdf-lib";

import { findAppearance } from "@/tools/shipping-label-cropper/pdf-pages";

import { decodeName, type FormValue } from "./logic";

type PdfLib = typeof import("pdf-lib");

export type FillProblem = "no-form" | "adobe-form" | "no-match";

export class FillError extends Error {
  constructor(readonly problem: FillProblem) {
    super(problem);
    this.name = "FillError";
  }
}

/** What to draw when the standard fonts lack a letter. Sizes in points. */
export interface TextPictureOptions {
  readonly text: string;
  readonly width: number;
  readonly height: number;
  /** Undefined means as large as it fits. */
  readonly fontSize?: number;
  readonly isMultiline: boolean;
  /** Number of boxes, for fields with one box for each letter. */
  readonly cells?: number;
  readonly alignment: "left" | "center" | "right";
  /** Red, green and blue from 0 to 1. */
  readonly color: readonly [number, number, number];
}

export type DrawTextPicture = (
  options: TextPictureOptions,
) => Promise<Uint8Array>;

export interface FillOptions {
  readonly flatten: boolean;
  readonly drawText: DrawTextPicture;
}

export interface FillReport {
  readonly bytes: Uint8Array;
  readonly filled: number;
  /** Fields that the PDF does not have. */
  readonly unmatched: readonly string[];
  /** Fields that exist, but do not accept the value. */
  readonly rejected: readonly string[];
  /** Fields with letters that had to be drawn as a picture. */
  readonly drawn: readonly string[];
  /** Fields that only show their value in an app that redraws the form. */
  readonly pending: readonly string[];
  readonly wasSigned: boolean;
}

type FormField = ReturnType<
  ReturnType<PDFDocument["getForm"]>["getFields"]
>[number];

const flags = {
  multiline: 1 << 12,
  radio: 1 << 15,
  pushButton: 1 << 16,
  combo: 1 << 17,
  edit: 1 << 18,
  comb: 1 << 24,
  richText: 1 << 25,
} as const;

function getFieldName(field: PDFAcroField): string {
  const names: string[] = [];
  field.ascend((node) => {
    const name = node.getPartialName();
    if (name) names.unshift(name);
  });
  return names.join(".");
}

const normalizeName = (name: string) => name.trim().toLowerCase();

function getInherited(lib: PdfLib, field: PDFAcroField, key: string) {
  return field.dict.context.lookup(
    field.getInheritableAttribute(lib.PDFName.of(key)),
  );
}

/** Font, size and color of a field, which can be set for the whole form. */
function getDefaultStyle(
  lib: PdfLib,
  document: PDFDocument,
  field: PDFAcroField,
) {
  const value =
    getInherited(lib, field, "DA") ??
    document.catalog.getAcroForm()?.dict.lookup(lib.PDFName.of("DA"));
  return value instanceof lib.PDFString || value instanceof lib.PDFHexString
    ? value.decodeText()
    : "/Helv 0 Tf 0 g";
}

function readTextStyle(style: string) {
  const size = Number(/([\d.]+)\s+Tf/.exec(style)?.[1] ?? 0);
  const read = (operator: string, count: number) => {
    const match = new RegExp(
      `((?:[-\\d.]+\\s+){${count}})${operator}(?![A-Za-z])`,
    ).exec(style);
    return match?.[1].trim().split(/\s+/).map(Number);
  };
  const rgb = read("rg", 3);
  const [grey = 0] = read("g", 1) ?? [];
  return {
    fontSize: size > 0 ? size : undefined,
    color: (rgb ?? [grey, grey, grey]) as [number, number, number],
  };
}

function getStandardFont(lib: PdfLib, style: string) {
  const name = /\/(\S+)/.exec(style)?.[1] ?? "";
  const { StandardFonts } = lib;
  const isBold = /bo|bd/i.test(name.slice(2));
  if (/^cour|^cobo/i.test(name)) {
    return isBold ? StandardFonts.CourierBold : StandardFonts.Courier;
  }
  if (/^ti(?:ro|bo|it|mes)/i.test(name)) {
    return isBold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman;
  }
  return isBold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica;
}

/**
 * An automatic size in a large text box means 12 points, or less if the text
 * is long. pdf-lib would fill the whole box with huge letters.
 */
function limitFontSize(
  lib: PdfLib,
  field: PDFTextField,
  text: string,
  style: string,
  font: PDFFont,
) {
  const widget = field.acroField.getWidgets().at(0);
  if (!widget || readTextStyle(style).fontSize) return style;
  const { width, height } = widget.getRectangle();
  const { fontSize } = lib.layoutMultilineText(text, {
    alignment: lib.TextAlignment.Left,
    font,
    bounds: { x: 0, y: 0, width: width - 4, height: height - 4 },
  });
  return style.replace(
    /(\/\S+)\s+[\d.]+\s+Tf/,
    `$1 ${Math.min(12, fontSize)} Tf`,
  );
}

/**
 * pdf-lib notes its own font in the field while it draws. The original note
 * is put back, so that people can go on editing with the font of the form.
 */
function withDefaultStyle(
  lib: PdfLib,
  field: PDFAcroField,
  style: string,
  draw: () => void,
) {
  const key = lib.PDFName.of("DA");
  const dicts = [
    field.dict,
    ...(field.dict.context
      .lookupMaybe(field.dict.get(lib.PDFName.of("Kids")), lib.PDFArray)
      ?.asArray()
      .map((item) => field.dict.context.lookup(item)) ?? []),
  ].filter((item) => item instanceof lib.PDFDict);
  const previous = dicts.map((dict) => dict.get(key));
  field.dict.set(key, lib.PDFString.of(style));
  try {
    draw();
  } finally {
    dicts.forEach((dict, index) => {
      const value = previous[index];
      if (value) dict.set(key, value);
      else dict.delete(key);
    });
  }
}

function getStates(lib: PdfLib, widget: PDFWidgetAnnotation): PDFName[] {
  const appearances = widget.dict.lookup(lib.PDFName.of("AP"));
  const normal =
    appearances instanceof lib.PDFDict
      ? appearances.lookup(lib.PDFName.of("N"))
      : undefined;
  return normal instanceof lib.PDFDict && !(normal instanceof lib.PDFStream)
    ? normal.keys().filter((key) => key !== lib.PDFName.of("Off"))
    : [];
}

/** Check boxes and radio buttons: the value names one of the pictures. */
function fillButton(lib: PdfLib, field: FormField, value: string) {
  const { acroField } = field;
  const off = lib.PDFName.of("Off");
  const widgets = (
    acroField as unknown as { getWidgets(): PDFWidgetAnnotation[] }
  ).getWidgets();
  const states = widgets.map((widget) => getStates(lib, widget));
  const all = Array.from(new Set(states.flat()));
  const isOff = value === "" || value === "Off";
  let chosen = isOff
    ? off
    : all.find((state) => decodeName(state.asBytes()) === value);
  if (!chosen) {
    // Some forms number their pictures and keep the values in a list.
    const list = getInherited(lib, acroField, "Opt");
    const index =
      list instanceof lib.PDFArray
        ? list.asArray().findIndex((item) => {
            const text = acroField.dict.context.lookup(item);
            return (
              (text instanceof lib.PDFString ||
                text instanceof lib.PDFHexString) &&
              text.decodeText() === value
            );
          })
        : -1;
    chosen = states.at(index)?.[0];
    if (index < 0) chosen = undefined;
  }
  if (!chosen && all.length <= 1) {
    if (/^(?:no|false|0)$/i.test(value)) chosen = off;
    else if (/^(?:yes|on|true|1|x|checked)$/i.test(value)) {
      if (all.length === 1) chosen = all[0];
      else if (field instanceof lib.PDFCheckBox) {
        // No picture for the tick at all, so pdf-lib draws one.
        field.check();
        field.defaultUpdateAppearances();
        return true;
      }
    }
  }
  if (!chosen) return false;
  acroField.dict.set(lib.PDFName.of("V"), chosen);
  widgets.forEach((widget, index) => {
    widget.dict.set(
      lib.PDFName.of("AS"),
      states[index].includes(chosen) ? chosen : off,
    );
  });
  return true;
}

function setTextValue(
  lib: PdfLib,
  field: PDFAcroField,
  values: readonly PDFHexString[],
) {
  const key = lib.PDFName.of("V");
  if (values.length === 1) field.dict.set(key, values[0]);
  else field.dict.set(key, field.dict.context.obj([...values]));
}

async function drawTextField(
  lib: PdfLib,
  document: PDFDocument,
  field: PDFTextField | PDFDropdown,
  text: string,
  style: string,
  font: PDFFont,
  drawText: DrawTextPicture,
) {
  const { acroField } = field;
  // pdf-lib draws the background and border, the picture adds the text.
  setTextValue(lib, acroField, [lib.PDFHexString.fromText("")]);
  withDefaultStyle(lib, acroField, style, () => field.updateAppearances(font));
  const isText = field instanceof lib.PDFTextField;
  const alignment = isText ? field.getAlignment() : lib.TextAlignment.Left;
  const cells =
    isText && acroField.hasFlag(flags.comb) ? field.getMaxLength() : undefined;
  for (const widget of acroField.getWidgets()) {
    const stream = document.context.lookup(widget.getNormalAppearance());
    const { width, height } = widget.getRectangle();
    if (!(stream instanceof lib.PDFContentStream) || !(width * height > 0)) {
      continue;
    }
    const turn = widget.getAppearanceCharacteristics()?.getRotation() ?? 0;
    const [across, up] = turn % 180 === 0 ? [width, height] : [height, width];
    const border = widget.getBorderStyle()?.getWidth() ?? 0;
    const inset = border + (cells ? 0 : 1);
    const size = {
      width: Math.max(1, across - 2 * inset),
      height: Math.max(1, up - 2 * inset),
    };
    const picture = await drawText({
      text,
      ...size,
      ...readTextStyle(style),
      isMultiline: isText && acroField.hasFlag(flags.multiline),
      cells,
      alignment:
        alignment === lib.TextAlignment.Center
          ? "center"
          : alignment === lib.TextAlignment.Right
            ? "right"
            : "left",
    });
    const image = await document.embedPng(picture);
    const resources = stream.dict.lookup(
      lib.PDFName.of("Resources"),
      lib.PDFDict,
    );
    resources.set(
      lib.PDFName.of("XObject"),
      document.context.obj({ Text: image.ref }),
    );
    stream.push(
      lib.pushGraphicsState(),
      lib.concatTransformationMatrix(
        size.width,
        0,
        0,
        size.height,
        inset,
        inset,
      ),
      lib.drawObject("Text"),
      lib.popGraphicsState(),
    );
  }
}

/** Removes the fields, but leaves what they show on the pages. */
export function flattenForm(lib: PdfLib, document: PDFDocument) {
  const name = lib.PDFName.of;
  for (const page of document.getPages()) {
    const annotations = page.node.lookup(name("Annots"));
    if (!(annotations instanceof lib.PDFArray)) continue;
    const kept: PDFObject[] = [];
    for (const item of annotations.asArray()) {
      const annotation = document.context.lookup(item);
      if (
        !(annotation instanceof lib.PDFDict) ||
        annotation.lookup(name("Subtype")) !== name("Widget")
      ) {
        kept.push(item);
        continue;
      }
      const widget = lib.PDFWidgetAnnotation.fromDict(annotation);
      const parent = annotation.lookup(name("Parent"));
      const fieldFlags =
        annotation.lookup(name("Ff")) ??
        (parent instanceof lib.PDFDict ? parent.lookup(name("Ff")) : undefined);
      const isPushButton =
        fieldFlags instanceof lib.PDFNumber &&
        Boolean(fieldFlags.asNumber() & flags.pushButton);
      const appearance = findAppearance(lib, annotation);
      // Buttons such as "Reset" are not printed, so they do not stay.
      if (appearance && !(isPushButton && !(widget.getFlags() & 4))) {
        page.pushOperators(
          lib.pushGraphicsState(),
          lib.concatTransformationMatrix(...appearance.matrix),
          lib.drawObject(page.node.newXObject("Field", appearance.ref)),
          lib.popGraphicsState(),
        );
      }
      // Otherwise the old values would still be in the file.
      if (item instanceof lib.PDFRef) document.context.delete(item);
    }
    page.node.set(name("Annots"), document.context.obj(kept));
  }
  document.catalog.delete(name("AcroForm"));
}

export async function fillForm(
  lib: PdfLib,
  document: PDFDocument,
  data: readonly FormValue[],
  { flatten, drawText }: FillOptions,
): Promise<FillReport> {
  const name = lib.PDFName.of;
  const { catalog, context } = document;
  const acroForm = catalog.getAcroForm();
  const hasAdobeForm = Boolean(acroForm?.dict.has(name("XFA")));
  if (catalog.lookup(name("NeedsRendering")) === lib.PDFBool.True) {
    throw new FillError("adobe-form");
  }
  // The Adobe copy of the form would hide the values filled in here.
  acroForm?.dict.delete(name("XFA"));
  const fields = acroForm ? document.getForm().getFields() : [];
  if (!acroForm || fields.length === 0) {
    throw new FillError(hasAdobeForm ? "adobe-form" : "no-form");
  }

  const exact = new Map<string, FormField[]>();
  const similar = new Map<string, FormField[]>();
  let wasSigned = false;
  for (const field of fields) {
    const own = getFieldName(field.acroField);
    exact.set(own, [...(exact.get(own) ?? []), field]);
    const loose = normalizeName(own);
    similar.set(loose, [...(similar.get(loose) ?? []), field]);
    if (
      field instanceof lib.PDFSignature &&
      field.acroField.dict.lookup(name("V")) instanceof lib.PDFDict
    ) {
      wasSigned = true;
    }
  }

  const fonts = new Map<string, Promise<PDFFont>>();
  const getFont = (style: string) => {
    const standard = getStandardFont(lib, style);
    let font = fonts.get(standard);
    if (!font) {
      font = document.embedFont(standard);
      fonts.set(standard, font);
    }
    return font;
  };
  const letters = new Map<PDFFont, ReadonlySet<number>>();
  const canWrite = (font: PDFFont, text: string) => {
    let known = letters.get(font);
    if (!known) {
      known = new Set(font.getCharacterSet());
      letters.set(font, known);
    }
    return Array.from(text).every(
      (letter) =>
        /[\n\t]/.test(letter) || known.has(letter.codePointAt(0) ?? 0),
    );
  };

  const drawn: string[] = [];
  const pending: string[] = [];

  async function showText(
    field: PDFTextField | PDFDropdown,
    text: string,
    fieldName: string,
  ) {
    let style = getDefaultStyle(lib, document, field.acroField);
    const font = await getFont(style);
    try {
      if (canWrite(font, text)) {
        if (
          field instanceof lib.PDFTextField &&
          field.acroField.hasFlag(flags.multiline)
        ) {
          style = limitFontSize(lib, field, text, style, font);
        }
        setTextValue(lib, field.acroField, [lib.PDFHexString.fromText(text)]);
        withDefaultStyle(lib, field.acroField, style, () =>
          field.updateAppearances(font),
        );
      } else {
        await drawTextField(lib, document, field, text, style, font, drawText);
        drawn.push(fieldName);
      }
    } catch {
      pending.push(fieldName);
    }
  }

  async function fillChoice(
    field: PDFDropdown | PDFOptionList,
    values: readonly string[],
    fieldName: string,
  ) {
    const acroField: PDFAcroChoice = field.acroField;
    const options = acroField.getOptions().map(({ value, display }) => ({
      value: value.decodeText(),
      display: display.decodeText(),
    }));
    const indexes: number[] = [];
    const wanted = values.filter((value) => value !== "");
    const exported: string[] = [];
    const shown: string[] = [];
    for (const value of wanted) {
      let index = options.findIndex((option) => option.value === value);
      if (index < 0) {
        index = options.findIndex((option) => option.display === value);
      }
      if (index >= 0) indexes.push(index);
      else if (!acroField.hasFlag(flags.edit)) return false;
      exported.push(options[index]?.value ?? value);
      shown.push(options[index]?.display ?? value);
    }
    if (field instanceof lib.PDFDropdown) {
      await showText(field, shown[0] ?? "", fieldName);
    } else {
      const style = getDefaultStyle(lib, document, acroField);
      const font = await getFont(style);
      setTextValue(
        lib,
        acroField,
        shown.map((text) => lib.PDFHexString.fromText(text)),
      );
      try {
        withDefaultStyle(lib, acroField, style, () =>
          field.updateAppearances(font),
        );
      } catch {
        pending.push(fieldName);
      }
    }
    if (exported.length > 0) {
      setTextValue(
        lib,
        acroField,
        exported.map((text) => lib.PDFHexString.fromText(text)),
      );
    } else {
      acroField.dict.delete(name("V"));
    }
    if (indexes.length > 0) {
      const sorted = [...indexes].sort((a, b) => a - b);
      acroField.dict.set(name("I"), context.obj(sorted));
    } else {
      acroField.dict.delete(name("I"));
    }
    return true;
  }

  async function fillField(field: FormField, { name: own, values }: FormValue) {
    if (field instanceof lib.PDFTextField) {
      const { acroField } = field;
      acroField.dict.delete(name("RV"));
      acroField.setFlagTo(flags.richText, false);
      const text = values.join("\n");
      const limit = getInherited(lib, acroField, "MaxLen");
      const kept =
        limit instanceof lib.PDFNumber && limit.asNumber() > 0
          ? Array.from(text).slice(0, limit.asNumber()).join("")
          : text;
      await showText(field, kept, own);
      setTextValue(lib, acroField, [lib.PDFHexString.fromText(kept)]);
      // Cut text counts as rejected, because something is missing.
      return kept === text;
    }
    if (
      field instanceof lib.PDFDropdown ||
      field instanceof lib.PDFOptionList
    ) {
      return fillChoice(field, values, own);
    }
    if (
      field instanceof lib.PDFCheckBox ||
      field instanceof lib.PDFRadioGroup
    ) {
      return fillButton(lib, field, values[0] ?? "");
    }
    // Buttons and signatures hold no answers.
    return values.every((value) => value === "");
  }

  const unmatched: string[] = [];
  const rejected: string[] = [];
  let filled = 0;
  for (const value of data) {
    const targets =
      exact.get(value.name) ?? similar.get(normalizeName(value.name));
    if (!targets) {
      unmatched.push(value.name);
      continue;
    }
    let isFilled = true;
    for (const target of targets) {
      isFilled = (await fillField(target, value)) && isFilled;
    }
    if (isFilled) filled += 1;
    else rejected.push(value.name);
  }
  if (unmatched.length === data.length) throw new FillError("no-match");

  // Permission notes and signatures belong to the untouched file only.
  catalog.delete(name("Perms"));
  if (flatten) {
    // Some forms leave it to the app to show answers they already hold.
    for (const field of fields) {
      if (!(field instanceof lib.PDFTextField)) continue;
      const { acroField } = field;
      const hasPicture = acroField
        .getWidgets()
        .every((widget) => widget.getAppearances());
      const value = getInherited(lib, acroField, "V");
      if (
        !hasPicture &&
        (value instanceof lib.PDFString || value instanceof lib.PDFHexString)
      ) {
        await showText(field, value.decodeText(), getFieldName(acroField));
      }
    }
    flattenForm(lib, document);
  } else if (pending.length > 0) {
    acroForm.dict.set(name("NeedAppearances"), lib.PDFBool.True);
  }
  return {
    bytes: await document.save({ updateFieldAppearances: false }),
    filled,
    unmatched,
    rejected,
    drawn,
    pending,
    wasSigned,
  };
}
