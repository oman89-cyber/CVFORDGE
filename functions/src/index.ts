import { onRequest } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as admin from 'firebase-admin';
import { processExtractionRequest } from './requestProcessor';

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
 * Primary CVForge Multimodal AI Extraction Endpoint (Firebase Functions v2)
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
    // Optional Firebase App Check Verification (when enforced)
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

    let apiKey: string;
    try {
      apiKey = geminiApiKey.value();
    } catch {
      apiKey = process.env.GEMINI_API_KEY || '';
    }

    const clientIp = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || '127.0.0.1';
    const result = await processExtractionRequest({
      method: req.method,
      clientIp,
      body: req.is('application/json') ? req.body : null,
      apiKey,
    });

    for (const [k, v] of Object.entries(result.headers)) {
      res.setHeader(k, v);
    }
    res.status(result.statusCode).json(result.body);
  }
);
