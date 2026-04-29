const SHANGHAI_TIMEZONE = 'Asia/Shanghai';
const CHAT_WINDOW_BOUNDARY_HOUR = 0;
const CHAT_WINDOW_START_TIME = '00:00:00';

export interface ShanghaiDateTimeParts {
  date: string;
  hour: number;
  minute: number;
  second: number;
}

export function getShanghaiDateTimeParts(referenceDate = new Date()): ShanghaiDateTimeParts {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    month: '2-digit',
    second: '2-digit',
    timeZone: SHANGHAI_TIMEZONE,
    year: 'numeric',
  });

  const parts = Object.fromEntries(
    formatter
      .formatToParts(referenceDate)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );

  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

export function shiftShanghaiDateString(dateString: string, days: number) {
  const date = new Date(`${dateString}T12:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() + days);

  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function getChatWindowInfo(referenceDate = new Date()) {
  const shanghaiNow = getShanghaiDateTimeParts(referenceDate);
  const windowDate = shanghaiNow.hour < CHAT_WINDOW_BOUNDARY_HOUR ? shiftShanghaiDateString(shanghaiNow.date, -1) : shanghaiNow.date;

  return {
    conversationKey: `daily-${windowDate}`,
    windowDate,
    windowStartIso: new Date(`${windowDate}T${CHAT_WINDOW_START_TIME}+08:00`).toISOString(),
  };
}

export function getPreviousChatWindowInfo(referenceDate = new Date()) {
  const { windowDate } = getChatWindowInfo(referenceDate);
  const previousWindowDate = shiftShanghaiDateString(windowDate, -1);

  return {
    conversationKey: `daily-${previousWindowDate}`,
    windowDate: previousWindowDate,
    windowStartIso: new Date(`${previousWindowDate}T${CHAT_WINDOW_START_TIME}+08:00`).toISOString(),
  };
}

export function getCurrentConversationKey(referenceDate = new Date()) {
  return getChatWindowInfo(referenceDate).conversationKey;
}

export function getPreviousConversationKey(referenceDate = new Date()) {
  const { windowDate } = getChatWindowInfo(referenceDate);
  return `daily-${shiftShanghaiDateString(windowDate, -1)}`;
}

export function getTodayDateString(referenceDate = new Date()) {
  const year = referenceDate.getFullYear();
  const month = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const day = String(referenceDate.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function formatMonthDay(dateString: string) {
  if (!dateString.includes('-')) {
    return dateString;
  }

  return dateString.slice(5);
}

export function formatDisplayDate(dateString: string) {
  const [year, month, day] = dateString.split('-');

  if (!year || !month || !day) {
    return dateString;
  }

  return `${year}.${month}.${day}`;
}

export function shiftDateString(days: number, referenceDate = new Date()) {
  const date = new Date(referenceDate);
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + days);
  return getTodayDateString(date);
}

export function getRecentDateStrings(days: number, referenceDate = new Date()) {
  const dates: string[] = [];

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(referenceDate);
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - offset);
    dates.push(getTodayDateString(date));
  }

  return dates;
}

export function isSameMonth(dateString: string, referenceDate = new Date()) {
  return dateString.startsWith(getTodayDateString(referenceDate).slice(0, 7));
}
