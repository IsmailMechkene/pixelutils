import { loadPdfRenderer } from "@/lib/pdf/pdf-renderer-client";

import { collectAttachments, type PdfAttachment } from "./logic";

interface FileAnnotation {
  readonly fileId?: string;
  readonly file?: { readonly filename?: string };
}

/** Reads the files a PDF carries, both listed ones and those pinned to pages. */
export async function readPdfAttachments(file: File) {
  const pdfjs = await loadPdfRenderer();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
  });
  try {
    const document = await task.promise;
    const load = (id: string) => async () =>
      (await document.getAttachmentContent(id)) as Uint8Array | null;

    const attachments: PdfAttachment[] = [];
    for (const [id, { filename }] of (await document.getAttachments()) ?? []) {
      attachments.push({ filename, load: load(id) });
    }
    const annotations: FileAnnotation[] | null = await document
      .getAnnotationsByType(
        new Set([pdfjs.AnnotationType.FILEATTACHMENT]),
        new Set(),
      )
      .catch(() => null);
    for (const { fileId, file: attached } of annotations ?? []) {
      if (!fileId) continue;
      attachments.push({
        filename: attached?.filename ?? "",
        load: load(fileId),
      });
    }
    return await collectAttachments(attachments);
  } finally {
    await task.destroy();
  }
}
