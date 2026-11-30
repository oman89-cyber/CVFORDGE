import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs?url';
import type { ExtractedDocument, ExtractionMethod } from '../types';
import { logExtractionDiagnostics } from '../diagnostics';
import {
  reconstructPageText,
  type PositionalItem,
  type VisualLine,
  reconstructLineText,
  groupItemsIntoLines,
} from './layoutReconstructor';
import { createOcrSession, type OcrSession, type OcrProgress } from '../ocr/ocrEngine';

export type { PositionalItem, VisualLine };
export { reconstructPageText, reconstructLineText, groupItemsIntoLines };

// Configure the PDF.js worker using Vite's URL import
if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
}

/**
 * Resolves local CMap and standard font asset URLs bundled with the application.
 * Avoids any external CDN dependency while properly decoding CID/Identity-H fonts.
 */
function getLocalPdfjsConfig() {
  if (typeof window === 'undefined') return {};
  const baseUrl = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '') + '/';
  const origin = window.location.origin;
  return {
    cMapUrl: `${origin}${baseUrl}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${origin}${baseUrl}standard_fonts/`,
  };
}

export interface PdfExtractionOptions {
  ocrSession?: OcrSession;
  onProgress?: (progress: OcrProgress) => void;
  /**
   * Optional custom page renderer for non-DOM environments or testing
   */
  renderPageToImage?: (
    page: pdfjsLib.PDFPageProxy,
    pageNum: number
  ) => Promise<Blob | Uint8Array | HTMLCanvasElement>;
}

/**
 * Meaningful text sufficiency check for an individual PDF page.
 *
 * Rationale:
 * - Minimum 3 text items: filters out empty pages or lone artifact symbols.
 * - Minimum 40 alphanumeric characters: filters out lone headers, watermarks,
 *   or scanner footer metadata (e.g. "Page 1 of 1", "Scanned by CamScanner").
 * - Minimum 8 words of length >= 2: ensures semantic textual content is present
 *   rather than random font-encoding anomalies or garbage bytes.
 *
 * If this check passes, the page possesses usable selectable text and native
 * layout reconstruction is retained with ZERO OCR overhead.
 * If this check fails, the page is classified as scanned/rasterized and sent to OCR.
 */
export function isPageTextSufficient(items: PositionalItem[], pageText: string): boolean {
  if (!items || items.length < 3) return false;
  const cleanAlphanumeric = pageText.replace(/[^a-zA-Z0-9]/g, '');
  if (cleanAlphanumeric.length < 40) return false;
  const words = pageText.split(/\s+/).filter((w) => w.length >= 2);
  if (words.length < 8) return false;

  // If text volume is sparse (< 140 alphanumeric chars), verify vertical distribution.
  // A narrow band (< 80pt vertical spread) indicates a lone header/footer watermark
  // on an otherwise scanned/rasterized page.
  if (cleanAlphanumeric.length < 140) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const item of items) {
      if (item.y < minY) minY = item.y;
      if (item.y > maxY) maxY = item.y;
    }
    const verticalSpread = Math.abs(maxY - minY);
    if (verticalSpread < 45) {
      return false;
    }
  }

  return true;
}

/**
 * Renders a PDF page to a 2D HTML canvas at 2.0x scale (optimal ~150-200 DPI for OCR).
 */
async function renderPageToCanvas(page: pdfjsLib.PDFPageProxy): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D canvas rendering context.');
  }

  // Render PDF page into canvas
  await (page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  } as any) as any).promise; // eslint-disable-line @typescript-eslint/no-explicit-any

  return canvas;
}

export async function extractPdfText(
  file: File | ArrayBuffer | Uint8Array,
  options: PdfExtractionOptions = {}
): Promise<ExtractedDocument> {
  const startTime = Date.now();
  let arrayBuffer: ArrayBuffer;
  const fileName = 'name' in file ? file.name : 'document.pdf';
  const fileSize = 'size' in file ? file.size : file.byteLength;

  try {
    if (file instanceof ArrayBuffer) {
      arrayBuffer = file;
    } else if (file instanceof Uint8Array) {
      arrayBuffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    } else {
      arrayBuffer = await file.arrayBuffer();
    }
  } catch (err) {
    throw new Error('Unable to read the PDF file. Please ensure the file is not corrupted.', {
      cause: err,
    });
  }

  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  let ocrSession: OcrSession | null = options.ocrSession || null;
  let ownsOcrSession = false;

  const itemsPerPage: number[] = [];
  const ocrPages: number[] = [];
  const ocrWarnings: string[] = [];
  const ocrConfidences: number[] = [];

  try {
    const localConfig = getLocalPdfjsConfig();
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: false,
      useSystemFonts: true,
      ...localConfig,
    });

    doc = await loadingTask.promise;
    const pageCount = doc.numPages;

    if (pageCount === 0) {
      throw new Error('The PDF document contains 0 pages.');
    }

    const pageTexts: string[] = [];

    // Process pages sequentially to maintain order and strictly bound memory usage
    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await doc.getPage(pageNum);
      const textContent = await page.getTextContent();
      const rawItems = textContent.items;

      const positionalItems: PositionalItem[] = [];

      for (const item of rawItems) {
        if ('str' in item) {
          const textItem = item as { str: string; transform: number[]; width?: number; height?: number };
          const itemStr = textItem.str;
          if (!itemStr) continue;

          const x = textItem.transform ? textItem.transform[4] : 0;
          const y = textItem.transform ? textItem.transform[5] : 0;
          const width = typeof textItem.width === 'number' && textItem.width > 0 ? textItem.width : 0;
          const height =
            typeof textItem.height === 'number' && textItem.height > 0
              ? textItem.height
              : Math.abs(textItem.transform ? textItem.transform[3] || textItem.transform[0] || 10 : 10);

          positionalItems.push({
            str: itemStr,
            x,
            y,
            width,
            height,
          });
        }
      }

      itemsPerPage.push(positionalItems.length);
      const reconstructedPageStr = reconstructPageText(positionalItems).trim();

      // Check per-page text sufficiency
      const isSufficient = isPageTextSufficient(positionalItems, reconstructedPageStr);

      if (isSufficient) {
        // Retain native extraction from PDF.js
        pageTexts.push(reconstructedPageStr);
      } else {
        // Page is scanned, image-only, or lacks meaningful text -> Fallback to OCR
        ocrPages.push(pageNum);

        if (!ocrSession) {
          ocrSession = await createOcrSession({
            onProgress: options.onProgress,
          });
          ownsOcrSession = true;
        }

        let ocrInput: HTMLCanvasElement | Blob | Uint8Array | null = null;
        let canvasToRelease: HTMLCanvasElement | null = null;

        try {
          if (options.renderPageToImage) {
            ocrInput = await options.renderPageToImage(page, pageNum);
          } else if (typeof document !== 'undefined') {
            canvasToRelease = await renderPageToCanvas(page);
            ocrInput = canvasToRelease;
          }

          if (ocrInput) {
            const ocrRes = await ocrSession.recognize(ocrInput, pageNum, pageCount);
            const ocrText = ocrRes.text.trim();
            pageTexts.push(ocrText);
            ocrConfidences.push(ocrRes.confidence);
            ocrWarnings.push(...ocrRes.warnings);

            if (ocrText.length === 0) {
              ocrWarnings.push(`Page ${pageNum}: OCR did not detect any readable text.`);
            }
          } else {
            // Cannot render in current environment (e.g. headless unit test without custom mock)
            pageTexts.push(reconstructedPageStr);
            ocrWarnings.push(`Page ${pageNum}: Scanned page could not be rendered for OCR in this environment.`);
          }
        } finally {
          if (canvasToRelease) {
            canvasToRelease.width = 0;
            canvasToRelease.height = 0;
          }
        }
      }
    }

    const fullText = pageTexts.join('\n\n').trim();

    // Determine extraction method based on OCR page count
    let extractionMethod: ExtractionMethod = 'pdf-text';
    if (ocrPages.length === pageCount) {
      extractionMethod = 'ocr-pdf';
    } else if (ocrPages.length > 0) {
      extractionMethod = 'mixed-pdf';
    }

    const avgConfidence =
      ocrConfidences.length > 0
        ? Math.round(ocrConfidences.reduce((a, b) => a + b, 0) / ocrConfidences.length)
        : undefined;

    const resultDoc: ExtractedDocument = {
      rawText: fullText,
      format: 'pdf',
      fileName,
      fileSize,
      pageCount,
      extractionMethod,
      ocrPages: ocrPages.length > 0 ? ocrPages : undefined,
      ocrConfidence: avgConfidence,
      ocrWarnings: ocrWarnings.length > 0 ? ocrWarnings : undefined,
    };

    logExtractionDiagnostics({
      fileName,
      fileSizeBytes: fileSize,
      format: 'pdf',
      pageCount,
      itemsPerPage,
      rawTextLength: fullText.length,
      warnings: ocrWarnings.map((w) => ({ field: 'ocr', message: w })),
      durationMs: Date.now() - startTime,
      stage: 'extraction',
    });

    return resultDoc;
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);

    logExtractionDiagnostics({
      fileName,
      fileSizeBytes: fileSize,
      format: 'pdf',
      rawTextLength: 0,
      warnings: [],
      durationMs: Date.now() - startTime,
      stage: 'error',
      error: errorMsg,
    });

    if (errorMsg.includes('password') || errorMsg.includes('PasswordException')) {
      throw new Error('This PDF is password-protected. Please remove the password and try again.', {
        cause: err,
      });
    }
    if (errorMsg.includes('Invalid PDF structure') || errorMsg.includes('corrupted')) {
      throw new Error('The PDF file structure appears corrupted or invalid.', { cause: err });
    }

    throw new Error(`Failed to extract text from PDF: ${errorMsg}`, { cause: err });
  } finally {
    // Release PDF.js resources to prevent memory leaks
    if (doc) {
      try {
        await doc.cleanup();
      } catch {
        // Ignore
      }
    }
    if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // Ignore
      }
    }
    // Release locally created OCR session
    if (ownsOcrSession && ocrSession) {
      try {
        await ocrSession.terminate();
      } catch {
        // Ignore
      }
    }
  }
}
