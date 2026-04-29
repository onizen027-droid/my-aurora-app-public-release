import type { ChatMessageRecord, MoneyRecord, WeightRecord } from './appData';
import { sortRecordsByDate } from './appData';
import {
  MONEY_SUMMARY_RECENT_LIMIT,
  MONEY_SUMMARY_30DAY_LIMIT,
  MONEY_DELETE_CANDIDATES_LIMIT,
  WEIGHT_DELETE_CANDIDATES_LIMIT,
  WEIGHT_SUMMARY_RECENT_LIMIT,
  SMALL_EXPENSE_THRESHOLD,
  REALITY_FINGERPRINT_LINE_LIMIT,
  REFERENCE_LINE_MAX_LENGTH,
  REFERENCE_SUMMARY_MAX_LENGTH,
  PREVIOUS_WINDOW_MESSAGE_LIMIT,
  TODAY_MEMORY_LINE_MAX_LENGTH,
  TODAY_MEMORY_MAX_LENGTH,
} from './constants';
import type { SisterMoneyDeleteCandidate, SisterWeightDeleteCandidate, SisterReferenceContext } from './sisterChat';
import { clipReferenceLine } from './sisterChat';

function formatAmount(amount: number) {
  return amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}

export function buildSisterReferenceContext(
  moneyRecords: MoneyRecord[],
  weightRecords: WeightRecord[],
  previousWindowSummary?: string | null,
  todayWindowRecords: ChatMessageRecord[] = [],
): SisterReferenceContext {
  return {
    moneyDeleteCandidates: buildMoneyDeleteCandidates(moneyRecords),
    moneySummary: buildMoneySummary(moneyRecords),
    previousWindowSummary: normalizeReferenceSummary(previousWindowSummary),
    todayMemory: buildTodayMemory(todayWindowRecords),
    weightDeleteCandidates: buildWeightDeleteCandidates(weightRecords),
    weightSummary: buildWeightSummary(weightRecords),
  };
}

export function buildPreviousWindowSummary(records: ChatMessageRecord[]) {
  const recentMessages = records
    .filter(
      (record) =>
        record.role !== 'system' &&
        record.source !== 'summary' &&
        record.source !== 'wake' &&
        record.source !== 'welcome',
    )
    .slice(-PREVIOUS_WINDOW_MESSAGE_LIMIT);

  if (recentMessages.length === 0) {
    return null;
  }

  return [
    '昨天聊天窗口最后聊到：',
    ...recentMessages.map((record) => {
      const speaker = record.role === 'user' ? '哥哥' : 'Aurora';
      return `- ${speaker}：${clipReferenceLine(record.text, REFERENCE_LINE_MAX_LENGTH)}`;
    }),
  ].join('\n');
}

export function normalizeReferenceSummary(value: string | null | undefined) {
  if (typeof value !== 'string') {
    return null;
  }

  const cleaned = value
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, REFERENCE_SUMMARY_MAX_LENGTH);

  return cleaned ? cleaned : null;
}

function sortRecentRecordsByTime<T extends { createdAt?: string | null; date: string; id: string }>(records: T[]) {
  return sortRecordsByDate(records).reverse();
}

function buildMoneyDeleteCandidates(records: MoneyRecord[]): SisterMoneyDeleteCandidate[] {
  return sortRecentRecordsByTime(records)
    .slice(0, MONEY_DELETE_CANDIDATES_LIMIT)
    .map((record) => ({
      amount: record.amount,
      category: record.category,
      createdAt: record.createdAt,
      date: record.date,
      id: record.id,
      note: record.note,
      type: record.type,
    }));
}

function buildWeightDeleteCandidates(records: WeightRecord[]): SisterWeightDeleteCandidate[] {
  return sortRecentRecordsByTime(records)
    .slice(0, WEIGHT_DELETE_CANDIDATES_LIMIT)
    .map((record) => ({
      createdAt: record.createdAt,
      date: record.date,
      id: record.id,
      note: record.note,
      weight: record.weight,
    }));
}

function buildTodayMemory(records: ChatMessageRecord[]) {
  const visibleRecords = sortChatRecordsByTime(records)
    .filter(
      (record) =>
        record.role !== 'system' &&
        record.source !== 'summary' &&
        record.source !== 'wake' &&
        record.source !== 'welcome',
    );

  if (visibleRecords.length === 0) {
    return null;
  }

  const lines = visibleRecords.map((record) => {
    const speaker = record.role === 'user' ? '哥哥' : 'Aurora';
    return `- ${formatRecordTime(record.createdAt)} ${speaker}：${clipReferenceLine(
      record.text,
      TODAY_MEMORY_LINE_MAX_LENGTH,
    )}`;
  });

  return buildBoundedTodayMemoryText(lines);
}

function buildBoundedTodayMemoryText(lines: string[]) {
  const fullText = ['今日聊天窗口记忆：', ...lines].join('\n');
  if (fullText.length <= TODAY_MEMORY_MAX_LENGTH) {
    return fullText;
  }

  const header = '今日聊天窗口记忆（内容过长，保留靠近当前对话的部分）：';
  const selectedLines: string[] = [];
  let length = header.length + 1;

  for (const line of [...lines].reverse()) {
    const nextLength = length + line.length + 1;
    if (nextLength > TODAY_MEMORY_MAX_LENGTH) {
      break;
    }

    selectedLines.push(line);
    length = nextLength;
  }

  return [header, ...selectedLines.reverse()].join('\n');
}

function sortChatRecordsByTime(records: ChatMessageRecord[]) {
  return [...records].sort((left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id));
}

function formatRecordTime(createdAt: string) {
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

function buildMoneySummary(records: MoneyRecord[]) {
  if (records.length === 0) {
    return null;
  }

  const recentRecords = sortRecentRecordsByTime(records).slice(0, MONEY_SUMMARY_RECENT_LIMIT);
  const last30DaysRecords = sortRecentRecordsByTime(records).slice(0, MONEY_SUMMARY_30DAY_LIMIT);
  const incomeTotal = last30DaysRecords
    .filter((record) => record.type === 'income')
    .reduce((sum, record) => sum + record.amount, 0);
  const expenseTotal = last30DaysRecords
    .filter((record) => record.type === 'expense')
    .reduce((sum, record) => sum + record.amount, 0);

  return [
    `最近记账概览：近 ${last30DaysRecords.length} 条记录里，收入 ¥${formatAmount(incomeTotal)}，支出 ¥${formatAmount(
      expenseTotal,
    )}。`,
    '最近几笔记账：',
    ...recentRecords.map(
      (record) =>
        `- ${record.date} ${record.type === 'income' ? '收入' : '支出'} ¥${formatAmount(record.amount)} · ${record.category}${
          record.note ? ` · ${record.note}` : ''
        }`,
    ),
    ...buildMoneyRealityFingerprintLines(last30DaysRecords),
  ].join('\n');
}

function buildWeightSummary(records: WeightRecord[]) {
  if (records.length === 0) {
    return null;
  }

  const recentRecords = sortRecentRecordsByTime(records).slice(0, WEIGHT_SUMMARY_RECENT_LIMIT);
  const latestRecord = records[records.length - 1];
  const previousRecord = records.length > 1 ? records[records.length - 2] : null;
  const changeText =
    latestRecord && previousRecord
      ? `，比上一条${latestRecord.weight >= previousRecord.weight ? '上升' : '下降'} ${Math.abs(
          latestRecord.weight - previousRecord.weight,
        ).toFixed(1)}kg`
      : '';

  return [
    `最近体重概览：最新是 ${latestRecord.weight.toFixed(1)}kg，${latestRecord.date}${latestRecord.note ? `，${latestRecord.note}` : ''}${changeText}。`,
    '最近几条体重：',
    ...recentRecords.map(
      (record) => `- ${record.date} ${record.weight.toFixed(1)}kg${record.note ? ` · ${record.note}` : ''}`,
    ),
    ...buildWeightRealityFingerprintLines(records),
  ].join('\n');
}

function buildMoneyRealityFingerprintLines(records: MoneyRecord[]) {
  const expenseRecords = records.filter((record) => record.type === 'expense');
  const lines: string[] = [];

  if (expenseRecords.length > 0) {
    const categoryStats = buildCountAndAmountStats(expenseRecords, (record) => record.category || '其他');
    const topCategory = categoryStats[0];

    if (topCategory) {
      lines.push(
        `- 支出指纹：最近 ${expenseRecords.length} 笔支出里，「${topCategory.key}」出现 ${topCategory.count} 次，合计 ¥${formatAmount(
          topCategory.amount,
        )}。`,
      );
    }

    const smallExpenseCount = expenseRecords.filter((record) => record.amount > 0 && record.amount <= SMALL_EXPENSE_THRESHOLD).length;
    if (smallExpenseCount >= 2) {
      lines.push(`- 小额指纹：¥30 以内的小额支出有 ${smallExpenseCount} 笔，适合留意是不是压力出口或顺手消费。`);
    }
  }

  const timeBucketStats = buildCountStats(
    records
      .map((record) => getShanghaiTimeBucket(record.createdAt))
      .filter((bucket): bucket is string => Boolean(bucket)),
  );
  const topTimeBucket = timeBucketStats[0];
  if (topTimeBucket && topTimeBucket.count >= 2) {
    lines.push(`- 时间指纹：记录更常出现在${topTimeBucket.key}，这可能比单笔金额更能说明生活节奏。`);
  }

  return lines.length > 0 ? ['现实指纹线索：', ...lines.slice(0, REALITY_FINGERPRINT_LINE_LIMIT)] : [];
}

function buildWeightRealityFingerprintLines(records: WeightRecord[]) {
  const recentRecords = sortRecentRecordsByTime(records).slice(0, WEIGHT_SUMMARY_RECENT_LIMIT).reverse();
  const lines: string[] = [];

  if (recentRecords.length >= 2) {
    const weights = recentRecords.map((record) => record.weight);
    const minWeight = Math.min(...weights);
    const maxWeight = Math.max(...weights);
    const averageWeight = weights.reduce((sum, value) => sum + value, 0) / weights.length;
    const dateSpan = getDateSpanInDays(recentRecords[0].date, recentRecords.at(-1)?.date ?? recentRecords[0].date);

    lines.push(
      `- 体重指纹：最近 ${recentRecords.length} 条平均 ${averageWeight.toFixed(1)}kg，波动 ${(
        maxWeight - minWeight
      ).toFixed(1)}kg。`,
    );

    if (dateSpan > 0) {
      lines.push(`- 记录节奏：这 ${recentRecords.length} 条覆盖 ${dateSpan + 1} 天，平均约 ${Math.max(
        1,
        Math.round(dateSpan / (recentRecords.length - 1)),
      )} 天记一次。`);
    }
  }

  const noteStats = buildCountStats(
    recentRecords
      .map((record) => record.note.trim())
      .filter((note) => note.length >= 2),
  );
  const topNote = noteStats[0];
  if (topNote && topNote.count >= 2) {
    lines.push(`- 备注指纹：「${topNote.key}」反复出现 ${topNote.count} 次，可以当作身体状态线索。`);
  }

  return lines.length > 0 ? ['现实指纹线索：', ...lines.slice(0, REALITY_FINGERPRINT_LINE_LIMIT)] : [];
}

function buildCountAndAmountStats<T extends { amount: number }>(records: T[], getKey: (record: T) => string) {
  const stats = new Map<string, { amount: number; count: number; key: string }>();

  for (const record of records) {
    const key = getKey(record);
    const current = stats.get(key) ?? { amount: 0, count: 0, key };
    current.amount += record.amount;
    current.count += 1;
    stats.set(key, current);
  }

  return [...stats.values()].sort((left, right) => right.count - left.count || right.amount - left.amount);
}

function buildCountStats(values: string[]) {
  const stats = new Map<string, { count: number; key: string }>();

  for (const value of values) {
    const key = value.trim();
    if (!key) {
      continue;
    }

    const current = stats.get(key) ?? { count: 0, key };
    current.count += 1;
    stats.set(key, current);
  }

  return [...stats.values()].sort((left, right) => right.count - left.count || left.key.localeCompare(right.key));
}

function getShanghaiTimeBucket(createdAt?: string | null): string | null {
  if (!createdAt) {
    return null;
  }

  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const hourText = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    hour12: false,
    timeZone: 'Asia/Shanghai',
  }).format(date);
  const hour = Number(hourText);

  if (!Number.isFinite(hour)) {
    return null;
  }

  if (hour < 5) {
    return '凌晨';
  }

  if (hour < 11) {
    return '早上';
  }

  if (hour < 14) {
    return '中午';
  }

  if (hour < 18) {
    return '下午';
  }

  if (hour < 23) {
    return '晚上';
  }

  return '深夜';
}

function getDateSpanInDays(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T12:00:00`);
  const end = new Date(`${endDate}T12:00:00`);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return 0;
  }

  return Math.max(0, Math.round((end.getTime() - start.getTime()) / 86_400_000));
}
