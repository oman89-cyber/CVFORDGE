import { processExtractionRequest } from '../functions/src/requestProcessor';

interface VercelRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

interface VercelResponse {
  setHeader(name: string, value: string): void;
  status(code: number): { json(body: unknown): void };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  const fwd = req.headers['x-forwarded-for'];
  const clientIp = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(',')[0]?.trim() || '127.0.0.1';

  let parsedBody: unknown = req.body;
  if (typeof parsedBody === 'string') {
    try {
      parsedBody = JSON.parse(parsedBody);
    } catch {
      parsedBody = null;
    }
  }

  const result = await processExtractionRequest({
    method: req.method || 'GET',
    clientIp,
    body: parsedBody,
    apiKey: process.env.GEMINI_API_KEY || '',
  });

  for (const [k, v] of Object.entries(result.headers)) {
    res.setHeader(k, v);
  }
  res.status(result.statusCode).json(result.body);
}
