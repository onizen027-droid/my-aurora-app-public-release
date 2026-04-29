import { createProviderConfigs } from '../server/sisterChatService.mjs';
import { handleWechatWebhook } from '../server/wechatService.mjs';

export const config = {
  api: {
    bodyParser: false,
  },
  maxDuration: 60,
};

export default async function handler(request, response) {
  const requestUrl = new URL(request.url || '/', 'http://localhost');
  const searchParams = new URLSearchParams(requestUrl.searchParams);

  if (request.query && typeof request.query === 'object') {
    for (const [key, value] of Object.entries(request.query)) {
      if (!searchParams.has(key)) {
        searchParams.set(key, Array.isArray(value) ? value[0] : value);
      }
    }
  }

  const result = await handleWechatWebhook({
    env: process.env,
    method: request.method,
    providerConfigs: createProviderConfigs(process.env),
    readBody: () => readRawBody(request),
    searchParams,
  });

  response.statusCode = result.statusCode;
  response.setHeader('Content-Type', result.contentType);
  response.end(result.body);
}

function readRawBody(request, maxBytes = 1_000_000) {
  if (typeof request.body === 'string') {
    return Promise.resolve(request.body);
  }

  if (Buffer.isBuffer(request.body)) {
    return Promise.resolve(request.body.toString('utf-8'));
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    request.on('data', (chunk) => {
      chunks.push(chunk);
      size += chunk.length;

      if (size > maxBytes) {
        reject(new Error('Request body too large.'));
      }
    });

    request.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf-8'));
    });

    request.on('error', (error) => {
      reject(error);
    });
  });
}
