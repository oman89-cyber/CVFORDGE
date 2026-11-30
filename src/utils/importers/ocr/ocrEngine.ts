import { createWorker, type Worker } from 'tesseract.js';

export interface OcrProgress {
  status: string;
  progress: number;
  message: string;
  page?: number;
  totalPages?: number;
}

export interface OcrRecognitionResult {
  text: string;
  confidence: number;
  warnings: string[];
}

export interface OcrSessionOptions {
  language?: string;
  onProgress?: (progress: OcrProgress) => void;
}

export interface OcrSession {
  recognize(
    image: string | HTMLCanvasElement | Blob | ImageData | Uint8Array | ArrayBufferView,
    pageNumber?: number,
    totalPages?: number
  ): Promise<OcrRecognitionResult>;
  terminate(): Promise<void>;
  isTerminated(): boolean;
}

/**
 * Resolves local Tesseract worker, core WASM, and language traineddata URLs.
 * In production/browser, assets are loaded from public/tesseract to guarantee
 * offline reliability, speed, and Cloudflare Pages compatibility.
 */
export function getOcrAssetPaths() {
  if (typeof window === 'undefined') {
    return {
      langPath: 'public/tesseract/lang-data',
      cachePath: 'public/tesseract/lang-data',
    };
  }

  const baseUrl = (import.meta.env?.BASE_URL || '/').replace(/\/+$/, '') + '/';
  const origin = window.location.origin;

  return {
    workerPath: `${origin}${baseUrl}tesseract/worker.min.js`,
    corePath: `${origin}${baseUrl}tesseract/core`,
    langPath: `${origin}${baseUrl}tesseract/lang-data`,
    cachePath: `${origin}${baseUrl}tesseract/lang-data`,
  };
}

/**
 * Creates an active, reusable OCR session with a managed Tesseract worker.
 * Allows sequential page recognition without re-initializing worker or re-fetching WASM/models.
 */
export async function createOcrSession(options: OcrSessionOptions = {}): Promise<OcrSession> {
  const language = options.language || 'eng';
  const assetPaths = getOcrAssetPaths();
  let worker: Worker | null = null;
  let terminated = false;

  const loggerCallback = (m: { status?: string; progress?: number }) => {
    if (terminated || !options.onProgress) return;
    const status = m.status || 'processing';
    const progress = typeof m.progress === 'number' ? Math.round(m.progress * 100) : 0;
    let message = 'Processing OCR...';

    if (status.includes('loading tesseract core')) {
      message = 'Loading OCR Core...';
    } else if (status.includes('loading language traineddata') || status.includes('loaded language traineddata')) {
      message = 'Loading language model...';
    } else if (status.includes('initializing tesseract')) {
      message = 'Initializing OCR engine...';
    } else if (status.includes('recognizing text')) {
      message = `Recognizing text (${progress}%)...`;
    }

    options.onProgress({
      status,
      progress: progress / 100,
      message,
    });
  };

  try {
    // createWorker in Tesseract.js v7: createWorker(langs, oem, options, config)
    worker = await createWorker(
      language,
      1, // OEM.LSTM_ONLY
      {
        ...assetPaths,
        logger: loggerCallback,
        errorHandler: (err: unknown) => {
          console.warn('[OCR Worker Warning]:', err);
        },
      }
    );
  } catch (initErr) {
    const errorMsg = initErr instanceof Error ? initErr.message : String(initErr);
    throw new Error(
      `Failed to initialize the OCR engine. Please ensure your browser supports Web Workers and WebAssembly. Details: ${errorMsg}`,
      { cause: initErr }
    );
  }

  const session: OcrSession = {
    async recognize(image, pageNumber, totalPages): Promise<OcrRecognitionResult> {
      if (terminated || !worker) {
        throw new Error('OCR session has been terminated or is uninitialized.');
      }

      if (options.onProgress && pageNumber) {
        options.onProgress({
          status: 'recognizing text',
          progress: 0,
          message: totalPages
            ? `Running OCR on page ${pageNumber} of ${totalPages}...`
            : `Running OCR on page ${pageNumber}...`,
          page: pageNumber,
          totalPages,
        });
      }

      try {
        // Tesseract recognize accepts Canvas, Image, ImageData, Blob, Buffer, or data URL
        const result = await worker.recognize(image as any); // eslint-disable-line @typescript-eslint/no-explicit-any
        const rawText = result?.data?.text || '';
        const confidence = typeof result?.data?.confidence === 'number' ? result.data.confidence : 0;
        const warnings: string[] = [];

        if (confidence > 0 && confidence < 40) {
          warnings.push(
            `OCR confidence was relatively low (${confidence.toFixed(0)}%). Please double-check candidate details in the editor.`
          );
        }

        return {
          text: rawText,
          confidence,
          warnings,
        };
      } catch (recErr) {
        const errorMsg = recErr instanceof Error ? recErr.message : String(recErr);
        throw new Error(`OCR text recognition failed: ${errorMsg}`, { cause: recErr });
      }
    },

    async terminate(): Promise<void> {
      if (terminated) return;
      terminated = true;
      if (worker) {
        try {
          await worker.terminate();
        } catch (err) {
          console.warn('Error during OCR worker termination:', err);
        }
        worker = null;
      }
    },

    isTerminated(): boolean {
      return terminated;
    },
  };

  return session;
}

/**
 * Recognizes text from a single standalone image source, automatically managing worker lifecycle.
 */
export async function recognizeSingleImage(
  image: string | HTMLCanvasElement | Blob | ImageData | Uint8Array | ArrayBufferView,
  options: OcrSessionOptions = {}
): Promise<OcrRecognitionResult> {
  const session = await createOcrSession(options);
  try {
    return await session.recognize(image);
  } finally {
    await session.terminate();
  }
}
