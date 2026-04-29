import { createServer as createHttpServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createServer as createViteServer, loadEnv } from 'vite';
import {
  buildSisterChatErrorContext,
  buildSisterChatErrorMessage,
  createProviderConfigs,
  handleAuroraMusicRadioPayload,
  handleDailySummaryPayload,
  handleSisterChatPayload,
  hasConfiguredProvider,
} from './server/sisterChatService.mjs';
import {
  buildSiliconFlowTtsRequestBody,
  normalizeSiliconFlowTtsModel,
  normalizeSiliconFlowTtsVoice,
} from './server/siliconFlowTts.mjs';
import {
  buildMimoTtsRequestBody,
  extractMimoTtsAudioData,
  getMimoTtsContentType,
  normalizeMimoTtsBaseUrl,
  normalizeMimoTtsFormat,
  normalizeMimoTtsModel,
  normalizeMimoTtsStylePrompt,
  normalizeMimoTtsVoicePrompt,
} from './server/mimoTts.mjs';
import { handleNeteaseMusicRequest } from './server/neteaseMusicService.mjs';
import { handleWechatWebhook } from './server/wechatService.mjs';

const modeFlagIndex = process.argv.indexOf('--mode');
const appMode = modeFlagIndex >= 0 ? process.argv[modeFlagIndex + 1] : 'dev';
const isPreview = appMode === 'preview';
const root = process.cwd();
const env = getRuntimeEnv();

const host = env.HOST || '0.0.0.0';
const port = Number(env.PORT || (isPreview ? 4173 : 5173));
const contentTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'application/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.otf', 'font/otf'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml; charset=utf-8'],
  ['.ttf', 'font/ttf'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.webp', 'image/webp'],
]);

const vite =
  isPreview
    ? null
    : await createViteServer({
        appType: 'spa',
        server: {
          middlewareMode: true,
        },
      });

const server = createHttpServer(async (request, response) => {
  if (!request.url) {
    sendJson(response, 400, { error: 'Invalid request.' });
    return;
  }

  const requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`);

  if (request.method === 'POST' && requestUrl.pathname === '/api/sister-chat') {
    await handleSisterChat(request, response);
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/music/radio') {
    await handleAuroraMusicRadio(request, response);
    return;
  }

  if (request.method === 'POST' && requestUrl.pathname === '/api/daily-summary') {
    await handleDailySummary(request, response);
    return;
  }

  if ((request.method === 'GET' || request.method === 'POST') && requestUrl.pathname === '/api/wechat') {
    await handleWechat(request, requestUrl, response);
    return;
  }

  if (request.method === 'GET' && requestUrl.pathname === '/api/sister-tts') {
    await handleSisterTts(requestUrl, response);
    return;
  }

  if (request.method === 'GET' && requestUrl.pathname.startsWith('/api/music/')) {
    await handleNeteaseMusicRequest({
      env,
      request,
      requestUrl,
      response,
      sendJson,
    });
    return;
  }

  if (vite) {
    vite.middlewares(request, response);
    return;
  }

  await servePreviewFile(requestUrl.pathname, response);
});

server.listen(port, host, () => {
  console.log(`Mine app running on http://localhost:${port}`);
});

async function handleSisterChat(request, response) {
  const providerConfigs = createProviderConfigs(getRuntimeEnv());

  if (!hasConfiguredProvider(providerConfigs)) {
    sendJson(response, 500, { error: '聊天服务还没有配置好。' });
    return;
  }

  try {
    const body = await readRequestBody(request, 8_000_000);
    const payload = JSON.parse(body);
    const result = await handleSisterChatPayload(payload, providerConfigs);
    sendJson(response, 200, result);
  } catch (error) {
    console.error('[server/sister-chat] request failed', buildSisterChatErrorContext(error, providerConfigs));
    sendJson(response, 500, { error: buildSisterChatErrorMessage(error) });
  }
}

async function handleAuroraMusicRadio(request, response) {
  const providerConfigs = createProviderConfigs(getRuntimeEnv());

  if (!hasConfiguredProvider(providerConfigs)) {
    sendJson(response, 500, { error: 'Aurora 电台还没有配置好。' });
    return;
  }

  try {
    const body = await readRequestBody(request, 1_000_000);
    const payload = JSON.parse(body);
    const result = await handleAuroraMusicRadioPayload(payload, providerConfigs);
    sendJson(response, 200, result);
  } catch (error) {
    console.error('[server/music-radio] request failed', buildSisterChatErrorContext(error, providerConfigs));
    sendJson(response, 500, { error: buildSisterChatErrorMessage(error) });
  }
}

async function handleDailySummary(request, response) {
  const providerConfigs = createProviderConfigs(getRuntimeEnv());

  if (!hasConfiguredProvider(providerConfigs)) {
    sendJson(response, 500, { error: '每日回声服务还没有配置好。' });
    return;
  }

  try {
    const body = await readRequestBody(request, 2_000_000);
    const payload = JSON.parse(body);
    const result = await handleDailySummaryPayload(payload, providerConfigs);
    sendJson(response, 200, result);
  } catch (error) {
    console.error('[server/daily-summary] request failed', buildSisterChatErrorContext(error, providerConfigs));
    sendJson(response, 500, { error: buildSisterChatErrorMessage(error) });
  }
}

async function handleWechat(request, requestUrl, response) {
  const env = getRuntimeEnv();
  const result = await handleWechatWebhook({
    env,
    method: request.method,
    providerConfigs: createProviderConfigs(env),
    readBody: () => readRequestBody(request, 1_000_000),
    searchParams: requestUrl.searchParams,
  });

  sendRaw(response, result.statusCode, result.body, result.contentType);
}

async function handleSisterTts(requestUrl, response) {
  try {
    const env = getRuntimeEnv();
    const text = requestUrl.searchParams.get('text');

    if (!text) {
      sendJson(response, 400, { error: 'Missing text parameter' });
      return;
    }

    if (env.MIMO_API_KEY) {
      await handleMimoSisterTts(env, text, response);
      return;
    }

    const apiKey = env.SILICONFLOW_API_KEY;
    const model = normalizeSiliconFlowTtsModel(env.SILICONFLOW_TTS_MODEL);
    const voiceId = normalizeSiliconFlowTtsVoice(env.SILICONFLOW_VOICE, model);
    
    if (!apiKey) {
      sendJson(response, 500, { error: 'TTS API key not configured' });
      return;
    }

    const requestBody = buildSiliconFlowTtsRequestBody({
      model,
      text,
      voiceId,
      stream: true,
      responseFormat: 'mp3',
    });

    const ttsResponse = await fetch('https://api.siliconflow.cn/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!ttsResponse.ok) {
      const errorText = await ttsResponse.text();
      console.error('SiliconFlow TTS Error:', {
        errorText,
        model: requestBody.model,
        voiceId: requestBody.voice,
      });
      sendJson(response, ttsResponse.status, { error: 'Failed to synthesize speech' });
      return;
    }

    if (!ttsResponse.body) {
      sendJson(response, 502, { error: 'Empty audio stream.' });
      return;
    }

    response.writeHead(200, {
      'Cache-Control': 'no-store',
      'Content-Type': 'audio/mpeg',
    });

    if (typeof response.flushHeaders === 'function') {
      response.flushHeaders();
    }

    await pipeline(Readable.fromWeb(ttsResponse.body), response);

  } catch (error) {
    console.error('TTS Server error:', error);
    if (!response.headersSent) {
      sendJson(response, 500, { error: 'Internal server error' });
    }
  }
}

async function handleMimoSisterTts(env, text, response) {
  const apiKey = env.MIMO_API_KEY;
  const format = normalizeMimoTtsFormat(env.MIMO_TTS_FORMAT);
  const requestBody = buildMimoTtsRequestBody({
    format,
    model: normalizeMimoTtsModel(env.MIMO_TTS_MODEL),
    stylePrompt: normalizeMimoTtsStylePrompt(env.MIMO_TTS_STYLE_PROMPT),
    text,
    voicePrompt: normalizeMimoTtsVoicePrompt(env.MIMO_TTS_VOICE_PROMPT),
  });

  const ttsResponse = await fetch(`${normalizeMimoTtsBaseUrl(env.MIMO_API_BASE_URL).replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  const payloadText = await ttsResponse.text();
  let payload = {};

  try {
    payload = payloadText ? JSON.parse(payloadText) : {};
  } catch {
    console.error('MiMo TTS returned non-JSON content:', payloadText.slice(0, 420));
    sendJson(response, 502, { error: 'Failed to synthesize speech' });
    return;
  }

  if (!ttsResponse.ok) {
    console.error('MiMo TTS Error:', {
      error: payload?.error ?? payload,
      model: requestBody.model,
    });
    sendJson(response, ttsResponse.status, { error: 'Failed to synthesize speech' });
    return;
  }

  const audioData = extractMimoTtsAudioData(payload);
  if (!audioData) {
    console.error('MiMo TTS response did not include audio data:', payload);
    sendJson(response, 502, { error: 'Empty audio data.' });
    return;
  }

  const audioBuffer = Buffer.from(audioData, 'base64');
  response.writeHead(200, {
    'Cache-Control': 'no-store',
    'Content-Length': audioBuffer.byteLength,
    'Content-Type': getMimoTtsContentType(format),
  });
  response.end(audioBuffer);
}

async function servePreviewFile(pathname, response) {
  const distDirectory = resolve(root, 'dist');
  const safePath = pathname === '/' ? '/index.html' : pathname;
  const targetPath = resolve(distDirectory, `.${safePath}`);

  if (!targetPath.startsWith(distDirectory)) {
    sendText(response, 403, 'Forbidden');
    return;
  }

  try {
    const file = await readFile(targetPath);
    response.writeHead(200, {
      'Content-Type': contentTypes.get(extname(targetPath)) || 'application/octet-stream',
    });
    response.end(file);
  } catch {
    try {
      const indexFile = await readFile(resolve(distDirectory, 'index.html'));
      response.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
      });
      response.end(indexFile);
    } catch {
      sendText(response, 500, 'Preview build not found. Run npm run build first.');
    }
  }
}

function readRequestBody(request, maxBytes = 1_000_000) {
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

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  response.end(JSON.stringify(payload));
}

function sendText(response, statusCode, text) {
  response.writeHead(statusCode, {
    'Content-Type': 'text/plain; charset=utf-8',
  });
  response.end(text);
}

function sendRaw(response, statusCode, body, contentType) {
  response.writeHead(statusCode, {
    'Content-Type': contentType,
  });
  response.end(body);
}

async function readTtsText(request, requestUrl) {
  if (request.method === 'GET') {
    return requestUrl.searchParams.get('text')?.trim() || '';
  }

  const body = await readRequestBody(request);
  const payload = JSON.parse(body || '{}');
  return typeof payload?.text === 'string' ? payload.text.trim() : '';
}

function getRuntimeEnv() {
  return {
    ...loadEnv(isPreview ? 'production' : 'development', root, ''),
    ...process.env,
  };
}
