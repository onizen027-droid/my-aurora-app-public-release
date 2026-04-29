import {
  fetchChatMessages,
  fetchDailySummaryRecords,
  fetchMoneyRecords,
  fetchWeightRecords,
  upsertDailySummaryRecord,
  type ChatMessageRecord,
  type DailySummaryRecord,
  type MoneyRecord,
  type WeightRecord,
} from './appData';
import {
  formatDisplayDate,
  getChatWindowInfo,
  getPreviousChatWindowInfo,
  getShanghaiDateTimeParts,
  type ShanghaiDateTimeParts,
} from './date';
import {
  getAuroraMusicHistory,
  requestAuroraMusicPlayback,
  type AuroraMusicHistoryItem,
} from './musicControl';
import type { SisterModelProvider } from './sisterChat';

export const DAILY_SUMMARY_AUTO_HOUR = 0;
export const DAILY_SUMMARY_AUTO_MINUTE = 0;
export const DAILY_SUMMARY_AUTO_TIME_LABEL = '00:00';

const DAILY_SUMMARY_AUTO_RUN_KEY = 'mine.daily-summary-auto-runs';
const DAILY_SUMMARY_VOICE_TEXT_MAX_LENGTH = 1_200;

interface DailySummaryResponse {
  body?: string;
  highlights?: string[];
  mood?: string;
  title?: string;
}

interface DailySummaryTarget {
  conversationKey: string;
  windowDate: string;
}

export type DailySummaryAutomationResult =
  | { reason: string; status: 'skipped' }
  | { record: DailySummaryRecord; status: 'generated' };

let automationRunPromise: Promise<DailySummaryAutomationResult> | null = null;

export function getDailySummaryAutoTarget(referenceDate = new Date()): DailySummaryTarget {
  return getPreviousChatWindowInfo(referenceDate);
}

export function isDailySummaryAutoDue(referenceDate = new Date()) {
  const parts = getShanghaiDateTimeParts(referenceDate);
  return isAfterAutoTime(parts);
}

export async function runDueDailySummaryAutomation(provider: SisterModelProvider) {
  if (automationRunPromise) {
    return automationRunPromise;
  }

  automationRunPromise = runDueDailySummaryAutomationOnce(provider).finally(() => {
    automationRunPromise = null;
  });

  return automationRunPromise;
}

export async function generateDailySummaryForTarget(target: DailySummaryTarget, provider: SisterModelProvider) {
  const [chatMessages, moneyRecords, weightRecords] = await Promise.all([
    fetchChatMessages(target.conversationKey),
    fetchMoneyRecords(),
    fetchWeightRecords(),
  ]);
  const response = await fetch('/api/daily-summary', {
    body: JSON.stringify({
      date: target.windowDate,
      messages: buildSummaryMessages(chatMessages),
      musicRecords: buildMusicSummaryLines(getAuroraMusicHistory(), target.windowDate),
      moneyRecords: buildMoneySummaryLines(moneyRecords, target.windowDate),
      provider,
      weightRecords: buildWeightSummaryLines(weightRecords, target.windowDate),
    }),
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  });
  const body = (await response.json().catch(() => ({}))) as DailySummaryResponse & { error?: string };

  if (!response.ok) {
    throw new Error(body.error || 'Aurora 没生成出来。');
  }

  const record = await upsertDailySummaryRecord({
    body: body.body || '',
    date: target.windowDate,
    highlights: Array.isArray(body.highlights) ? body.highlights : [],
    mood: body.mood || '',
    title: body.title || `${formatDisplayDate(target.windowDate)} 的回声`,
  });

  queueDailySummaryVoice(record);
  return record;
}

async function runDueDailySummaryAutomationOnce(provider: SisterModelProvider): Promise<DailySummaryAutomationResult> {
  if (!isDailySummaryAutoDue()) {
    return { reason: 'not-due', status: 'skipped' };
  }

  const target = getDailySummaryAutoTarget();
  if (getAutoRunDates().includes(target.windowDate)) {
    return { reason: 'already-ran', status: 'skipped' };
  }

  const existingRecords = await fetchDailySummaryRecords();
  if (existingRecords.some((record) => record.date === target.windowDate)) {
    markAutoRunDate(target.windowDate);
    return { reason: 'already-exists', status: 'skipped' };
  }

  const record = await generateDailySummaryForTarget(target, provider);
  markAutoRunDate(target.windowDate);
  return { record, status: 'generated' };
}

function isAfterAutoTime(parts: ShanghaiDateTimeParts) {
  return parts.hour > DAILY_SUMMARY_AUTO_HOUR || (parts.hour === DAILY_SUMMARY_AUTO_HOUR && parts.minute >= DAILY_SUMMARY_AUTO_MINUTE);
}

function buildSummaryMessages(messages: ChatMessageRecord[]) {
  return messages
    .filter((message) => message.role !== 'system' && message.source !== 'wake' && message.source !== 'welcome')
    .slice(-120)
    .map((message) => ({
      role: message.role,
      text: message.text,
      time: formatSummaryTime(message.createdAt),
    }));
}

function buildMoneySummaryLines(records: MoneyRecord[], date: string) {
  return records
    .filter((record) => record.date === date)
    .map((record) => ({
      date: record.date,
      note: record.note || record.category,
      value: `${record.type === 'income' ? '收入' : '支出'} ¥${formatAmount(record.amount)} · ${record.category}`,
    }));
}

function buildWeightSummaryLines(records: WeightRecord[], date: string) {
  return records
    .filter((record) => record.date === date)
    .map((record) => ({
      date: record.date,
      note: record.note,
      value: `${record.weight.toFixed(1)}kg`,
    }));
}

function buildMusicSummaryLines(records: AuroraMusicHistoryItem[], date: string) {
  return records
    .filter((record) => getMusicHistoryWindowDate(record.playedAt) === date)
    .slice(0, 24)
    .map((record) => ({
      date,
      note: record.source,
      value: `${record.name}${record.artists.length ? ` - ${record.artists.join(' / ')}` : ''}`,
    }));
}

function getMusicHistoryWindowDate(playedAt: string) {
  const playedDate = new Date(playedAt);
  if (Number.isNaN(playedDate.getTime())) {
    return '';
  }

  return getChatWindowInfo(playedDate).windowDate;
}

function formatSummaryTime(createdAt: string) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    timeZone: 'Asia/Shanghai',
  }).format(date);
}

function formatAmount(amount: number) {
  return amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}

function queueDailySummaryVoice(record: DailySummaryRecord) {
  if (typeof window === 'undefined') {
    return;
  }

  const speechText = buildDailySummaryVoiceText(record);
  if (!speechText) {
    return;
  }

  void requestAuroraMusicPlayback({
    autoplay: false,
    operation: 'speech',
    source: 'chat',
    speechSubtitle: `${formatDisplayDate(record.date)} · 每日回声`,
    speechText,
    speechTitle: record.title || '每日回声',
  });
}

function buildDailySummaryVoiceText(record: DailySummaryRecord) {
  const title = record.title ? `《${record.title}》` : '今天的每日回声';
  const body = record.body.replace(/\s+/g, ' ').trim();
  const intro = `哥哥，${formatDisplayDate(record.date)} 的每日回声来了。`;
  const fullText = [intro, title, body].filter(Boolean).join(' ');

  return fullText.slice(0, DAILY_SUMMARY_VOICE_TEXT_MAX_LENGTH);
}

function getAutoRunDates() {
  if (typeof window === 'undefined') {
    return [];
  }

  try {
    const parsedValue = JSON.parse(window.localStorage.getItem(DAILY_SUMMARY_AUTO_RUN_KEY) || '[]') as unknown;
    return Array.isArray(parsedValue)
      ? parsedValue.filter((item): item is string => typeof item === 'string').slice(-30)
      : [];
  } catch {
    return [];
  }
}

function markAutoRunDate(date: string) {
  if (typeof window === 'undefined') {
    return;
  }

  const nextDates = [...new Set([...getAutoRunDates(), date])].slice(-30);
  window.localStorage.setItem(DAILY_SUMMARY_AUTO_RUN_KEY, JSON.stringify(nextDates));
}
