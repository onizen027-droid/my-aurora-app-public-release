export const DEFAULT_SILICONFLOW_TTS_MODEL = 'FunAudioLLM/CosyVoice2-0.5B';
export const DEFAULT_SILICONFLOW_TTS_VOICE = `${DEFAULT_SILICONFLOW_TTS_MODEL}:anna`;
const DEFAULT_SILICONFLOW_TTS_SPEED = 1;
const COSYVOICE_MODEL_PREFIX = 'FunAudioLLM/CosyVoice2-0.5B';
const COSYVOICE_STYLE_PROMPT = '自然聊天，轻声一点。<|endofprompt|>';

export function normalizeSiliconFlowTtsModel(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';

  if (!trimmed) {
    return DEFAULT_SILICONFLOW_TTS_MODEL;
  }

  if (trimmed === 'MOSS-TTSD-v0.5') {
    return 'fnlp/MOSS-TTSD-v0.5';
  }

  return trimmed;
}

export function normalizeSiliconFlowTtsVoice(value, model = DEFAULT_SILICONFLOW_TTS_MODEL) {
  const normalizedModel = normalizeSiliconFlowTtsModel(model);
  const trimmed = typeof value === 'string' ? value.trim() : '';

  if (!trimmed) {
    return normalizedModel === DEFAULT_SILICONFLOW_TTS_MODEL
      ? DEFAULT_SILICONFLOW_TTS_VOICE
      : `${normalizedModel}:anna`;
  }

  if (trimmed === 'MOSS-TTSD-v0.5:anna') {
    return normalizedModel === DEFAULT_SILICONFLOW_TTS_MODEL
      ? DEFAULT_SILICONFLOW_TTS_VOICE
      : 'fnlp/MOSS-TTSD-v0.5:anna';
  }

  if (trimmed.startsWith('MOSS-TTSD-v0.5:')) {
    const voiceName = trimmed.slice('MOSS-TTSD-v0.5:'.length) || 'anna';
    return normalizedModel === DEFAULT_SILICONFLOW_TTS_MODEL
      ? `${DEFAULT_SILICONFLOW_TTS_MODEL}:${voiceName}`
      : `fnlp/MOSS-TTSD-v0.5:${voiceName}`;
  }

  if (trimmed.startsWith('moss-')) {
    const voiceName = trimmed.slice('moss-'.length) || 'anna';
    return `${normalizedModel}:${voiceName}`;
  }

  if (!trimmed.includes(':')) {
    return `${normalizedModel}:${trimmed}`;
  }

  return trimmed;
}

export function normalizeSiliconFlowTtsInput(value, model = DEFAULT_SILICONFLOW_TTS_MODEL) {
  const normalizedModel = normalizeSiliconFlowTtsModel(model);
  const trimmed = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';

  if (!trimmed) {
    return '';
  }

  const normalizedText = trimmed
    .replace(/\s*([,.;!?，。！？、])\s*/g, '$1')
    .replace(/([,.;!?，。！？、]){2,}/g, '$1')
    .trim();

  if (!normalizedText) {
    return '';
  }

  if (normalizedModel.startsWith(COSYVOICE_MODEL_PREFIX)) {
    return `${COSYVOICE_STYLE_PROMPT}${normalizedText}`;
  }

  return normalizedText;
}

export function buildSiliconFlowTtsRequestBody({ model, text, voiceId, stream = false, responseFormat = 'wav' }) {
  const normalizedModel = normalizeSiliconFlowTtsModel(model);

  return {
    input: normalizeSiliconFlowTtsInput(text, normalizedModel),
    model: normalizedModel,
    response_format: responseFormat || 'wav',
    speed: DEFAULT_SILICONFLOW_TTS_SPEED,
    stream,
    voice: normalizeSiliconFlowTtsVoice(voiceId, normalizedModel),
  };
}
