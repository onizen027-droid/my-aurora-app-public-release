import { handleNeteaseMusicRequest } from '../server/neteaseMusicService.mjs';

export const config = {
  maxDuration: 60,
};

export default async function handler(request, response) {
  if (request.method !== 'GET') {
    response.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const requestUrl = new URL(request.url || '/api/music/status', `https://${request.headers.host || 'localhost'}`);
  const rewrittenPath = requestUrl.searchParams.get('path');

  if (rewrittenPath) {
    requestUrl.pathname = `/api/music/${rewrittenPath.replace(/^\/+/, '')}`;
    requestUrl.searchParams.delete('path');
  }

  await handleNeteaseMusicRequest({
    env: process.env,
    request,
    requestUrl,
    response,
    sendJson,
  });
}

function sendJson(response, statusCode, payload) {
  response.status(statusCode).json(payload);
}
