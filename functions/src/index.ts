import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import {
  checkRateLimit,
  validateFileMagicBytes,
  MAX_SINGLE_FILE_SIZE,
  MAX_TOTAL_PAYLOAD_SIZE,
  MAX_FILES_PER_BATCH,
} from './security';
import { GeminiService, EXACT_MODEL_ID } from './geminiService';
import type { UploadedFilePayload, PassADocumentResult, ProcessedDocumentSummary } from './types';

// Google Secret Manager secret declaration (never hardcoded or committed)
const geminiApiKey = defineSecret('GEMINI_API_KEY');

// Initialize Firebase Admin SDK once if not initialized
if (!admin.apps.length) {
  try {
    admin.initializeApp();
  } catch {
    // Emulator or offline mode initialization
  }
}

/**
 * Primary CVForge Multimodal AI Extraction Endpoint
 * Model: gemini-3.5-flash-lite
 */
export const extractCVMultimodal = onRequest(
  {
    secrets: [geminiApiKey],
    cors: [
      'https://cvforge.pages.dev',
      'http://localhost:5173',
      'http://localhost:4173',
      'http://127.0.0.1:5173',
    ],
    timeoutSeconds: 180,
    memory: '1GiB',
    maxInstances: 10,
  },
  async (req, res) => {
    // 1. HTTP Method Gate
    if (req.method !== 'POST') {
      res.status(405).json({
        success: false,
        error: 'Method Not Allowed. Only POST requests are accepted.',
      });
      return;
    }

    // 2. IP Rate Limiting Gate
    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '127.0.0.1';
    const rateCheck = checkRateLimit(clientIp);
    res.setHeader('X-RateLimit-Remaining', String(rateCheck.remaining));

    if (!rateCheck.allowed) {
      res.status(429).json({
        success: false,
        error: 'Too Many Requests. Rate limit exceeded (max 15 requests per 10 minutes per IP).',
      });
      return;
    }

    // 3. Optional Firebase App Check Verification (when token provided)
    const appCheckToken = req.headers['x-firebase-appcheck'] as string | undefined;
    if (process.env.APP_CHECK_ENFORCED === 'true') {
      if (!appCheckToken) {
        res.status(401).json({
          success: false,
          error: 'Unauthorized. Missing required X-Firebase-AppCheck token.',
        });
        return;
      }
      try {
        await admin.appCheck().verifyToken(appCheckToken);
      } catch (appCheckErr: unknown) {
        const msg = appCheckErr instanceof Error ? appCheckErr.message : String(appCheckErr);
        res.status(401).json({
          success: false,
          error: `App Check Token Verification Failed: ${msg}`,
        });
        return;
      }
    }

    // 4. Parse incoming files from JSON or Multipart
    const files: UploadedFilePayload[] = [];
    const rejectedDocuments: Array<{ fileName: string; format: string; error: string; statusCode: number }> = [];
    let totalPayloadBytes = 0;

    try {
      if (req.is('application/json') && req.body && Array.isArray(req.body.files)) {
        for (const f of req.body.files) {
          const originalName = f.originalName || f.name;
          const format = (originalName || '').split('.').pop() || '';
          const transportMimeType = f.transportMimeType || f.mimeType || 'application/pdf';
          const buffer = f.dataBase64 ? Buffer.from(f.dataBase64, 'base64') : Buffer.from('');
          totalPayloadBytes += buffer.length;

          // Single file size gate
          if (buffer.length > MAX_SINGLE_FILE_SIZE) {
            if (req.body.files.length === 1) {
              res.status(413).json({
                success: false,
                error: `File '${originalName}' exceeds the 5MB single file limit.`,
              });
              return;
            }
            rejectedDocuments.push({
              fileName: originalName,
              format,
              error: `File '${originalName}' exceeds the 5MB single file limit.`,
              statusCode: 413,
            });
            continue;
          }

          // Magic byte validation checking actual transport representation
          const magicCheck = validateFileMagicBytes(buffer, originalName, transportMimeType);
          if (!magicCheck.valid) {
            if (req.body.files.length === 1) {
              res.status(magicCheck.statusCode || 400).json({
                success: false,
                error: magicCheck.error,
              });
              return;
            }
            rejectedDocuments.push({
              fileName: originalName,
              format,
              error: magicCheck.error || 'Unsupported or corrupted file header.',
              statusCode: magicCheck.statusCode || 400,
            });
            continue;
          }

          files.push({
            name: originalName,
            originalName,
            mimeType: f.mimeType || transportMimeType,
            transportMimeType,
            size: buffer.length,
            buffer,
          });
        }
      } else {
        // If multipart or empty
        res.status(400).json({
          success: false,
          error: 'Invalid request body. Expected JSON body with files array containing Base64 or multipart.',
        });
        return;
      }

      // Batch size gate
      if (files.length === 0 && rejectedDocuments.length > 0) {
        const firstRejected = rejectedDocuments[0];
        res.status(firstRejected.statusCode || 400).json({
          success: false,
          error: firstRejected.error,
        });
        return;
      }
      if (files.length === 0) {
        res.status(400).json({ success: false, error: 'No files provided for extraction.' });
        return;
      }

      if (files.length > MAX_FILES_PER_BATCH) {
        res.status(400).json({
          success: false,
          error: `Batch exceeds maximum of ${MAX_FILES_PER_BATCH} documents per extraction session.`,
        });
        return;
      }

      if (totalPayloadBytes > MAX_TOTAL_PAYLOAD_SIZE) {
        res.status(413).json({
          success: false,
          error: `Aggregate payload (${(totalPayloadBytes / (1024 * 1024)).toFixed(1)}MB) exceeds 30MB limit.`,
        });
        return;
      }

      // 5. Execute Gemini Service
      // Retrieve API key from Secret Manager or environment
      let apiKey = '';
      try {
        apiKey = geminiApiKey.value();
      } catch {
        apiKey = process.env.GEMINI_API_KEY || '';
      }

      const geminiService = new GeminiService({ apiKey });

      // PASS A: Independent Document Analysis (bounded parallel concurrency = 4)
      const passAResults: PassADocumentResult[] = [];
      const partialErrors: Array<{ fileName: string; error: string }> = [];
      const documentStatuses: ProcessedDocumentSummary[] = new Array(files.length);

      const CONCURRENCY = 4;
      for (let start = 0; start < files.length; start += CONCURRENCY) {
        const batch = files.slice(start, start + CONCURRENCY);
        const batchOutcomes = await Promise.all(
          batch.map(async (file, offset) => {
            const idx = start + offset;
            const format = file.name.split('.').pop() || '';
            try {
              const passAResult = await geminiService.analyzeDocument(file);
              return { idx, ok: true as const, passAResult, format, fileName: file.name };
            } catch (docErr: unknown) {
              const msg = docErr instanceof Error ? docErr.message : String(docErr);
              if (msg.includes('unavailable for the configured API project') || msg.toLowerCase().includes('api key')) {
                throw docErr;
              }
              return { idx, ok: false as const, error: msg, format, fileName: file.name };
            }
          })
        );

        for (const outcome of batchOutcomes) {
          if (outcome.ok) {
            passAResults.push(outcome.passAResult);
            documentStatuses[outcome.idx] = {
              fileName: outcome.fileName,
              format: outcome.format,
              documentType: outcome.passAResult.documentType,
              status: 'success',
            };
          } else {
            partialErrors.push({ fileName: outcome.fileName, error: outcome.error });
            documentStatuses[outcome.idx] = {
              fileName: outcome.fileName,
              format: outcome.format,
              documentType: 'other',
              status: 'error',
              error: outcome.error,
            };
          }
        }
      }

      if (passAResults.length === 0) {
        res.status(422).json({
          success: false,
          error: `All ${files.length} documents failed during Pass A analysis. Errors: ${JSON.stringify(partialErrors)}`,
        });
        return;
      }

      // PASS B: Multi-Document Reconciliation
      const consolidated = await geminiService.consolidateDocuments(passAResults);

      consolidated.processedDocuments = [
        ...documentStatuses,
        ...rejectedDocuments.map((rd) => ({
          fileName: rd.fileName,
          format: rd.format,
          documentType: 'other' as const,
          status: 'error' as const,
          error: rd.error,
        })),
      ];

      // Attach any partial document failures to warnings
      if (rejectedDocuments.length > 0) {
        rejectedDocuments.forEach((rd) => {
          consolidated.warnings.push({
            field: 'document',
            message: `Document '${rd.fileName}' was skipped: ${rd.error}`,
            severity: 'warning',
            sourceFile: rd.fileName,
          });
        });
      }
      if (partialErrors.length > 0) {
        partialErrors.forEach((pe) => {
          consolidated.warnings.push({
            field: 'document',
            message: `Document '${pe.fileName}' could not be analyzed by AI: ${pe.error}`,
            severity: 'warning',
            sourceFile: pe.fileName,
          });
        });
      }

      // 6. Return response (Zero disk persistence; buffers freed by garbage collector)
      res.status(200).json({
        success: true,
        model: EXACT_MODEL_ID,
        data: consolidated,
      });
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      res.status(500).json({
        success: false,
        model: EXACT_MODEL_ID,
        error: errorMsg,
      });
    } finally {
      // Explicitly dereference buffers to release memory
      files.forEach((f) => {
        delete f.buffer;
        delete f.dataBase64;
      });
      files.length = 0;
    }
  }
);
