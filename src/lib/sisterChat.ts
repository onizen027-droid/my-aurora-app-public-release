import type {
  ChatMessageRecord,
  MoneyRecordInput,
  MoneyType,
  WeightRecordInput,
} from './appData';
import {
  CHAT_HISTORY_LIMIT,
  MONEY_NOTE_MAX_LENGTH,
  MONEY_MAX_AMOUNT,
  WEIGHT_NOTE_MAX_LENGTH,
  WEIGHT_MIN,
  WEIGHT_MAX,
  ACTION_TARGET_ID_MAX_LENGTH,
  MEMORY_RECEIPT_MAX_LENGTH,
  MEMORY_TEXT_MAX_LENGTH,
  MUSIC_QUERY_MAX_LENGTH,
  MUSIC_PLAYLIST_NAME_MAX_LENGTH,
  MUSIC_CANDIDATE_MAX_LENGTH,
  MUSIC_CANDIDATES_LIMIT,
  MUSIC_REASON_MAX_LENGTH,
} from './constants';
import { getTodayDateString } from './date';
import { normalizeMoneyCategory } from './moneyCategories';

export { buildSisterReferenceContext, buildPreviousWindowSummary } from './sisterChatReference';

export type SisterMessageRole = 'assistant' | 'system' | 'user';
export type SisterMessageSource =
  | 'clarify'
  | 'fallback'
  | 'manual'
  | 'music'
  | 'money'
  | 'receipt'
  | 'wake'
  | 'welcome'
  | 'weight';
export type SisterActivityKind = 'weight' | 'money';
export type SisterModelProvider = 'deepseek' | 'mimo';

export interface SisterMessage {
  createdAt: string;
  id: string;
  imageAttachments?: ChatImageAttachment[];
  reasoningModelLabel?: string | null;
  reasoningText?: string | null;
  role: SisterMessageRole;
  source: SisterMessageSource;
  text: string;
}

export interface SisterActivityPayload {
  kind: SisterActivityKind;
  summary: string;
}

interface SisterRecordActionBase<TKind extends SisterActivityKind, TRecord> {
  kind: TKind;
  operation: 'create';
  receipt: string;
  record: TRecord;
}

interface SisterRecordDeleteActionBase<TKind extends SisterActivityKind> {
  kind: TKind;
  operation: 'delete';
  receipt: string;
  targetId: string;
}

interface SisterRecordUpdateActionBase<TKind extends SisterActivityKind, TRecord> {
  kind: TKind;
  operation: 'update';
  receipt: string;
  record: TRecord;
  targetId: string;
}

export type SisterRecordAction =
  | SisterRecordActionBase<'money', MoneyRecordInput>
  | SisterRecordActionBase<'weight', WeightRecordInput>
  | SisterRecordDeleteActionBase<'money'>
  | SisterRecordDeleteActionBase<'weight'>
  | SisterRecordUpdateActionBase<'money', MoneyRecordInput>
  | SisterRecordUpdateActionBase<'weight', WeightRecordInput>;

export interface SisterMemoryAction {
  operation: 'create';
  receipt: string;
  text: string;
}

export interface SisterMusicAction {
  autoplay: boolean;
  candidates: string[];
  operation: 'daily' | 'liked' | 'playlist' | 'recommend' | 'search';
  playlistId: number | null;
  playlistName: string;
  query: string;
  radio: boolean;
  radioSeed: string;
  reason: string;
  selectionMode: 'ask' | 'best';
}

export interface SisterApiResponse {
  action: SisterRecordAction | null;
  memoryAction: SisterMemoryAction | null;
  musicAction: SisterMusicAction | null;
  reasoningModelLabel: string | null;
  reasoning: string | null;
  reply: string;
}

export interface ChatImageAttachment {
  data: string;
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  name?: string;
}

export interface ApiMessage {
  imageAttachments?: ChatImageAttachment[];
  role: 'assistant' | 'user';
  text: string;
}

export interface SisterReferenceContext {
  musicContext?: unknown;
  moneyDeleteCandidates: SisterMoneyDeleteCandidate[];
  moneySummary: string | null;
  previousWindowSummary: string | null;
  todayMemory: string | null;
  weightDeleteCandidates: SisterWeightDeleteCandidate[];
  weightSummary: string | null;
}

export interface SisterMoneyDeleteCandidate {
  amount: number;
  category: string;
  createdAt: string | null;
  date: string;
  id: string;
  note: string;
  type: MoneyType;
}

export interface SisterWeightDeleteCandidate {
  createdAt: string | null;
  date: string;
  id: string;
  note: string;
  weight: number;
}

const REASONING_META_PREFIX = '__aurora_reasoning__:';

export function createMessage(
  role: SisterMessageRole,
  text: string,
  source: SisterMessageSource,
  options?: {
    createdAt?: string;
    id?: string;
    imageAttachments?: ChatImageAttachment[];
    reasoningModelLabel?: string | null;
    reasoningText?: string | null;
  },
) {
  return {
    createdAt: options?.createdAt || new Date().toISOString(),
    id: options?.id || crypto.randomUUID(),
    imageAttachments: options?.imageAttachments?.length ? options.imageAttachments : undefined,
    reasoningModelLabel: options?.reasoningModelLabel ?? null,
    reasoningText: options?.reasoningText ?? null,
    role,
    source,
    text,
  } satisfies SisterMessage;
}

export function getLatestAssistantMessage(messages: SisterMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'assistant') ?? null;
}

export function getTypingStatus() {
  return 'Aurora 正在思考...';
}

export function buildFallbackMessage(kind: SisterActivityKind | 'manual') {
  if (kind === 'weight') {
    return '哥哥，我刚刚卡了一下，不过这次体重我有盯着。';
  }

  if (kind === 'money') {
    return '欸我慢了半拍，不过这笔我刚刚有看到。';
  }

  return '哥哥，等等我，我刚刚一下子没跟上。';
}

export function buildSaveErrorMessage(kind: SisterActivityKind) {
  return kind === 'weight'
    ? '哥哥，这条体重我刚刚没记上，你再发我一次好不好？'
    : '哥哥，这笔账我刚刚没记上，你再发我一次好不好？';
}

export function buildActionErrorMessage(action: SisterRecordAction) {
  if (action.operation === 'delete') {
    return action.kind === 'weight'
      ? '哥哥，这条体重我刚刚没删掉，你去记录页看一下好不好？'
      : '哥哥，这笔账我刚刚没删掉，你去记录页看一下好不好？';
  }

  if (action.operation === 'update') {
    return action.kind === 'weight'
      ? '哥哥，这条体重我刚刚没改好，你去记录页看一下好不好？'
      : '哥哥，这笔账我刚刚没改好，你去记录页看一下好不好？';
  }

  return buildSaveErrorMessage(action.kind);
}

export function sleep(duration: number) {
  return new Promise((resolve) => window.setTimeout(resolve, duration));
}

export function toApiHistory(messages: SisterMessage[]): ApiMessage[] {
  const apiMessages = messages.filter(
    (message): message is SisterMessage & { role: 'assistant' | 'user' } => message.role !== 'system',
  ).slice(-CHAT_HISTORY_LIMIT);

  return apiMessages.map((message, index) => ({
    imageAttachments: index === apiMessages.length - 1 ? message.imageAttachments : undefined,
    role: message.role,
    text: message.text,
  }));
}

export function normalizeReplyPayload(payload: unknown): SisterApiResponse {
  const recordAction = normalizeRecordAction((payload as { action?: unknown } | null)?.action);
  const memoryAction = normalizeMemoryAction((payload as { memoryAction?: unknown; memory?: unknown } | null)?.memoryAction ?? (payload as { memory?: unknown } | null)?.memory);
  const musicAction = normalizeMusicAction((payload as { musicAction?: unknown } | null)?.musicAction);
  const reasoning = normalizeReasoning((payload as { reasoning?: unknown } | null)?.reasoning);
  const reasoningModelLabel = normalizeReasoningModelLabel(
    (payload as { reasoningModel?: unknown; reasoningModelLabel?: unknown } | null)?.reasoningModelLabel ??
      (payload as { reasoningModel?: unknown } | null)?.reasoningModel,
  );
  const reply = normalizeReply((payload as { reply?: unknown } | null)?.reply);

  if (!reply) {
    throw new Error('Aurora 现在没有回上来。');
  }

  return {
    action: recordAction,
    memoryAction,
    musicAction,
    reasoning,
    reasoningModelLabel,
    reply,
  };
}

export function fromStoredMessage(record: ChatMessageRecord): SisterMessage {
  const parsedReasoning = parseStoredReasoning(record.reasoningText);

  return {
    createdAt: record.createdAt,
    id: record.id,
    reasoningModelLabel: parsedReasoning.modelLabel,
    reasoningText: parsedReasoning.text,
    role: record.role,
    source: (record.source || 'manual') as SisterMessageSource,
    text: record.text,
  };
}

export function serializeReasoningForStorage(reasoningText?: string | null, reasoningModelLabel?: string | null) {
  const normalizedReasoningText = normalizeReply(reasoningText);
  const normalizedReasoningModelLabel = normalizeReasoningModelLabel(reasoningModelLabel);

  if (!normalizedReasoningText && !normalizedReasoningModelLabel) {
    return null;
  }

  if (!normalizedReasoningModelLabel && normalizedReasoningText) {
    return normalizedReasoningText;
  }

  return `${REASONING_META_PREFIX}${JSON.stringify({
    modelLabel: normalizedReasoningModelLabel,
    text: normalizedReasoningText || null,
    version: 3,
  })}`;
}

export function isSameMessageSet(left: SisterMessage[], right: SisterMessage[]) {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((message, index) => {
    const candidate = right[index];
    return (
      candidate &&
      message.id === candidate.id &&
      message.createdAt === candidate.createdAt &&
      message.reasoningModelLabel === candidate.reasoningModelLabel &&
      message.reasoningText === candidate.reasoningText &&
      message.role === candidate.role &&
      message.source === candidate.source &&
      message.text === candidate.text
    );
  });
}

export function upsertMessage(messages: SisterMessage[], nextMessage: SisterMessage) {
  const nextMessages = [...messages];
  const existingIndex = nextMessages.findIndex((message) => message.id === nextMessage.id);

  if (existingIndex >= 0) {
    nextMessages[existingIndex] = nextMessage;
  } else {
    nextMessages.push(nextMessage);
  }

  return nextMessages.sort(
    (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
  );
}

function normalizeReply(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeReasoning(value: unknown) {
  if (typeof value !== 'string') {
    return null;
  }

  const cleaned = value.trim();
  return cleaned ? cleaned : null;
}

function normalizeReasoningModelLabel(value: unknown) {
  if (typeof value !== 'string') {
    return null;
  }

  const cleaned = value.trim();
  return cleaned ? cleaned : null;
}

function parseStoredReasoning(value: string | null) {
  const normalizedValue = normalizeReasoning(value);

  if (!normalizedValue) {
    return {
      modelLabel: null,
      text: null,
    };
  }

  if (!normalizedValue.startsWith(REASONING_META_PREFIX)) {
    return {
      modelLabel: null,
      text: normalizedValue,
    };
  }

  try {
    const payload = JSON.parse(normalizedValue.slice(REASONING_META_PREFIX.length)) as {
      modelLabel?: unknown;
      text?: unknown;
    };

    return {
      modelLabel: normalizeReasoningModelLabel(payload.modelLabel),
      text: normalizeReasoning(payload.text),
    };
  } catch {
    return {
      modelLabel: null,
      text: normalizedValue,
    };
  }
}

function normalizeRecordAction(value: unknown): SisterRecordAction | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    kind?: unknown;
    operation?: unknown;
    receipt?: unknown;
    record?: unknown;
    targetId?: unknown;
  };

  const receipt = typeof candidate.receipt === 'string' ? candidate.receipt.trim() : '';
  if (!receipt) {
    return null;
  }

  const operation =
    candidate.operation === 'delete' ? 'delete' : candidate.operation === 'update' ? 'update' : 'create';

  if (candidate.kind === 'money') {
    if (operation === 'delete') {
      const targetId = normalizeActionTargetId(candidate.targetId);
      return targetId ? { kind: 'money', operation: 'delete', receipt, targetId } : null;
    }

    const record = normalizeMoneyRecord(candidate.record);
    if (operation === 'update') {
      const targetId = normalizeActionTargetId(candidate.targetId);
      return targetId && record ? { kind: 'money', operation: 'update', receipt, record, targetId } : null;
    }

    return record ? { kind: 'money', operation: 'create', receipt, record } : null;
  }

  if (candidate.kind === 'weight') {
    if (operation === 'delete') {
      const targetId = normalizeActionTargetId(candidate.targetId);
      return targetId ? { kind: 'weight', operation: 'delete', receipt, targetId } : null;
    }

    const record = normalizeWeightRecord(candidate.record);
    if (operation === 'update') {
      const targetId = normalizeActionTargetId(candidate.targetId);
      return targetId && record ? { kind: 'weight', operation: 'update', receipt, record, targetId } : null;
    }

    return record ? { kind: 'weight', operation: 'create', receipt, record } : null;
  }

  return null;
}

function normalizeActionTargetId(value: unknown) {
  if (typeof value !== 'string') {
    return '';
  }

  const cleaned = value.trim();
  return cleaned && cleaned.length <= ACTION_TARGET_ID_MAX_LENGTH && !/\s/.test(cleaned) ? cleaned : '';
}

function normalizeMemoryAction(value: unknown): SisterMemoryAction | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    content?: unknown;
    memory?: unknown;
    operation?: unknown;
    receipt?: unknown;
    text?: unknown;
  };
  const rawText = candidate.text ?? candidate.memory ?? candidate.content;
  const text = typeof rawText === 'string' ? rawText.trim().replace(/\s+/g, ' ').slice(0, MEMORY_TEXT_MAX_LENGTH) : '';

  if (candidate.operation !== 'create' || !text) {
    return null;
  }

  const receipt =
    typeof candidate.receipt === 'string' && candidate.receipt.trim()
      ? candidate.receipt.trim().slice(0, MEMORY_RECEIPT_MAX_LENGTH)
      : `已记长期记忆 · ${text}`;

  return {
    operation: 'create',
    receipt,
    text,
  };
}

function normalizeMusicAction(value: unknown): SisterMusicAction | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    autoplay?: unknown;
    candidates?: unknown;
    operation?: unknown;
    playlistId?: unknown;
    playlistName?: unknown;
    query?: unknown;
    radio?: unknown;
    radioSeed?: unknown;
    reason?: unknown;
    selectionMode?: unknown;
    type?: unknown;
  };
  const rawOperation = candidate.operation ?? candidate.type;
  const operation =
    rawOperation === 'daily' ||
    rawOperation === 'liked' ||
    rawOperation === 'playlist' ||
    rawOperation === 'recommend' ||
    rawOperation === 'search'
      ? rawOperation
      : null;

  if (!operation) {
    return null;
  }

  const query = normalizeMusicText(candidate.query, MUSIC_QUERY_MAX_LENGTH);
  const playlistName = normalizeMusicText(candidate.playlistName, MUSIC_PLAYLIST_NAME_MAX_LENGTH);
  const candidates = Array.isArray(candidate.candidates)
    ? candidate.candidates
        .map((item) => normalizeMusicText(item, MUSIC_CANDIDATE_MAX_LENGTH))
        .filter(Boolean)
        .slice(0, MUSIC_CANDIDATES_LIMIT)
    : [];
  const playlistId = Number(candidate.playlistId);
  const normalizedPlaylistId = Number.isFinite(playlistId) && playlistId > 0 ? playlistId : null;

  if ((operation === 'search' || operation === 'recommend') && !query && candidates.length === 0) {
    return null;
  }

  if (operation === 'playlist' && !playlistName && !query && !normalizedPlaylistId) {
    return null;
  }

  return {
    autoplay: candidate.autoplay !== false,
    candidates,
    operation,
    playlistId: normalizedPlaylistId,
    playlistName,
    query,
    radio: candidate.radio === true,
    radioSeed: normalizeMusicText(candidate.radioSeed, MUSIC_REASON_MAX_LENGTH),
    reason: normalizeMusicText(candidate.reason, MUSIC_REASON_MAX_LENGTH),
    selectionMode: candidate.selectionMode === 'ask' ? 'ask' : 'best',
  };
}

function normalizeMusicText(value: unknown, maxLength: number) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, maxLength) : '';
}

function normalizeMoneyRecord(value: unknown): MoneyRecordInput | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    amount?: unknown;
    category?: unknown;
    date?: unknown;
    note?: unknown;
    type?: unknown;
  };

  const amount = Number(candidate.amount);
  const date = normalizeDate(candidate.date);
  const note = typeof candidate.note === 'string' ? candidate.note.trim().slice(0, MONEY_NOTE_MAX_LENGTH) : '';
  const type = candidate.type === 'income' ? 'income' : candidate.type === 'expense' ? 'expense' : null;

  if (!Number.isFinite(amount) || amount <= 0 || amount > MONEY_MAX_AMOUNT || !type) {
    return null;
  }

  return {
    amount: Number(amount.toFixed(2)),
    category: normalizeMoneyCategory(type, typeof candidate.category === 'string' ? candidate.category : '', note),
    date,
    note,
    type,
  };
}

function normalizeWeightRecord(value: unknown): WeightRecordInput | null {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const candidate = value as {
    date?: unknown;
    note?: unknown;
    weight?: unknown;
  };

  const weight = Number(candidate.weight);
  if (!Number.isFinite(weight) || weight < WEIGHT_MIN || weight > WEIGHT_MAX) {
    return null;
  }

  return {
    date: normalizeDate(candidate.date),
    note: typeof candidate.note === 'string' ? candidate.note.trim().slice(0, WEIGHT_NOTE_MAX_LENGTH) : '',
    weight: Number(weight.toFixed(1)),
  };
}

function normalizeDate(value: unknown) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : getTodayDateString();
}

export function clipReferenceLine(value: string, maxLength: number) {
  const cleaned = value.replace(/\s+/g, ' ').trim();

  if (cleaned.length <= maxLength) {
    return cleaned;
  }

  return `${cleaned.slice(0, maxLength - 1)}…`;
}
