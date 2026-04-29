import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  buildSiliconFlowTtsRequestBody,
  normalizeSiliconFlowTtsModel,
  normalizeSiliconFlowTtsVoice,
} from '../server/siliconFlowTts.mjs';
import {
  buildMimoTtsRequestBody,
  extractMimoTtsAudioData,
  getMimoTtsContentType,
  normalizeMimoTtsBaseUrl,
  normalizeMimoTtsFormat,
  normalizeMimoTtsModel,
  normalizeMimoTtsStylePrompt,
  normalizeMimoTtsVoicePrompt,
} from '../server/mimoTts.mjs';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const ttsText = readTtsText(req);
    if (!ttsText) {
      return res.status(400).json({ error: 'Missing text parameter' });
    }

    if (process.env.MIMO_API_KEY) {
      return handleMimoTts(req, res, ttsText);
    }

    const apiKey = process.env.SILICONFLOW_API_KEY;
    const model = normalizeSiliconFlowTtsModel(process.env.SILICONFLOW_TTS_MODEL);
    const voiceId = normalizeSiliconFlowTtsVoice(process.env.SILICONFLOW_VOICE, model);

    if (!apiKey) {
      return res.status(500).json({ error: 'TTS API key not configured' });
    }

    const requestBody = buildSiliconFlowTtsRequestBody({
      model,
      text: ttsText,
      voiceId,
      stream: true,
      responseFormat: 'mp3',
    });

    const response = await fetch('https://api.siliconflow.cn/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error('SiliconFlow TTS Error:', {
        errorText,
        model: requestBody.model,
        voiceId: requestBody.voice,
      });
      return res.status(response.status).json({ error: 'Failed to synthesize speech' });
    }

    if (!response.body) {
      return res.status(502).json({ error: 'Empty audio stream.' });
    }

    res.statusCode = 200;
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'audio/mpeg');

    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    await pipeline(Readable.fromWeb(response.body), res);

  } catch (error) {
    console.error('TTS Server error:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error' });
      return;
    }

    res.destroy(error instanceof Error ? error : undefined);
  }
}

async function handleMimoTts(req, res, text) {
  const format = normalizeMimoTtsFormat(process.env.MIMO_TTS_FORMAT);
  const requestBody = buildMimoTtsRequestBody({
    format,
    model: normalizeMimoTtsModel(process.env.MIMO_TTS_MODEL),
    stylePrompt: normalizeMimoTtsStylePrompt(process.env.MIMO_TTS_STYLE_PROMPT),
    text,
    voicePrompt: normalizeMimoTtsVoicePrompt(process.env.MIMO_TTS_VOICE_PROMPT),
  });

  const response = await fetch(`${normalizeMimoTtsBaseUrl(process.env.MIMO_API_BASE_URL).replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'api-key': process.env.MIMO_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  const payloadText = await response.text();
  let payload = {};

  try {
    payload = payloadText ? JSON.parse(payloadText) : {};
  } catch {
    console.error('MiMo TTS returned non-JSON content:', payloadText.slice(0, 420));
    return res.status(502).json({ error: 'Failed to synthesize speech' });
  }

  if (!response.ok) {
    console.error('MiMo TTS Error:', {
      error: payload?.error ?? payload,
      model: requestBody.model,
    });
    return res.status(response.status).json({ error: 'Failed to synthesize speech' });
  }

  const audioData = extractMimoTtsAudioData(payload);
  if (!audioData) {
    console.error('MiMo TTS response did not include audio data:', payload);
    return res.status(502).json({ error: 'Empty audio data.' });
  }

  const audioBuffer = Buffer.from(audioData, 'base64');
  res.statusCode = 200;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Length', audioBuffer.byteLength);
  res.setHeader('Content-Type', getMimoTtsContentType(format));
  res.end(audioBuffer);
}

function readTtsText(req) {
  if (req.method === 'GET') {
    const queryText = Array.isArray(req.query?.text) ? req.query.text[0] : req.query?.text;
    return typeof queryText === 'string' ? queryText.trim() : '';
  }

  if (typeof req.body === 'string') {
    try {
      const parsedBody = JSON.parse(req.body);
      return typeof parsedBody?.text === 'string' ? parsedBody.text.trim() : '';
    } catch {
      return '';
    }
  }

  return typeof req.body?.text === 'string' ? req.body.text.trim() : '';
}
