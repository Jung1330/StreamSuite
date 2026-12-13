import * as pdfjsLib from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

// Point pdf.js worker to the locally bundled worker file (100% offline)
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export async function loadPdfDocument(bytes: Uint8Array): Promise<pdfjsLib.PDFDocumentProxy> {
  const loadingTask = pdfjsLib.getDocument({
    data: bytes,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

export async function destroyPdfDocument(pdfDoc: pdfjsLib.PDFDocumentProxy): Promise<void> {
  try {
    await pdfDoc.cleanup();
  } catch {
    // ignore cleanup errors
  }
  const maybeDestroy = (pdfDoc as unknown as { destroy?: () => Promise<void> }).destroy;
  if (typeof maybeDestroy === "function") {
    try {
      await maybeDestroy.call(pdfDoc);
    } catch {
      // ignore destroy errors
    }
  }
}

/**
 * Render a single 1-based page to a data URL thumbnail for fast UI preview cards.
 */
export async function renderPageThumbnail(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  maxWidth = 220
): Promise<string> {
  const page = await pdfDoc.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const scale = Math.min(1.5, maxWidth / Math.max(baseViewport.width, 1));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  page.cleanup();
  return canvas.toDataURL("image/jpeg", 0.82);
}

/**
 * Render a single 1-based page at the chosen DPI into PNG or JPEG binary bytes.
 */
export async function renderPageToImageBytes(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  dpi: number,
  format: "png" | "jpeg",
  jpegQuality: number
): Promise<Uint8Array> {
  const page = await pdfDoc.getPage(pageNumber);
  const scale = Math.max(0.5, dpi / 72);
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context.");
  }

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  page.cleanup();

  const mime = format === "png" ? "image/png" : "image/jpeg";
  const quality = format === "jpeg" ? Math.min(1, Math.max(0.1, jpegQuality / 100)) : undefined;

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mime, quality)
  );
  if (!blob) {
    throw new Error(`Failed to encode page ${pageNumber} as ${format.toUpperCase()}.`);
  }
  const buf = await blob.arrayBuffer();
  return new Uint8Array(buf);
}
