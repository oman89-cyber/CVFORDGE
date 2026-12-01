import { processExtractionRequest } from '../../functions/src/requestProcessor';

interface NetlifyEvent {
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

interface NetlifyResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}

export const handler = async (event: NetlifyEvent): Promise<NetlifyResponse> => {
  const clientIp =
    event.headers['x-nf-client-connection-ip'] ||
    event.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
    '127.0.0.1';

  let parsedBody: unknown = null;
  if (event.body) {
    try {
      const raw = event.isBase64Encoded
        ? Buffer.from(event.body, 'base64').toString('utf-8')
        : event.body;
      parsedBody = JSON.parse(raw);
    } catch {
      parsedBody = null;
    }
  }

  const result = await processExtractionRequest({
    method: event.httpMethod,
    clientIp,
    body: parsedBody,
    apiKey: process.env.GEMINI_API_KEY || '',
  });

  return {
    statusCode: result.statusCode,
    headers: result.headers,
    body: JSON.stringify(result.body),
  };
};
