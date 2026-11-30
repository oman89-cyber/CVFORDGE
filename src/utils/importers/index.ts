import type { ImportResult, ImportFormat } from './types';
import { extractPdfText, type PdfExtractionOptions } from './extractors/pdfExtractor';
import { extractDocxText } from './extractors/docxExtractor';
import { extractTxtText } from './extractors/txtExtractor';
import { extractImageText, type ImageExtractionOptions } from './extractors/imageExtractor';
import { validateAndParseJson } from './extractors/jsonExtractor';
import { parseDocumentText } from './deterministicParser';
import { consolidateImportResults, type ConsolidationResult } from './consolidator';
import { createOcrSession, type OcrSession, type OcrProgress } from './ocr/ocrEngine';

export * from './types';
export * from './textSanitizer';
export * from './consolidator';
export * from './ocr/ocrEngine';
export * from './extractors/imageExtractor';

const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15MB

export interface ParseFileOptions extends PdfExtractionOptions, ImageExtractionOptions {
  categoryHint?: string;
}

export async function parseUploadedFile(
  file: File,
  options: ParseFileOptions = {}
): Promise<ImportResult> {
  const fileName = file.name;
  const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();

  // 1. File size validation
  if (file.size > MAX_FILE_SIZE) {
    return {
      success: false,
      error: `File size (${(file.size / (1024 * 1024)).toFixed(1)}MB) exceeds the 15MB limit. Please upload a smaller document.`,
      warnings: [],
      fileName,
      format: (ext.replace('.', '') as ImportFormat) || 'txt',
    };
  }

  // 2. Format validation & Extraction
  try {
    if (ext === '.pdf') {
      const extracted = await extractPdfText(file, options);
      extracted.categoryHint = options.categoryHint;
      return parseDocumentText(extracted);
    }

    if (ext === '.docx') {
      const extracted = await extractDocxText(file);
      extracted.categoryHint = options.categoryHint;
      return parseDocumentText(extracted);
    }

    if (ext === '.txt') {
      const extracted = await extractTxtText(file);
      extracted.categoryHint = options.categoryHint;
      return parseDocumentText(extracted);
    }

    if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
      const extracted = await extractImageText(file, options);
      extracted.categoryHint = options.categoryHint;
      return parseDocumentText(extracted);
    }

    if (ext === '.json') {
      const text = await file.text();
      const cvData = validateAndParseJson(text, fileName);
      return {
        success: true,
        cvData,
        warnings: [],
        rawText: text,
        fileName,
        format: 'json',
        extractionMethod: 'json',
      };
    }

    return {
      success: false,
      error: `Unsupported file format '${ext || 'unknown'}'. Please upload a PDF (.pdf), Word (.docx), JSON (.json), Plain Text (.txt), or Image (.jpg, .jpeg, .png).`,
      warnings: [],
      fileName,
      format: 'txt',
    };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return {
      success: false,
      error: errorMsg,
      warnings: [],
      fileName,
      format: (ext.replace('.', '') as ImportFormat) || 'txt',
    };
  }
}

export interface MultiFileImportResult {
  results: ImportResult[];
  consolidated: ConsolidationResult;
  allFailed: boolean;
}

/**
 * Extracts and consolidates multiple uploaded documents independently.
 * Reuses a single OCR session across multiple images/scanned PDFs to prevent
 * repeated worker initialization overhead, releasing resources upon completion.
 */
export async function parseMultipleFiles(
  files: File[],
  onProgress?: (progress: OcrProgress) => void,
  fileCategories?: string[]
): Promise<MultiFileImportResult> {
  let worker: OcrSession | undefined;
  const sharedOcrSession: OcrSession = {
    async recognize(image, page, total) {
      worker ??= await createOcrSession({ onProgress });
      return worker.recognize(image, page, total);
    },
    async terminate() { await worker?.terminate(); },
    isTerminated: () => worker?.isTerminated() ?? false,
  };

  try {
    const results: ImportResult[] = [];
    for (const [index, file] of files.entries()) {
      const res = await parseUploadedFile(file, {
        ocrSession: sharedOcrSession,
        onProgress,
        categoryHint: fileCategories?.[index],
      });
      results.push(res);
    }

    const consolidated = consolidateImportResults(results);
    const allFailed = results.length > 0 && results.every((r) => !r.success);

    return {
      results,
      consolidated,
      allFailed,
    };
  } finally {
    await sharedOcrSession.terminate();
  }
}
