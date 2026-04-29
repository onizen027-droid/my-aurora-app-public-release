import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { BarChart3, CalendarDays, History, Loader, PiggyBank, Plus, Trash2 } from 'lucide-react';
import {
  ArcElement,
  Chart as ChartJS,
  Legend,
} from 'chart.js';
import { Doughnut } from 'react-chartjs-2';
import {
  MONEY_RECORDS_CHANGED_EVENT,
  addMoneyRecord,
  deleteMoneyRecord,
  fetchMoneyRecords,
  sortRecordsByDate,
  type MoneyRecord,
  type MoneyType,
} from '../../lib/appData';
import { useSisterChat } from '../../context/SisterChatContext';
import { useToast } from '../../context/ToastContext';
import {
  formatDisplayDate,
  getTodayDateString,
} from '../../lib/date';
import { getDefaultStorageNotice, getErrorMessage, type NoticeState } from '../../lib/dashboard';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { NoticeBanner } from '../Shared/NoticeBanner';
import { StorageStatusChip } from '../Shared/StorageStatusChip';
import { DeleteConfirmDialog } from '../Shared/DeleteConfirmDialog';
import { useThemeColors, withAlpha } from '../../lib/themeColors';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, normalizeMoneyCategory } from '../../lib/moneyCategories';

ChartJS.register(ArcElement, Legend);

type InsightView = 'history' | 'piggy' | 'today' | 'trend';

interface DayTotals {
  count: number;
  expense: number;
  income: number;
}

interface MonthSummary {
  balance: number;
  count: number;
  depositDate: string;
  expense: number;
  income: number;
  key: string;
}

interface ExpenseCategorySummary {
  amount: number;
  category: string;
  share: number;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const DEFAULT_NOTICE = getDefaultStorageNotice('当前处于本地模式，账单数据会保存在这台设备里。');

export default function MoneyDashboard() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [insightView, setInsightView] = useState<InsightView | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<MoneyRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [records, setRecords] = useState<MoneyRecord[]>([]);
  const [notice, setNotice] = useState<NoticeState>(DEFAULT_NOTICE);
  const [formType, setFormType] = useState<MoneyType>('expense');
  const [formAmount, setFormAmount] = useState('');
  const [formCategory, setFormCategory] = useState('餐饮');
  const [formNote, setFormNote] = useState('');
  const [activeExpenseCategoryIndex, setActiveExpenseCategoryIndex] = useState<number | null>(null);
  const { reactToActivity, statusText } = useSisterChat();
  const themeColors = useThemeColors();
  const { showToast } = useToast();

  const today = getTodayDateString();
  const currentMonthKey = today.slice(0, 7);

  useEffect(() => {
    void loadRecords();

    function handleMoneyRecordsChanged() {
      void loadRecords({ silent: true });
    }

    window.addEventListener(MONEY_RECORDS_CHANGED_EVENT, handleMoneyRecordsChanged);

    return () => {
      window.removeEventListener(MONEY_RECORDS_CHANGED_EVENT, handleMoneyRecordsChanged);
    };
  }, []);

  useEscapeToClose(isModalOpen, () => setIsModalOpen(false));
  useEscapeToClose(Boolean(insightView), () => setInsightView(null));

  async function loadRecords(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const nextRecords = await fetchMoneyRecords();
      setRecords(nextRecords);
      setNotice(DEFAULT_NOTICE);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: getErrorMessage(error, '账单加载失败，请稍后再试。'),
      });
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  const todayRecords = records.filter((record) => record.date === today);
  const todayRecentRecords = [...todayRecords].reverse();
  const todayExpense = sumRecords(todayRecords, 'expense');
  const todayIncome = sumRecords(todayRecords, 'income');
  const currentMonthLabel = `${Number(currentMonthKey.slice(5))} 月`;
  const allRecentRecords = records.slice(-28).reverse();
  const dailyTotals = useMemo(() => buildDailyTotals(records), [records]);
  const calendarCells = useMemo(() => buildCalendarCells(currentMonthKey), [currentMonthKey]);
  const monthSummaries = useMemo(() => buildMonthSummaries(records), [records]);
  const currentMonthSummary =
    monthSummaries.find((summary) => summary.key === currentMonthKey) ??
    createEmptyMonthSummary(currentMonthKey);
  const piggyDeposits = monthSummaries.filter((summary) => summary.depositDate <= today && summary.balance > 0);
  const piggyTotal = piggyDeposits.reduce((sum, summary) => sum + summary.balance, 0);
  const nextPiggyAmount = Math.max(currentMonthSummary.balance, 0);
  const nextPiggyDate = currentMonthSummary.depositDate;
  const monthNet = currentMonthSummary.balance;
  const todayNet = todayIncome - todayExpense;
  const piggyCountdownDays = getDaysUntil(nextPiggyDate, today);
  const piggyTimeline = [...monthSummaries]
    .filter((summary) => summary.count > 0 || summary.key === currentMonthKey)
    .sort((left, right) => right.key.localeCompare(left.key))
    .slice(0, 12);

  const expenseCategorySummaries = useMemo(
    () => buildExpenseCategorySummaries(records, currentMonthKey),
    [records, currentMonthKey],
  );
  const expenseTotal = expenseCategorySummaries.reduce((sum, item) => sum + item.amount, 0);
  const topExpenseCategory = expenseCategorySummaries[0] ?? null;
  const activeExpenseCategory =
    activeExpenseCategoryIndex === null ? null : expenseCategorySummaries[activeExpenseCategoryIndex] ?? null;
  const expenseChartColors = useMemo(
    () => [
      themeColors.accent,
      themeColors.success,
      '#d9af68',
      '#7ca8bf',
      '#cf8ea1',
      '#94a2d4',
      '#86b59c',
      '#be9fd1',
      '#d58b72',
    ],
    [themeColors.accent, themeColors.success],
  );
  const expenseChartData = {
    labels: expenseCategorySummaries.map((item) => item.category),
    datasets: [
      {
        data: expenseCategorySummaries.map((item) => item.amount),
        backgroundColor: expenseCategorySummaries.map((_, index) =>
          withAlpha(expenseChartColors[index % expenseChartColors.length], activeExpenseCategoryIndex === index ? 0.92 : 0.72),
        ),
        borderColor: 'transparent',
        borderWidth: 0,
        borderRadius: (context: any) => {
          const share = expenseCategorySummaries[context.dataIndex]?.share ?? 0;
          if (share < 0.02) {
            return 1;
          }
          if (share < 0.06) {
            return 3;
          }
          return 6;
        },
        cutout: '64%',
        hoverBackgroundColor: expenseCategorySummaries.map((_, index) =>
          withAlpha(expenseChartColors[index % expenseChartColors.length], 0.94),
        ),
        hoverBorderColor: 'transparent',
        hoverBorderWidth: 0,
        hoverOffset: 0,
        spacing: 0,
      },
    ],
  };
  const expenseChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    rotation: -90,
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        enabled: false,
      },
    },
    onHover: (_event: unknown, elements: Array<{ index: number }>) => {
      setActiveExpenseCategoryIndex(elements[0]?.index ?? null);
    },
    animation: {
      animateRotate: true,
      duration: 720,
    },
  };

  async function handleAddRecord(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsedAmount = Number(formAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > 1_000_000) {
      setNotice({
        tone: 'error',
        text: '金额请输入 0 到 1000000 之间的有效数字。',
      });
      return;
    }

    try {
      const savedRecord = await addMoneyRecord({
        amount: Number(parsedAmount.toFixed(2)),
        category: formCategory,
        date: today,
        note: formNote.trim(),
        type: formType,
      });

      setRecords((currentRecords) => sortRecordsByDate([...currentRecords, savedRecord]));
      setFormAmount('');
      setFormNote('');
      setIsModalOpen(false);
      setNotice(DEFAULT_NOTICE);
      showToast('账单已入账，哥哥辛苦啦。');

      const recordLabel = savedRecord.type === 'income' ? '收入' : '支出';
      const summary = `哥哥刚记了一笔${recordLabel}，金额￥${formatAmount(savedRecord.amount)}，分类是 ${
        savedRecord.category
      }${savedRecord.note ? `，备注“${savedRecord.note}”` : ''}。`;
      void reactToActivity({ kind: 'money', summary });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: getErrorMessage(error, '账单保存失败，请稍后再试。'),
      });
    }
  }

  async function handleDelete(recordId: string) {
    showToast('正在删除这笔流水...');

    try {
      await deleteMoneyRecord(recordId);
      setRecords((currentRecords) => currentRecords.filter((record) => record.id !== recordId));
      setNotice(DEFAULT_NOTICE);
      showToast('记录已删除。');
      return true;
    } catch (error) {
      const errMsg = getErrorMessage(error, '删除失败，请稍后再试。');
      setNotice({ tone: 'error', text: errMsg });
      showToast(errMsg);
      return false;
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      const didDelete = await handleDelete(deleteTarget.id);
      if (didDelete) {
        setDeleteTarget(null);
      }
    } finally {
      setIsDeleting(false);
    }
  }

  function renderCalendarGrid() {
    return (
      <div className="money-calendar-grid">
        <div className="money-calendar-weekdays">
          {WEEKDAYS.map((weekday) => (
            <div key={weekday} className="money-calendar-weekday">
              {weekday}
            </div>
          ))}
        </div>

        <div className="money-calendar-days">
          {calendarCells.map((date, index) => {
            if (!date) {
              return <div key={`blank-${index}`} className="money-calendar-cell empty" />;
            }

            const totals = dailyTotals.get(date);
            const isToday = date === today;

            return (
              <div key={date} className={`money-calendar-cell ${isToday ? 'today' : ''}`}>
                <div className="money-calendar-day">{Number(date.slice(8))}</div>
                {totals ? (
                  <div className="money-calendar-amounts">
                    {totals.expense ? <div className="money-calendar-expense">-{formatShortAmount(totals.expense)}</div> : null}
                    {totals.income ? <div className="money-calendar-income">+{formatShortAmount(totals.income)}</div> : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  function renderInsightContent() {
    if (insightView === 'today') {
      return (
        <>
          <div className="money-sheet-header">
            <div>
              <div className="money-sheet-title">今日流水</div>
              <div className="money-sheet-subtitle">{formatDisplayDate(today)}</div>
            </div>
            <span className="muted-text">{todayRecords.length} 条</span>
          </div>

          {renderRecordList(todayRecentRecords)}
        </>
      );
    }

    if (insightView === 'history') {
      return (
        <>
          <div className="money-sheet-header">
            <div>
              <div className="money-sheet-title">流水明细</div>
              <div className="money-sheet-subtitle">最近 28 条</div>
            </div>
            <span className="muted-text">{records.length} 条</span>
          </div>

          {renderRecordList(allRecentRecords)}
        </>
      );
    }

    if (insightView === 'piggy') {
      return (
        <>
          <div className="money-sheet-header">
            <div>
              <div className="money-sheet-title">存钱罐</div>
              <div className="money-sheet-subtitle">每月 10 日自动入罐</div>
            </div>
          </div>

          <div className="piggy-bank-hero">
            <div className="piggy-bank-icon">
              <PiggyBank size={26} />
            </div>
            <div>
              <div className="piggy-bank-label">已入罐</div>
              <div className="piggy-bank-value">￥{formatAmount(piggyTotal)}</div>
              <div className="piggy-bank-caption">
                {nextPiggyAmount > 0
                  ? `${formatDisplayDate(nextPiggyDate)} 预计再入罐 ￥${formatAmount(nextPiggyAmount)}`
                  : `${formatDisplayDate(nextPiggyDate)} 暂无可入罐结余`}
              </div>
            </div>
          </div>

          <div className="piggy-ledger">
            {piggyTimeline.map((summary) => {
              const amount = Math.max(summary.balance, 0);
              const isDeposited = summary.depositDate <= today && amount > 0;
              const stateText = isDeposited ? '已入罐' : summary.depositDate <= today ? '无结余' : '待入罐';

              return (
                <div key={summary.key} className="piggy-ledger-item">
                  <div>
                    <div className="piggy-ledger-title">{formatMonthLabel(summary.key)}</div>
                    <div className="piggy-ledger-meta">{formatDisplayDate(summary.depositDate)} · {stateText}</div>
                  </div>
                  <div className={amount > 0 ? 'text-income' : 'text-secondary'}>￥{formatAmount(amount)}</div>
                </div>
              );
            })}
          </div>
        </>
      );
    }

    return (
      <>
        <div className="money-sheet-header">
          <div>
            <div className="money-sheet-title">支出分类</div>
            <div className="money-sheet-subtitle">{currentMonthLabel} 花了多少</div>
          </div>
        </div>

        {expenseCategorySummaries.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-title">本月还没有支出记录</div>
            <div className="empty-state-text">记下一笔支出后，这里会按分类告诉你都花到哪里去了。</div>
          </div>
        ) : (
          <div className="money-chart-wrap">
            <div className="money-chart-hero">
              <div className="money-chart-figure" onMouseLeave={() => setActiveExpenseCategoryIndex(null)}>
                <Doughnut data={expenseChartData} options={expenseChartOptions} />
                <div className="money-chart-center">
                  <span>{activeExpenseCategory ? activeExpenseCategory.category : '本月支出'}</span>
                  <strong>￥{formatAmount(activeExpenseCategory?.amount ?? expenseTotal)}</strong>
                  <small>
                    {activeExpenseCategory
                      ? `${formatPercentage(activeExpenseCategory.share)} · 当前分类`
                      : `${expenseCategorySummaries.length} 个分类`}
                  </small>
                </div>
              </div>

              <div className="money-chart-summary">
                <div className="money-chart-summary-card money-chart-summary-card-emphasis">
                  <span>最大分类</span>
                  <strong>{topExpenseCategory?.category ?? '暂无'}</strong>
                  <small>
                    {topExpenseCategory
                      ? `￥${formatAmount(topExpenseCategory.amount)} · ${formatPercentage(topExpenseCategory.share)}`
                      : '等你记下一笔支出'}
                  </small>
                </div>

                <div className="money-chart-summary-grid">
                  <div className="money-chart-summary-card">
                    <span>平均每类</span>
                    <strong>
                      ￥{formatAmount(expenseCategorySummaries.length ? expenseTotal / expenseCategorySummaries.length : 0)}
                    </strong>
                  </div>
                  <div className="money-chart-summary-card">
                    <span>分类数</span>
                    <strong>{expenseCategorySummaries.length}</strong>
                  </div>
                </div>
              </div>
            </div>

            <div className="money-chart-breakdown" aria-label="支出分类明细">
              {expenseCategorySummaries.map((item, index) => (
                <div
                  key={item.category}
                  className={`money-chart-breakdown-item ${activeExpenseCategoryIndex === index ? 'active' : ''}`}
                  onMouseEnter={() => setActiveExpenseCategoryIndex(index)}
                  onMouseLeave={() => setActiveExpenseCategoryIndex(null)}
                >
                  <div className="money-chart-breakdown-row">
                    <div className="money-chart-breakdown-main">
                      <span
                        className="money-chart-breakdown-dot"
                        style={{ backgroundColor: expenseChartColors[index % expenseChartColors.length] }}
                      />
                      <span>{item.category}</span>
                    </div>
                    <div className="money-chart-breakdown-values">
                      <strong>￥{formatAmount(item.amount)}</strong>
                      <span>{formatPercentage(item.share)}</span>
                    </div>
                  </div>
                  <div className="money-chart-breakdown-bar" aria-hidden="true">
                    <span
                      style={{
                        backgroundColor: withAlpha(expenseChartColors[index % expenseChartColors.length], 0.92),
                        width: `${Math.max(item.share * 100, 8)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </>
    );
  }

  function renderRecordList(list: MoneyRecord[]) {
    if (isLoading) {
      return (
        <div className="loading-state">
          <Loader className="spin" size={18} />
          正在整理流水...
        </div>
      );
    }

    if (list.length === 0) {
      return (
        <div className="empty-state">
          <div className="empty-state-title">这里还没有内容</div>
          <div className="empty-state-text">等你开始记账，这里会很快形成自己的小习惯。</div>
        </div>
      );
    }

    return (
      <div className="money-record-list">
        {list.map((record) => (
          <div key={record.id} className="money-record-item">
            <div className="money-record-main">
              <div className={`money-record-amount ${record.type === 'income' ? 'text-income' : 'text-expense'}`}>
                {record.type === 'income' ? '+' : '-'}￥{formatAmount(record.amount)}
              </div>
              <div className="money-record-tags">
                <span>{record.type === 'income' ? '收入' : '支出'}</span>
                <span>{record.category}</span>
                <span>{formatDisplayDate(record.date)}</span>
              </div>
              <div className="money-record-note">{record.note || '无备注'}</div>
            </div>

            <button type="button" className="danger-button" onClick={() => setDeleteTarget(record)}>
              <Trash2 size={14} />
              删除
            </button>
          </div>
        ))}
      </div>
    );
  }

  const categories = formType === 'expense' ? EXPENSE_CATEGORIES : INCOME_CATEGORIES;

  return (
    <div className="app-shell money-app-shell">
      <div className="panel-header money-panel-header">
        <div className="panel-heading">
          <h1 className="money-title-lockup">
            <span className="money-title-icon">
              <PiggyBank size={34} strokeWidth={2.2} />
            </span>
            存钱罐
          </h1>
          <p>今日花销和入罐节奏。</p>
        </div>

        <div className="header-actions">
          {statusText ? <span className="status-chip sister-status-chip">{statusText}</span> : null}
          <StorageStatusChip />
          <button type="button" className="primary-button" onClick={() => setIsModalOpen(true)}>
            <Plus size={17} />
            记一笔
          </button>
        </div>
      </div>

      <NoticeBanner notice={notice} />

      {isLoading ? (
        <div className="loading-state money-page-loader">
          <Loader className="spin" size={18} />
          正在读取账单数据...
        </div>
      ) : (
        <>
          <section className="money-overview-grid">
            <button type="button" className="money-overview-card today" onClick={() => setInsightView('today')}>
              <div className="money-card-kicker">今日支出</div>
              <div className="money-card-value">￥{formatAmount(todayExpense)}</div>
              <div className="money-card-caption">
                今日收入 ￥{formatAmount(todayIncome)} · {todayRecords.length} 条流水
              </div>
            </button>

            <button type="button" className="money-overview-card piggy" onClick={() => setInsightView('piggy')}>
              <div className="money-card-kicker">存钱罐</div>
              <div className="money-card-value">￥{formatAmount(piggyTotal)}</div>
              <div className="money-card-caption">
                {nextPiggyAmount > 0
                  ? `${formatDisplayDate(nextPiggyDate)} 入罐 ￥${formatAmount(nextPiggyAmount)}`
                  : `${formatDisplayDate(nextPiggyDate)} 暂无入罐金额`}
              </div>
            </button>

          </section>

          <section className="money-calendar-panel">
            <div className="money-calendar-panel-header">
              <div>
                <div className="section-title">{currentMonthLabel}日历</div>
                <div className="section-subtitle">按日汇总</div>
              </div>
              <CalendarDays size={20} />
            </div>

            {renderCalendarGrid()}

            <div className="money-calendar-summary" aria-label="本月摘要">
              <div className="money-calendar-summary-item expense">
                <span>本月花费</span>
                <strong>￥{formatAmount(currentMonthSummary.expense)}</strong>
              </div>
              <div className="money-calendar-summary-item income">
                <span>本月收入</span>
                <strong>￥{formatAmount(currentMonthSummary.income)}</strong>
              </div>
              <div className="money-calendar-summary-item">
                <span>流水</span>
                <strong>{currentMonthSummary.count} 条</strong>
              </div>
            </div>

            <div className="money-action-grid money-calendar-actions" role="group" aria-label="收支视图">
              <button type="button" className="money-action-button" onClick={() => setInsightView('trend')}>
                <BarChart3 size={18} />
                分类
              </button>
              <button type="button" className="money-action-button" onClick={() => setInsightView('history')}>
                <History size={18} />
                流水
              </button>
            </div>
          </section>

          <section className="money-mobile-footer" aria-label="账单摘要">
            <div className="money-brief-strip">
              <div className={`money-brief-chip ${monthNet > 0 ? 'positive' : monthNet < 0 ? 'negative' : ''}`}>
                <span>本月结余</span>
                <strong>{formatSignedAmount(monthNet)}</strong>
              </div>
              <div className="money-brief-chip">
                <span>距入罐</span>
                <strong>{piggyCountdownDays === 0 ? '今天' : `${piggyCountdownDays}天`}</strong>
              </div>
              <div className={`money-brief-chip ${todayNet > 0 ? 'positive' : todayNet < 0 ? 'negative' : ''}`}>
                <span>今日净额</span>
                <strong>{formatSignedAmount(todayNet)}</strong>
              </div>
            </div>

            <div className="money-action-grid money-calendar-actions money-mobile-actions" role="group" aria-label="收支视图">
              <button type="button" className="money-action-button" onClick={() => setInsightView('trend')}>
                <BarChart3 size={18} />
                分类
              </button>
              <button type="button" className="money-action-button" onClick={() => setInsightView('history')}>
                <History size={18} />
                流水
              </button>
            </div>
          </section>
        </>
      )}

      {isModalOpen ? createPortal(
        <>
          <div className="popover-backdrop" onClick={() => setIsModalOpen(false)} />
          <div className="popover-card record-popover-card">
            <form className="data-form" onSubmit={handleAddRecord}>
              <div className="segmented-control">
                <button
                  type="button"
                  className={`segmented-button expense ${formType === 'expense' ? 'active' : ''}`}
                  onClick={() => {
                    setFormType('expense');
                    setFormCategory('餐饮');
                  }}
                >
                  支出
                </button>
                <button
                  type="button"
                  className={`segmented-button income ${formType === 'income' ? 'active' : ''}`}
                  onClick={() => {
                    setFormType('income');
                    setFormCategory('工资');
                  }}
                >
                  收入
                </button>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="money-amount">
                  金额
                </label>
                <input
                  id="money-amount"
                  className="data-input large"
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={formAmount}
                  onChange={(event) => setFormAmount(event.target.value)}
                  placeholder="比如 36.50"
                  autoFocus
                  required
                />
              </div>

              <div className="form-field">
                <label className="form-label">分类</label>
                <div className="category-grid">
                  {categories.map((category) => (
                    <button
                      key={category}
                      type="button"
                      className={`category-chip ${formType} ${formCategory === category ? 'active' : ''}`}
                      onClick={() => setFormCategory(category)}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="money-note">
                  备注
                </label>
                <input
                  id="money-note"
                  className="data-input"
                  type="text"
                  value={formNote}
                  onChange={(event) => setFormNote(event.target.value)}
                  placeholder="比如 午饭、打车、工资到账"
                />
              </div>

              <button type="submit" className="primary-button primary-button-full">
                保存记录
              </button>
            </form>
          </div>
        </>,
        document.body,
      ) : null}

      {insightView ? createPortal(
        <>
          <div className="popover-backdrop" onClick={() => setInsightView(null)} />
          <section className="popover-card money-insight-card" aria-label="收支详情">
            {renderInsightContent()}
          </section>
        </>,
        document.body,
      ) : null}

      {deleteTarget ? (
        <DeleteConfirmDialog
          title="确认删除这笔流水？"
          description="删除后无法恢复，请再确认一次。"
          details={[
            `${deleteTarget.type === 'income' ? '收入' : '支出'} · ${deleteTarget.category} · ￥${formatAmount(
              deleteTarget.amount,
            )}`,
            `日期：${formatDisplayDate(deleteTarget.date)}`,
            deleteTarget.note ? `备注：${deleteTarget.note}` : '备注：无',
          ]}
          isDeleting={isDeleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => void handleConfirmDelete()}
        />
      ) : null}
    </div>
  );
}

function sumRecords(records: MoneyRecord[], type: MoneyType) {
  return records.filter((record) => record.type === type).reduce((sum, record) => sum + record.amount, 0);
}

function buildDailyTotals(records: MoneyRecord[]) {
  const totals = new Map<string, DayTotals>();

  for (const record of records) {
    const current = totals.get(record.date) ?? { count: 0, expense: 0, income: 0 };
    current.count += 1;
    if (record.type === 'income') {
      current.income += record.amount;
    } else {
      current.expense += record.amount;
    }
    totals.set(record.date, current);
  }

  return totals;
}

function buildMonthSummaries(records: MoneyRecord[]) {
  const summaries = new Map<string, MonthSummary>();

  for (const record of records) {
    const key = record.date.slice(0, 7);
    const current = summaries.get(key) ?? createEmptyMonthSummary(key);
    current.count += 1;
    if (record.type === 'income') {
      current.income += record.amount;
    } else {
      current.expense += record.amount;
    }
    current.balance = current.income - current.expense;
    summaries.set(key, current);
  }

  return [...summaries.values()].sort((left, right) => left.key.localeCompare(right.key));
}

function buildExpenseCategorySummaries(records: MoneyRecord[], monthKey: string): ExpenseCategorySummary[] {
  const totals = new Map<string, number>();

  for (const record of records) {
    if (record.type !== 'expense' || !record.date.startsWith(monthKey)) {
      continue;
    }

    const category = normalizeMoneyCategory('expense', record.category, record.note);
    totals.set(category, (totals.get(category) ?? 0) + record.amount);
  }

  const entries = [...totals.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((left, right) => right.amount - left.amount);
  const totalAmount = entries.reduce((sum, item) => sum + item.amount, 0);

  return entries.map((item) => ({
    ...item,
    share: totalAmount > 0 ? item.amount / totalAmount : 0,
  }));
}

function createEmptyMonthSummary(key: string): MonthSummary {
  return {
    balance: 0,
    count: 0,
    depositDate: `${shiftMonthKey(key, 1)}-10`,
    expense: 0,
    income: 0,
    key,
  };
}

function buildCalendarCells(monthKey: string) {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const cells: Array<null | string> = Array.from({ length: mondayOffset }, () => null);

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${monthKey}-${String(day).padStart(2, '0')}`);
  }

  while (cells.length % 7 !== 0) {
    cells.push(null);
  }

  return cells;
}

function shiftMonthKey(monthKey: string, offset: number) {
  const [year, month] = monthKey.split('-').map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string) {
  const [year, month] = monthKey.split('-');
  return `${year}.${month}`;
}

function formatShortAmount(amount: number) {
  if (amount >= 10000) {
    return `${Number((amount / 10000).toFixed(1))}w`;
  }

  if (amount >= 1000) {
    return `${Number((amount / 1000).toFixed(1))}k`;
  }

  if (amount >= 100) {
    return String(Math.round(amount));
  }

  return formatAmount(amount);
}

function formatSignedAmount(amount: number) {
  if (amount === 0) {
    return '￥0';
  }

  const prefix = amount > 0 ? '+' : '-';
  return `${prefix}￥${formatAmount(Math.abs(amount))}`;
}

function formatPercentage(value: number) {
  return `${Number((value * 100).toFixed(1))}%`;
}

function formatAmount(amount: number) {
  return amount.toLocaleString('zh-CN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  });
}

function getDaysUntil(targetDate: string, currentDate: string) {
  const target = parseDateString(targetDate);
  const current = parseDateString(currentDate);
  const millisecondsPerDay = 24 * 60 * 60 * 1000;
  return Math.max(0, Math.round((target.getTime() - current.getTime()) / millisecondsPerDay));
}

function parseDateString(dateString: string) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Date(year, month - 1, day);
}
