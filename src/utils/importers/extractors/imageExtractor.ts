import type { ExtractedDocument, ImportFormat } from '../types';
import { logExtractionDiagnostics } from '../diagnostics';
import { createOcrSession, type OcrSession, type OcrProgress } from '../ocr/ocrEngine';

const SUPPORTED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png'];
const SUPPORTED_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/pjpeg',
  'image/x-png',
];

export interface ImageExtractionOptions {
  ocrSession?: OcrSession;
  onProgress?: (progress: OcrProgress) => void;
}

/**
 * Validates file signature (magic bytes) to ensure file is genuinely a JPEG or PNG.
 */
function validateImageMagicBytes(buffer: ArrayBuffer, ext: string): boolean {
  if (buffer.byteLength < 4) return false;
  const bytes = new Uint8Array(buffer.slice(0, 4));

  // JPEG: FF D8 FF
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  // PNG: 89 50 4E 47
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;

  if (ext === '.png') return isPng;
  if (ext === '.jpg' || ext === '.jpeg') return isJpeg;
  return isJpeg || isPng;
}

/**
 * Validates and extracts text from an uploaded image file (JPG, JPEG, PNG) using Tesseract.js OCR.
 */
export async function extractImageText(
  file: File,
  options: ImageExtractionOptions = {}
): Promise<ExtractedDocument> {
  const startTime = Date.now();
  const fileName = file.name;
  const ext = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();

  // 1. Extension validation
  if (!SUPPORTED_IMAGE_EXTS.includes(ext)) {
    throw new Error(
      `Unsupported image format '${ext}'. Please upload a standard JPG, JPEG, or PNG document.`
    );
  }

  // 2. MIME type validation if provided by browser
  if (file.type && !SUPPORTED_MIME_TYPES.includes(file.type.toLowerCase())) {
    throw new Error(
      `Invalid MIME type '${file.type}' for file '${fileName}'. Expected image/jpeg or image/png.`
    );
  }

  // 3. Read buffer & validate integrity (Magic bytes)
  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch (readErr) {
    throw new Error(
      `Unable to read image file '${fileName}'. The file may be locked or corrupted.`,
      { cause: readErr }
    );
  }

  if (arrayBuffer.byteLength === 0) {
    throw new Error(`The image file '${fileName}' is empty (0 bytes).`);
  }

  const isValidMagic = validateImageMagicBytes(arrayBuffer, ext);
  if (!isValidMagic) {
    throw new Error(
      `The image file '${fileName}' appears corrupted or has an invalid file header.`
    );
  }

  // 4. In browser environment, check image decodability and handle resizing if massive
  let imageSource: Uint8Array | Blob = new Uint8Array(arrayBuffer);
  let objectUrlToRevoke: string | null = null;

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      // Decode image to verify it's not a truncated or corrupt bitmap
      const blob = new Blob([arrayBuffer], { type: file.type || (ext === '.png' ? 'image/png' : 'image/jpeg') });
      const img = new Image();
      objectUrlToRevoke = URL.createObjectURL(blob);

      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Bitmap decoding failed.'));
        img.src = objectUrlToRevoke!;
      });

      // Verify dimensions
      if (img.naturalWidth < 30 || img.naturalHeight < 30) {
        throw new Error(
          `Image resolution (${img.naturalWidth}x${img.naturalHeight}) is too small to contain readable CV text.`
        );
      }

      // Memory optimization: if image exceeds 2400px in either dimension, scale down proportionally
      const maxDim = 2400;
      if (img.naturalWidth > maxDim || img.naturalHeight > maxDim) {
        const ratio = Math.min(maxDim / img.naturalWidth, maxDim / img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.naturalWidth * ratio);
        canvas.height = Math.round(img.naturalHeight * ratio);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const resizedBlob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
          if (resizedBlob) {
            imageSource = resizedBlob;
          }
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    } catch (decodeErr) {
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
        objectUrlToRevoke = null;
      }
      const msg = decodeErr instanceof Error ? decodeErr.message : String(decodeErr);
      throw new Error(`The image file '${fileName}' appears corrupted or unreadable: ${msg}`, { cause: decodeErr });
    } finally {
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    }
  }

  // 5. OCR Execution
  let session = options.ocrSession;
  let ownsSession = false;

  if (!session) {
    session = await createOcrSession({
      onProgress: options.onProgress,
    });
    ownsSession = true;
  }

  let rawText: string;
  let confidence: number;
  const warnings: string[] = [];

  try {
    const ocrResult = await session.recognize(
      imageSource,
      1,
      1
    );
    rawText = ocrResult.text.trim();
    confidence = ocrResult.confidence;
    warnings.push(...ocrResult.warnings);

    if (rawText.length === 0) {
      warnings.push('No readable text was recognized in this image.');
    }
  } finally {
    if (ownsSession && session) {
      await session.terminate();
    }
  }

  const formatClean = ext.replace('.', '') as ImportFormat;
  const resultDoc: ExtractedDocument = {
    rawText,
    format: formatClean,
    fileName,
    fileSize: file.size,
    pageCount: 1,
    extractionMethod: 'ocr-image',
    ocrConfidence: confidence,
    ocrWarnings: warnings,
  };

  logExtractionDiagnostics({
    fileName,
    fileSizeBytes: file.size,
    format: formatClean,
    pageCount: 1,
    itemsPerPage: [rawText.length],
    rawTextLength: rawText.length,
    warnings: warnings.map((w) => ({ field: 'ocr', message: w })),
    durationMs: Date.now() - startTime,
    stage: 'extraction',
  });

  return resultDoc;
}
