export const DEFAULT_MIMO_TTS_MODEL = 'mimo-v2.5-tts-voicedesign';
export const DEFAULT_MIMO_TTS_BASE_URL = 'https://api.xiaomimimo.com/v1';
export const DEFAULT_MIMO_TTS_FORMAT = 'wav';
export const DEFAULT_MIMO_TTS_VOICE_PROMPT =
  'Original voice design: a bright young female music producer, clear and sweet but not childish, lively and close, with a light stage-performance cadence, a little nervous excitement and soft tearfulness after winning an award. The voice should feel nimble, musical, warm, and slightly playful. Do not imitate any specific copyrighted character, official performance, or voice actor.';
export const DEFAULT_MIMO_TTS_STYLE_PROMPT =
  'Speak naturally for a private companion app: gentle, vivid, intimate, and concise. Keep Chinese pronunciation clear, with light musical rhythm and expressive sentence endings.';

export function normalizeMimoTtsBaseUrl(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_MIMO_TTS_BASE_URL;
}

export function normalizeMimoTtsFormat(value) {
  const trimmed = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return trimmed === 'wav' ? 'wav' : DEFAULT_MIMO_TTS_FORMAT;
}

export function normalizeMimoTtsModel(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_MIMO_TTS_MODEL;
}

export function normalizeMimoTtsText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

export function normalizeMimoTtsVoicePrompt(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_MIMO_TTS_VOICE_PROMPT;
}

export function normalizeMimoTtsStylePrompt(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_MIMO_TTS_STYLE_PROMPT;
}

export function getMimoTtsContentType(format) {
  return normalizeMimoTtsFormat(format) === 'wav' ? 'audio/wav' : 'audio/wav';
}

export function buildMimoTtsRequestBody({ format, model, stylePrompt, text, voicePrompt }) {
  const normalizedModel = normalizeMimoTtsModel(model);
  const normalizedText = normalizeMimoTtsText(text);
  const normalizedFormat = normalizeMimoTtsFormat(format);
  const messages = [
    {
      role: 'user',
      content: [normalizeMimoTtsVoicePrompt(voicePrompt), normalizeMimoTtsStylePrompt(stylePrompt)]
        .filter(Boolean)
        .join('\n\n'),
    },
    {
      role: 'assistant',
      content: normalizedText,
    },
  ];

  return {
    audio: {
      format: normalizedFormat,
    },
    messages,
    model: normalizedModel,
    stream: false,
  };
}

export function extractMimoTtsAudioData(payload) {
  const audioData = payload?.choices?.[0]?.message?.audio?.data;
  return typeof audioData === 'string' && audioData.trim() ? audioData.trim() : '';
}
