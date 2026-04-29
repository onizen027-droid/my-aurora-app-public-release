import { useEffect, useMemo, useState } from 'react';
import { AudioWaveform, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  DAILY_SUMMARIES_CHANGED_EVENT,
  fetchDailySummaryRecords,
  type DailySummaryRecord,
} from '../../lib/appData';
import { formatDisplayDate, getChatWindowInfo } from '../../lib/date';
import { DAILY_SUMMARY_AUTO_TIME_LABEL } from '../../lib/dailySummary';
import { getDefaultStorageNotice, getErrorMessage, type NoticeState } from '../../lib/dashboard';
import { NoticeBanner } from '../Shared/NoticeBanner';
import { StorageStatusChip } from '../Shared/StorageStatusChip';

const DEFAULT_NOTICE = getDefaultStorageNotice('当前处于本地模式，每日回声会保存在这台设备里。');
const PAGE_TURN_ANIMATION_DURATION = 820;

export default function DiaryDashboard() {
  const [activeDate, setActiveDate] = useState('');
  const [entries, setEntries] = useState<DailySummaryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [notice, setNotice] = useState<NoticeState>(DEFAULT_NOTICE);
  const [turnDirection, setTurnDirection] = useState<'next' | 'prev' | null>(null);
  const todayWindow = getChatWindowInfo();
  const todayDate = todayWindow.windowDate;

  useEffect(() => {
    void loadEntries();

    function handleDailySummariesChanged() {
      void loadEntries({ silent: true });
    }

    window.addEventListener(DAILY_SUMMARIES_CHANGED_EVENT, handleDailySummariesChanged);

    return () => {
      window.removeEventListener(DAILY_SUMMARIES_CHANGED_EVENT, handleDailySummariesChanged);
    };
  }, []);

  useEffect(() => {
    if (!turnDirection) {
      return;
    }

    const timer = window.setTimeout(() => setTurnDirection(null), PAGE_TURN_ANIMATION_DURATION);
    return () => window.clearTimeout(timer);
  }, [turnDirection, activeDate]);

  const activeEntry = useMemo(
    () => entries.find((entry) => entry.date === activeDate) ?? entries.at(-1) ?? null,
    [activeDate, entries],
  );
  const activeIndex = activeEntry ? entries.findIndex((entry) => entry.id === activeEntry.id) : -1;
  const hasPrevious = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < entries.length - 1;
  const pageNumberLabel = activeEntry && activeIndex >= 0 ? `${activeIndex + 1} / ${entries.length}` : '0 / 0';

  async function loadEntries(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const records = await fetchDailySummaryRecords();
      setEntries(records);
      setNotice(DEFAULT_NOTICE);
      setActiveDate((currentDate) => {
        if (currentDate && records.some((entry) => entry.date === currentDate)) {
          return currentDate;
        }

        return records.find((entry) => entry.date === todayDate)?.date ?? records.at(-1)?.date ?? '';
      });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: getErrorMessage(error, '每日回声加载失败。'),
      });
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  function movePage(direction: 'next' | 'prev') {
    if (activeIndex < 0) {
      return;
    }

    const nextIndex = direction === 'next' ? activeIndex + 1 : activeIndex - 1;
    const nextEntry = entries[nextIndex];
    if (!nextEntry) {
      return;
    }

    setTurnDirection(direction);
    setActiveDate(nextEntry.date);
  }

  return (
    <div className="app-shell diary-app-shell">
      <div className="panel-header diary-panel-header">
        <div className="panel-heading">
          <div className="diary-title-lockup">
            <span className="diary-title-icon">
              <AudioWaveform size={25} strokeWidth={2.2} />
            </span>
            <div className="diary-heading-content">
              <div className="diary-heading-row">
                <h1>每日回声</h1>
              </div>
              <p>{activeEntry ? formatDisplayDate(activeEntry.date) : `Aurora ${DAILY_SUMMARY_AUTO_TIME_LABEL} 自动生成`}</p>
            </div>
          </div>
        </div>
        <div className="header-actions diary-header-actions">
          <StorageStatusChip />
        </div>
      </div>

      {notice?.tone === 'error' && <NoticeBanner notice={notice} />}

      <section className={`diary-book-shell ${turnDirection ? `turn-${turnDirection}` : ''}`}>
        <div className="diary-book-spine" />
        <div className="diary-page diary-page-left">
          <div className="diary-page-kicker">目录</div>
          <div className="diary-index-list">
            {entries.length === 0 ? (
              <div className="diary-empty-index">{isLoading ? '正在翻找回声页...' : '还没有生成任何一天'}</div>
            ) : (
              entries
                .slice()
                .reverse()
                .map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`diary-index-item ${entry.date === activeEntry?.date ? 'active' : ''}`}
                    onClick={() => {
                      setTurnDirection(entry.date > (activeEntry?.date ?? '') ? 'next' : 'prev');
                      setActiveDate(entry.date);
                    }}
                  >
                    <span>{formatDisplayDate(entry.date)}</span>
                    <strong>{entry.title}</strong>
                  </button>
                ))
            )}
          </div>
        </div>

        <article className="diary-page diary-page-right" key={activeEntry?.id ?? 'empty'}>
          {activeEntry ? (
            <>
              <div className="diary-page-meta">
                <span>{formatDisplayDate(activeEntry.date)}</span>
                {activeEntry.mood ? (
                  <span className="diary-mood-stamp" title={activeEntry.mood}>
                    {activeEntry.mood}
                  </span>
                ) : null}
              </div>
              <h2>{activeEntry.title}</h2>
              <div className="diary-body">
                {activeEntry.body.split(/\n{2,}/).map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </>
          ) : (
            <div className="diary-empty-page">
              <AudioWaveform size={34} strokeWidth={1.8} />
              <strong>{isLoading ? '正在翻找回声页' : '还没有每日回声'}</strong>
              <span>{isLoading ? 'Aurora 在找之前生成的内容。' : `到 ${DAILY_SUMMARY_AUTO_TIME_LABEL} 后，Aurora 会自动补上刚结束的那一天。`}</span>
            </div>
          )}
        </article>

        <div className="diary-turn-sheet" aria-hidden="true" />
      </section>

      <div className="diary-footer">
        <button
          type="button"
          className="secondary-button diary-page-button"
          onClick={() => movePage('prev')}
          disabled={!hasPrevious}
          aria-label="上一页"
        >
          <ChevronLeft size={17} />
        </button>
        <span>{pageNumberLabel}</span>
        <button
          type="button"
          className="secondary-button diary-page-button"
          onClick={() => movePage('next')}
          disabled={!hasNext}
          aria-label="下一页"
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}
