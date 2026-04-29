import { hasSupabaseConfig, supabase } from '../supabase';
import { normalizeMoneyCategory } from './moneyCategories';
import {
  DAILY_SUMMARY_BODY_MAX_LENGTH,
  DAILY_SUMMARY_HIGHLIGHT_MAX_LENGTH,
  DAILY_SUMMARY_HIGHLIGHTS_LIMIT,
  DAILY_SUMMARY_MOOD_MAX_LENGTH,
  DAILY_SUMMARY_TITLE_MAX_LENGTH,
  MEMORY_TEXT_MAX_LENGTH,
} from './constants';

export type StorageMode = 'cloud' | 'local';
export type MoneyType = 'income' | 'expense';
export type ChatMessageRole = 'assistant' | 'system' | 'user';

export interface ChatMessageRecord {
  conversationKey: string;
  createdAt: string;
  id: string;
  reasoningText: string | null;
  role: ChatMessageRole;
  source: string;
  text: string;
}

export interface ChatMessageRecordInput {
  conversationKey?: string;
  createdAt: string;
  id: string;
  reasoningText?: string | null;
  role: ChatMessageRole;
  source: string;
  text: string;
}

export interface WeightRecord {
  id: string;
  createdAt: string | null;
  date: string;
  weight: number;
  note: string;
}

export interface WeightRecordInput {
  date: string;
  weight: number;
  note: string;
}

export interface MoneyRecord {
  id: string;
  createdAt: string | null;
  date: string;
  amount: number;
  type: MoneyType;
  category: string;
  note: string;
}

export interface MoneyRecordInput {
  date: string;
  amount: number;
  type: MoneyType;
  category: string;
  note: string;
}

export interface MemoryRecord {
  id: string;
  createdAt: string;
  text: string;
}

export interface DailySummaryRecord {
  body: string;
  createdAt: string;
  date: string;
  highlights: string[];
  id: string;
  mood: string;
  title: string;
  updatedAt: string;
}

export interface DailySummaryInput {
  body: string;
  date: string;
  highlights: string[];
  mood: string;
  title: string;
}

interface SupabaseRow {
  [key: string]: unknown;
}

interface DatedRecordConfig<TRecord extends { id: string; date: string; createdAt: string | null }, TInput> {
  tableName: string;
  storageKey: string;
  changedEvent: string;
  normalize: (raw: Record<string, unknown>) => TRecord;
  prepareInput: (input: TInput) => Record<string, unknown>;
  logPrefix: string;
}

const WEIGHT_STORAGE_KEY = 'mine.weight-records';
const MONEY_STORAGE_KEY = 'mine.money-records';
const CHAT_STORAGE_KEY = 'mine.chat-messages';
const MEMORY_STORAGE_KEY = 'mine.long-term-memories';
const DAILY_SUMMARY_STORAGE_KEY = 'mine.daily-summaries';

export const WEIGHT_RECORDS_CHANGED_EVENT = 'mine.weight-records-changed';
export const MONEY_RECORDS_CHANGED_EVENT = 'mine.money-records-changed';
export const MEMORY_RECORDS_CHANGED_EVENT = 'mine.memory-records-changed';
export const DAILY_SUMMARIES_CHANGED_EVENT = 'mine.daily-summaries-changed';
export const storageMode: StorageMode = hasSupabaseConfig ? 'cloud' : 'local';

export function sortRecordsByDate<T extends { createdAt?: string | null; date: string; id: string }>(records: T[]) {
  return [...records].sort(
    (left, right) =>
      left.date.localeCompare(right.date) ||
      (left.createdAt ?? '').localeCompare(right.createdAt ?? '') ||
      left.id.localeCompare(right.id),
  );
}

function canUseLocalStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readLocalRecords<T>(key: string) {
  if (!canUseLocalStorage()) {
    return [] as T[];
  }

  try {
    const rawValue = window.localStorage.getItem(key);
    if (!rawValue) {
      return [] as T[];
    }

    const parsedValue = JSON.parse(rawValue);
    return Array.isArray(parsedValue) ? (parsedValue as T[]) : ([] as T[]);
  } catch {
    return [] as T[];
  }
}

function writeLocalRecords<T>(key: string, records: T[]) {
  if (!canUseLocalStorage()) {
    return;
  }

  window.localStorage.setItem(key, JSON.stringify(records));
}

function emitWindowEvent(eventName: string) {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new CustomEvent(eventName));
}

function emitMemoryRecordsChanged() {
  emitWindowEvent(MEMORY_RECORDS_CHANGED_EVENT);
}

function emitDailySummariesChanged() {
  emitWindowEvent(DAILY_SUMMARIES_CHANGED_EVENT);
}

function createLocalId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function requireSupabase() {
  if (!supabase) {
    throw new Error('云端服务未初始化。');
  }
  return supabase;
}

function createDatedRecordCrud<TRecord extends { id: string; date: string; createdAt: string | null }, TInput>(
  config: DatedRecordConfig<TRecord, TInput>,
) {
  function emit() {
    emitWindowEvent(config.changedEvent);
  }

  async function fetchAll(): Promise<TRecord[]> {
    if (storageMode === 'local') {
      return sortRecordsByDate(
        readLocalRecords<TRecord>(config.storageKey).map((record) => config.normalize(record as unknown as Record<string, unknown>)),
      );
    }

    const client = requireSupabase();
    const { data, error } = await client
      .from(config.tableName)
      .select('*')
      .order('date', { ascending: true });

    if (error) {
      throw error;
    }

    return sortRecordsByDate(
      (data ?? []).map((row) => config.normalize(row as Record<string, unknown>)),
    );
  }

  async function add(input: TInput): Promise<TRecord> {
    const payload = config.prepareInput(input);

    if (storageMode === 'local') {
      const record = config.normalize({
        ...payload,
        createdAt: new Date().toISOString(),
        id: createLocalId(),
      });
      const records = sortRecordsByDate([...readLocalRecords<TRecord>(config.storageKey), record]);
      writeLocalRecords(config.storageKey, records);
      emit();
      return record;
    }

    const client = requireSupabase();
    const { data, error } = await client
      .from(config.tableName)
      .insert(payload)
      .select('*')
      .single();

    if (error) {
      throw error;
    }

    const savedRecord = config.normalize(data as Record<string, unknown>);
    emit();
    return savedRecord;
  }

  async function remove(id: string): Promise<void> {
    if (storageMode === 'local') {
      const existingRecords = readLocalRecords<TRecord>(config.storageKey);
      const records = existingRecords.filter((record) => record.id !== id);
      if (records.length === existingRecords.length) {
        throw new Error('无法在本地找到该记录，可能已被删除。');
      }

      writeLocalRecords(config.storageKey, records);
      emit();
      return;
    }

    const client = requireSupabase();
    const { error, count } = await client
      .from(config.tableName)
      .delete({ count: 'exact' })
      .eq('id', id);

    if (error) {
      console.error(`Delete ${config.logPrefix} error:`, error);
      throw error;
    }

    if (count === 0) {
      console.warn(`${config.logPrefix} with id ${id} not found for deletion.`);
      throw new Error('无法在云端找到该记录，可能已被删除。');
    }

    emit();
  }

  async function update(id: string, input: TInput): Promise<TRecord | null> {
    const payload = config.prepareInput(input);

    if (storageMode === 'local') {
      const existingRecords = readLocalRecords<TRecord>(config.storageKey).map((item) =>
        config.normalize(item as unknown as Record<string, unknown>),
      );
      let didUpdate = false;
      const records = existingRecords.map((item) => {
        if (item.id !== id) {
          return item;
        }

        didUpdate = true;
        return config.normalize({
          ...item,
          ...payload,
          id: item.id,
          createdAt: item.createdAt,
        });
      });

      if (!didUpdate) {
        throw new Error('无法在本地找到该记录，可能已被删除。');
      }

      writeLocalRecords(config.storageKey, sortRecordsByDate(records));
      emit();
      return records.find((item) => item.id === id) ?? null;
    }

    const client = requireSupabase();
    const { data, error } = await client
      .from(config.tableName)
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      console.error(`Update ${config.logPrefix} error:`, error);
      throw error;
    }

    const savedRecord = config.normalize(data as Record<string, unknown>);
    emit();
    return savedRecord;
  }

  return { fetchAll, add, remove, update };
}

function normalizeWeightRecord(record: Record<string, unknown>): WeightRecord {
  return {
    id: String(record.id),
    createdAt: (record.createdAt as string | null) ?? (record.created_at as string | null) ?? null,
    date: String(record.date),
    weight: Number(record.weight) || 0,
    note: String(record.note ?? ''),
  };
}

function normalizeMoneyRecord(record: Record<string, unknown>): MoneyRecord {
  const type = record.type as MoneyType;
  const note = String(record.note ?? '');
  return {
    id: String(record.id),
    createdAt: (record.createdAt as string | null) ?? (record.created_at as string | null) ?? null,
    date: String(record.date),
    amount: Number(record.amount) || 0,
    type,
    category: normalizeMoneyCategory(type, String(record.category ?? ''), note),
    note,
  };
}

function normalizeMoneyRecordInput(record: MoneyRecordInput): Record<string, unknown> {
  return {
    date: record.date,
    amount: Number(record.amount) || 0,
    type: record.type,
    category: normalizeMoneyCategory(record.type, record.category, record.note),
    note: record.note ?? '',
  };
}

const weightCrud = createDatedRecordCrud<WeightRecord, WeightRecordInput>({
  tableName: 'weight_records',
  storageKey: WEIGHT_STORAGE_KEY,
  changedEvent: WEIGHT_RECORDS_CHANGED_EVENT,
  normalize: normalizeWeightRecord,
  prepareInput: (input) => ({ ...input }),
  logPrefix: 'weight record',
});

const moneyCrud = createDatedRecordCrud<MoneyRecord, MoneyRecordInput>({
  tableName: 'money_records',
  storageKey: MONEY_STORAGE_KEY,
  changedEvent: MONEY_RECORDS_CHANGED_EVENT,
  normalize: normalizeMoneyRecord,
  prepareInput: normalizeMoneyRecordInput,
  logPrefix: 'money record',
});

export const fetchWeightRecords = () => weightCrud.fetchAll();
export const addWeightRecord = (record: WeightRecordInput) => weightCrud.add(record);
export const deleteWeightRecord = (id: string) => weightCrud.remove(id);
export const updateWeightRecord = (id: string, record: WeightRecordInput) => weightCrud.update(id, record);

export const fetchMoneyRecords = () => moneyCrud.fetchAll();
export const addMoneyRecord = (record: MoneyRecordInput) => moneyCrud.add(record);
export const deleteMoneyRecord = (id: string) => moneyCrud.remove(id);
export const updateMoneyRecord = (id: string, record: MoneyRecordInput) => moneyCrud.update(id, record);

function normalizeChatMessageRecord(
  record: Partial<ChatMessageRecord> & Pick<ChatMessageRecord, 'id' | 'createdAt' | 'role' | 'source' | 'text'>,
) {
  return {
    conversationKey: record.conversationKey ?? 'default',
    createdAt: record.createdAt,
    id: record.id,
    reasoningText: record.reasoningText ?? null,
    role: record.role,
    source: record.source,
    text: record.text,
  } satisfies ChatMessageRecord;
}

function normalizeMemoryRecord(record: Partial<MemoryRecord> & Pick<MemoryRecord, 'id' | 'text'>) {
  return {
    createdAt: record.createdAt ?? new Date().toISOString(),
    id: record.id,
    text: record.text.trim().slice(0, MEMORY_TEXT_MAX_LENGTH),
  } satisfies MemoryRecord;
}

function normalizeDailySummaryRecord(record: Partial<DailySummaryRecord> & Pick<DailySummaryRecord, 'date' | 'id'>) {
  const now = new Date().toISOString();
  const rawHighlights = Array.isArray(record.highlights) ? record.highlights : [];

  return {
    body: String(record.body ?? '').trim().slice(0, DAILY_SUMMARY_BODY_MAX_LENGTH),
    createdAt: record.createdAt ?? now,
    date: record.date,
    highlights: rawHighlights
      .map((highlight) => String(highlight).trim().replace(/\s+/g, ' ').slice(0, DAILY_SUMMARY_HIGHLIGHT_MAX_LENGTH))
      .filter(Boolean)
      .slice(0, DAILY_SUMMARY_HIGHLIGHTS_LIMIT),
    id: record.id,
    mood: String(record.mood ?? '').trim().replace(/\s+/g, ' ').slice(0, DAILY_SUMMARY_MOOD_MAX_LENGTH),
    title: String(record.title ?? '').trim().replace(/\s+/g, ' ').slice(0, DAILY_SUMMARY_TITLE_MAX_LENGTH),
    updatedAt: record.updatedAt ?? record.createdAt ?? now,
  } satisfies DailySummaryRecord;
}

function sortChatMessages(records: ChatMessageRecord[]) {
  return [...records].sort(
    (left, right) =>
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

function isVisibleChatMessage(record: ChatMessageRecord) {
  return record.source !== 'summary' && record.source !== 'welcome';
}

function mapSupabaseChatRecord(row: SupabaseRow, fallbackConversationKey = 'default'): ChatMessageRecord {
  return normalizeChatMessageRecord({
    conversationKey: (row.conversation_key as string) ?? fallbackConversationKey,
    createdAt: row.created_at as string,
    id: row.id as string,
    reasoningText: (row.reasoning_text as string | null) ?? null,
    role: row.role as ChatMessageRole,
    source: row.source as string,
    text: row.text as string,
  });
}

function mapSupabaseMemoryRecord(row: SupabaseRow): MemoryRecord {
  return normalizeMemoryRecord({
    createdAt: row.created_at as string,
    id: row.id as string,
    text: row.text as string,
  });
}

function mapSupabaseDailySummaryRecord(row: SupabaseRow): DailySummaryRecord {
  return normalizeDailySummaryRecord({
    body: row.body as string,
    createdAt: row.created_at as string,
    date: row.summary_date as string,
    highlights: Array.isArray(row.highlights) ? (row.highlights as string[]) : [],
    id: row.id as string,
    mood: row.mood as string,
    title: row.title as string,
    updatedAt: row.updated_at as string,
  });
}

export async function fetchChatMessages(conversationKey = 'default') {
  if (storageMode === 'local') {
    return sortChatMessages(
      readLocalRecords<ChatMessageRecord>(CHAT_STORAGE_KEY)
        .map((record) => normalizeChatMessageRecord(record))
        .filter(
          (record) => record.conversationKey === conversationKey && isVisibleChatMessage(record),
        ),
    );
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('chat_messages')
    .select('*')
    .eq('conversation_key', conversationKey)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return sortChatMessages(
    (data ?? []).map((row) => mapSupabaseChatRecord(row, conversationKey)).filter((record) => isVisibleChatMessage(record)),
  );
}

export async function fetchChatMessageBySource(conversationKey = 'default', source: string) {
  if (storageMode === 'local') {
    const record =
      sortChatMessages(
        readLocalRecords<ChatMessageRecord>(CHAT_STORAGE_KEY)
          .map((item) => normalizeChatMessageRecord(item))
          .filter((item) => item.conversationKey === conversationKey && item.source === source),
      ).at(-1) ?? null;

    return record;
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('chat_messages')
    .select('*')
    .eq('conversation_key', conversationKey)
    .eq('source', source)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) {
    throw error;
  }

  const record = data?.[0];
  if (!record) {
    return null;
  }

  return mapSupabaseChatRecord(record, conversationKey);
}

export async function saveChatMessage(record: ChatMessageRecordInput) {
  const normalizedRecord = normalizeChatMessageRecord({
    conversationKey: record.conversationKey ?? 'default',
    createdAt: record.createdAt,
    id: record.id,
    reasoningText: record.reasoningText ?? null,
    role: record.role,
    source: record.source,
    text: record.text,
  });

  if (storageMode === 'local') {
    const existingRecords = readLocalRecords<ChatMessageRecord>(CHAT_STORAGE_KEY).map((item) =>
      normalizeChatMessageRecord(item),
    );
    const nextRecords = [
      ...existingRecords.filter((item) => item.id !== normalizedRecord.id),
      normalizedRecord,
    ];
    writeLocalRecords(CHAT_STORAGE_KEY, sortChatMessages(nextRecords));
    return normalizedRecord;
  }

  const client = requireSupabase();
  const payload = {
    conversation_key: normalizedRecord.conversationKey,
    created_at: normalizedRecord.createdAt,
    id: normalizedRecord.id,
    reasoning_text: normalizedRecord.reasoningText,
    role: normalizedRecord.role,
    source: normalizedRecord.source,
    text: normalizedRecord.text,
  };

  const { data, error } = await client
    .from('chat_messages')
    .upsert(payload)
    .select('*')
    .single();

  if (error) {
    throw error;
  }

  return mapSupabaseChatRecord(data, normalizedRecord.conversationKey);
}

export async function fetchMemoryRecords() {
  if (storageMode === 'local') {
    return readLocalRecords<MemoryRecord>(MEMORY_STORAGE_KEY)
      .map((record) => normalizeMemoryRecord(record))
      .filter((record) => record.text)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('memory_records')
    .select('id,created_at,text')
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? [])
    .map((record) => mapSupabaseMemoryRecord(record))
    .filter((record) => record.text)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
}

export async function addMemoryRecord(text: string) {
  const cleanedText = text.trim().replace(/\s+/g, ' ').slice(0, MEMORY_TEXT_MAX_LENGTH);
  if (!cleanedText) {
    throw new Error('记忆不能为空。');
  }

  const existingRecords = await fetchMemoryRecords();
  const existingRecord = existingRecords.find((record) => record.text.toLowerCase() === cleanedText.toLowerCase());
  if (existingRecord) {
    return existingRecord;
  }

  if (storageMode !== 'local') {
    const client = requireSupabase();
    const { data, error } = await client
      .from('memory_records')
      .insert({ text: cleanedText })
      .select('id,created_at,text')
      .single();

    if (error) {
      throw error;
    }

    const record = mapSupabaseMemoryRecord(data);
    emitMemoryRecordsChanged();
    return record;
  }

  const record = normalizeMemoryRecord({
    createdAt: new Date().toISOString(),
    id: createLocalId(),
    text: cleanedText,
  });
  const records = [...existingRecords, record];
  writeLocalRecords(MEMORY_STORAGE_KEY, records);
  emitMemoryRecordsChanged();
  return record;
}

export async function deleteMemoryRecord(id: string) {
  if (storageMode !== 'local') {
    const client = requireSupabase();
    const { error, count } = await client
      .from('memory_records')
      .delete({ count: 'exact' })
      .eq('id', id);

    if (error) {
      throw error;
    }

    if (count === 0) {
      throw new Error('无法找到这条记忆，可能已被删除。');
    }

    emitMemoryRecordsChanged();
    return;
  }

  const existingRecords = await fetchMemoryRecords();
  const records = existingRecords.filter((record) => record.id !== id);
  if (records.length === existingRecords.length) {
    throw new Error('无法找到这条记忆，可能已被删除。');
  }

  writeLocalRecords(MEMORY_STORAGE_KEY, records);
  emitMemoryRecordsChanged();
}

function sortDailySummaries(records: DailySummaryRecord[]) {
  return [...records].sort((left, right) => left.date.localeCompare(right.date) || left.id.localeCompare(right.id));
}

function normalizeDailySummaryInput(input: DailySummaryInput) {
  const normalized = normalizeDailySummaryRecord({
    ...input,
    createdAt: new Date().toISOString(),
    id: 'pending',
    updatedAt: new Date().toISOString(),
  });

  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.date)) {
    throw new Error('总结日期格式不正确。');
  }

  if (!normalized.title || !normalized.body) {
    throw new Error('总结内容不完整。');
  }

  return {
    body: normalized.body,
    date: normalized.date,
    highlights: normalized.highlights,
    mood: normalized.mood,
    title: normalized.title,
  };
}

export async function fetchDailySummaryRecords() {
  if (storageMode === 'local') {
    return sortDailySummaries(
      readLocalRecords<DailySummaryRecord>(DAILY_SUMMARY_STORAGE_KEY)
        .map((record) => normalizeDailySummaryRecord(record))
        .filter((record) => record.date && record.title && record.body),
    );
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('daily_summaries')
    .select('id,summary_date,title,mood,body,highlights,created_at,updated_at')
    .order('summary_date', { ascending: true });

  if (error) {
    throw error;
  }

  return sortDailySummaries(
    (data ?? []).map((record) => mapSupabaseDailySummaryRecord(record)).filter((record) => record.title && record.body),
  );
}

export async function fetchDailySummaryByDate(date: string) {
  if (storageMode === 'local') {
    const records = await fetchDailySummaryRecords();
    return records.find((record) => record.date === date) ?? null;
  }

  const client = requireSupabase();
  const { data, error } = await client
    .from('daily_summaries')
    .select('id,summary_date,title,mood,body,highlights,created_at,updated_at')
    .eq('summary_date', date)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapSupabaseDailySummaryRecord(data) : null;
}

export async function upsertDailySummaryRecord(input: DailySummaryInput) {
  const normalizedInput = normalizeDailySummaryInput(input);
  const now = new Date().toISOString();

  if (storageMode !== 'local') {
    const client = requireSupabase();
    const { data, error } = await client
      .from('daily_summaries')
      .upsert(
        {
          body: normalizedInput.body,
          highlights: normalizedInput.highlights,
          mood: normalizedInput.mood,
          summary_date: normalizedInput.date,
          title: normalizedInput.title,
          updated_at: now,
        },
        { onConflict: 'summary_date' },
      )
      .select('id,summary_date,title,mood,body,highlights,created_at,updated_at')
      .single();

    if (error) {
      throw error;
    }

    const record = mapSupabaseDailySummaryRecord(data);
    emitDailySummariesChanged();
    return record;
  }

  const existingRecords = await fetchDailySummaryRecords();
  const existingRecord = existingRecords.find((record) => record.date === normalizedInput.date);
  const nextRecord = normalizeDailySummaryRecord({
    ...normalizedInput,
    createdAt: existingRecord?.createdAt ?? now,
    id: existingRecord?.id ?? createLocalId(),
    updatedAt: now,
  });
  const records = sortDailySummaries([
    ...existingRecords.filter((record) => record.date !== normalizedInput.date),
    nextRecord,
  ]);
  writeLocalRecords(DAILY_SUMMARY_STORAGE_KEY, records);
  emitDailySummariesChanged();
  return nextRecord;
}
