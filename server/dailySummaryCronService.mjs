import { createClient } from '@supabase/supabase-js';
import { handleDailySummaryPayload } from './sisterChatService.mjs';

const SHANGHAI_TIMEZONE = 'Asia/Shanghai';

export async function handleDailySummaryCron({ env, providerConfigs, referenceDate = new Date() }) {
  const supabase = createSupabaseClient(env);
  const targetDate = getPreviousShanghaiDateString(referenceDate);
  const provider = normalizeCronProvider(env);

  const { data: existingRecord, error: existingError } = await supabase
    .from('daily_summaries')
    .select('id,summary_date')
    .eq('summary_date', targetDate)
    .maybeSingle();

  if (existingError) {
    throw existingError;
  }

  if (existingRecord) {
    return {
      date: targetDate,
      reason: 'already-exists',
      status: 'skipped',
    };
  }

  const [chatMessages, moneyRecords, weightRecords] = await Promise.all([
    fetchCronChatMessages(supabase, targetDate),
    fetchCronMoneyRecords(supabase, targetDate),
    fetchCronWeightRecords(supabase, targetDate),
  ]);
  const summary = await handleDailySummaryPayload(
    {
      date: targetDate,
      messages: chatMessages,
      moneyRecords,
      musicRecords: [],
      provider,
      weightRecords,
    },
    providerConfigs,
  );

  const { data: savedRecord, error: saveError } = await supabase
    .from('daily_summaries')
    .upsert(
      {
        body: summary.body,
        highlights: summary.highlights,
        mood: summary.mood,
        summary_date: targetDate,
        title: summary.title,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'summary_date' },
    )
    .select('id,summary_date,title')
    .single();

  if (saveError) {
    throw saveError;
  }

  return {
    date: targetDate,
    id: savedRecord.id,
    status: 'generated',
    title: savedRecord.title,
  };
}

function createSupabaseClient(env) {
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error('Supabase is not configured for daily summary cron.');
  }

  return createClient(url, key, {
    auth: {
      persistSession: false,
    },
  });
}

async function fetchCronChatMessages(supabase, targetDate) {
  const { data, error } = await supabase
    .from('chat_messages')
    .select('created_at,role,source,text')
    .eq('conversation_key', `daily-${targetDate}`)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? [])
    .filter((record) => record.role !== 'system' && record.source !== 'wake' && record.source !== 'welcome')
    .slice(-120)
    .map((record) => ({
      role: record.role,
      text: record.text,
      time: formatShanghaiTime(record.created_at),
    }));
}

async function fetchCronMoneyRecords(supabase, targetDate) {
  const { data, error } = await supabase
    .from('money_records')
    .select('amount,category,date,note,type')
    .eq('date', targetDate)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []).map((record) => ({
    date: record.date,
    note: record.note || record.category,
    value: `${record.type === 'income' ? '收入' : '支出'} ¥${formatAmount(Number(record.amount) || 0)} · ${record.category}`,
  }));
}

async function fetchCronWeightRecords(supabase, targetDate) {
  const { data, error } = await supabase
    .from('weight_records')
    .select('date,note,weight')
    .eq('date', targetDate)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []).map((record) => ({
    date: record.date,
    note: record.note || '',
    value: `${(Number(record.weight) || 0).toFixed(1)}kg`,
  }));
}

function normalizeCronProvider(env) {
  return env.DAILY_SUMMARY_PROVIDER || env.WECHAT_PROVIDER || 'mimo';
}

function getPreviousShanghaiDateString(referenceDate) {
  return shiftDateString(getShanghaiDateString(referenceDate), -1);
}

function getShanghaiDateString(referenceDate) {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    day: '2-digit',
    month: '2-digit',
    timeZone: SHANGHAI_TIMEZONE,
    year: 'numeric',
  });

  return formatter.format(referenceDate);
}

function shiftDateString(dateString, days) {
  const date = new Date(`${dateString}T12:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + days);

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

function formatShanghaiTime(createdAt) {
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    timeZone: SHANGHAI_TIMEZONE,
  }).format(date);
}

function formatAmount(amount) {
  return amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}
