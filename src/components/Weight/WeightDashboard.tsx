import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, Loader, Plus, Scale, Target, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import {
  CategoryScale,
  Chart as ChartJS,
  Filler,
  Legend,
  LineElement,
  LinearScale,
  PointElement,
  Title,
  Tooltip,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import {
  WEIGHT_RECORDS_CHANGED_EVENT,
  addWeightRecord,
  deleteWeightRecord,
  fetchWeightRecords,
  sortRecordsByDate,
  type WeightRecord,
} from '../../lib/appData';
import { useSisterChat } from '../../context/SisterChatContext';
import { useToast } from '../../context/ToastContext';
import { formatDisplayDate, formatMonthDay, getTodayDateString } from '../../lib/date';
import { getDefaultStorageNotice, getErrorMessage, type NoticeState } from '../../lib/dashboard';
import { APP_FONT_FAMILY } from '../../lib/fontFamily';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { NoticeBanner } from '../Shared/NoticeBanner';
import { StorageStatusChip } from '../Shared/StorageStatusChip';
import { DeleteConfirmDialog } from '../Shared/DeleteConfirmDialog';
import { useThemeColors, withAlpha } from '../../lib/themeColors';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Title, Tooltip, Filler, Legend);

const TARGET_WEIGHT = 90;
const HEIGHT_CM = 182;
const HEIGHT_M = HEIGHT_CM / 100;
const DEFAULT_NOTICE = getDefaultStorageNotice('当前处于本地模式，体重数据会保存在这台设备里。');

export default function WeightDashboard() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [deleteTarget, setDeleteTarget] = useState<WeightRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [records, setRecords] = useState<WeightRecord[]>([]);
  const [notice, setNotice] = useState<NoticeState>(DEFAULT_NOTICE);
  const [formWeight, setFormWeight] = useState('');
  const [formNote, setFormNote] = useState('');
  const { reactToActivity, statusText } = useSisterChat();
  const themeColors = useThemeColors();
  const { showToast } = useToast();

  useEffect(() => {
    void loadRecords();

    function handleWeightRecordsChanged() {
      void loadRecords({ silent: true });
    }

    window.addEventListener(WEIGHT_RECORDS_CHANGED_EVENT, handleWeightRecordsChanged);

    return () => {
      window.removeEventListener(WEIGHT_RECORDS_CHANGED_EVENT, handleWeightRecordsChanged);
    };
  }, []);

  useEscapeToClose(isModalOpen, () => setIsModalOpen(false));

  async function loadRecords(options: { silent?: boolean } = {}) {
    if (!options.silent) {
      setIsLoading(true);
    }

    try {
      const nextRecords = await fetchWeightRecords();
      setRecords(nextRecords);
      setNotice(DEFAULT_NOTICE);
    } catch (error) {
      setNotice({
        tone: 'error',
        text: getErrorMessage(error, '体重记录加载失败，请稍后再试。'),
      });
    } finally {
      if (!options.silent) {
        setIsLoading(false);
      }
    }
  }

  const latestRecord = records.at(-1) ?? null;
  const firstRecord = records.at(0) ?? null;
  const previousRecord = records.length > 1 ? records.at(-2) ?? null : null;
  const currentWeight = latestRecord?.weight ?? null;
  const bmi = currentWeight ? Number((currentWeight / (HEIGHT_M * HEIGHT_M)).toFixed(1)) : null;
  const diffToTarget = currentWeight ? Number((currentWeight - TARGET_WEIGHT).toFixed(1)) : null;
  const deltaFromPrevious =
    currentWeight !== null && previousRecord ? Number((currentWeight - previousRecord.weight).toFixed(1)) : null;
  const deltaTone = deltaFromPrevious === null || deltaFromPrevious === 0 ? 'steady' : deltaFromPrevious < 0 ? 'down' : 'up';
  const DeltaIcon = deltaTone === 'down' ? TrendingDown : deltaTone === 'up' ? TrendingUp : Activity;
  const deltaLabel =
    deltaFromPrevious === null
      ? '等下一次记录后看变化'
      : deltaFromPrevious === 0
        ? '和上次一样稳'
        : `${deltaFromPrevious > 0 ? '+' : ''}${deltaFromPrevious.toFixed(1)} kg / 较上次`;
  const startWeight = firstRecord?.weight ?? null;
  const targetProgress =
    currentWeight === null || startWeight === null
      ? 0
      : Math.max(
          0,
          Math.min(
            100,
            Math.round(
              startWeight > TARGET_WEIGHT
                ? ((startWeight - currentWeight) / Math.max(startWeight - TARGET_WEIGHT, 0.1)) * 100
                : ((currentWeight - startWeight) / Math.max(TARGET_WEIGHT - startWeight, 0.1)) * 100,
            ),
          ),
        );
  const targetCaption =
    diffToTarget === null
      ? '先记一次，再看趋势'
      : diffToTarget > 0
        ? `还差 ${diffToTarget.toFixed(1)} kg`
        : diffToTarget < 0
          ? `已经低于目标 ${Math.abs(diffToTarget).toFixed(1)} kg`
          : '刚好到目标';
  const trendRecords = records.slice(-7);
  const recentRecords = records.slice(-10).reverse();
  const trendWeights = trendRecords.map((record) => record.weight);
  const chartMin =
    trendWeights.length > 0 ? Math.floor(Math.min(...trendWeights, TARGET_WEIGHT) - 1) : TARGET_WEIGHT - 5;
  const chartMax =
    trendWeights.length > 0 ? Math.ceil(Math.max(...trendWeights, TARGET_WEIGHT) + 1) : TARGET_WEIGHT + 5;

  const summaryCards = [
    {
      label: '当前体重',
      value: currentWeight ? currentWeight.toFixed(1) : '--',
      unit: 'kg',
      caption: latestRecord ? `最近一次记录于 ${formatDisplayDate(latestRecord.date)}` : '先记下今天的体重',
    },
    {
      label: '距离目标',
      value: diffToTarget === null ? '--' : `${diffToTarget > 0 ? '+' : ''}${diffToTarget.toFixed(1)}`,
      unit: 'kg',
      caption:
        diffToTarget === null
          ? `目标体重 ${TARGET_WEIGHT} kg`
          : diffToTarget > 0
            ? '还在往目标靠近'
            : diffToTarget < 0
              ? '已经比目标再轻一点点'
              : '刚好到达目标',
    },
    {
      label: '当前 BMI',
      value: bmi ? bmi.toFixed(1) : '--',
      unit: '',
      caption:
        bmi === null
          ? `按身高 ${HEIGHT_CM} cm 估算`
          : bmi < 18.5
            ? '偏轻'
            : bmi < 24
              ? '正常范围'
              : bmi < 28
                ? '略高'
                : '偏高',
    },
  ];

  const chartData = {
    labels: trendRecords.map((record) => formatMonthDay(record.date)),
    datasets: [
      {
        fill: true,
        label: '体重 (kg)',
        data: trendRecords.map((record) => record.weight),
        borderColor: themeColors.success,
        backgroundColor: withAlpha(themeColors.success, 0.25),
        pointBackgroundColor: themeColors.chartPointBg,
        pointBorderColor: themeColors.success,
        pointBorderWidth: 2,
        pointRadius: 4,
      },
      {
        fill: false,
        label: '目标体重',
        data: Array(trendRecords.length).fill(TARGET_WEIGHT),
        borderColor: themeColors.chartTargetLine,
        borderDash: [6, 4],
        pointRadius: 0,
        tension: 0,
      },
    ],
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        labels: {
          color: themeColors.textSecondary,
          font: { family: APP_FONT_FAMILY, size: 12 },
        },
      },
      tooltip: {
        backgroundColor: themeColors.chartTooltipBg,
        titleColor: themeColors.textPrimary,
        bodyColor: themeColors.textSecondary,
        borderColor: themeColors.chartTooltipBorder,
        borderWidth: 1,
        padding: 12,
        boxPadding: 6,
        usePointStyle: true,
      },
    },
    scales: {
      y: {
        min: chartMin,
        max: chartMax,
        grid: { color: themeColors.chartGrid },
        ticks: {
          color: themeColors.textSecondary,
          font: { family: APP_FONT_FAMILY },
        },
        border: { display: false },
      },
      x: {
        grid: { display: false },
        ticks: {
          color: themeColors.textSecondary,
          font: { family: APP_FONT_FAMILY },
        },
        border: { display: false },
      },
    },
  };

  async function handleAddRecord(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsedWeight = Number(formWeight);
    if (!Number.isFinite(parsedWeight) || parsedWeight < 20 || parsedWeight > 300) {
      setNotice({
        tone: 'error',
        text: '体重请输入 20 到 300 之间的有效数字。',
      });
      return;
    }

    try {
      const savedRecord = await addWeightRecord({
        date: getTodayDateString(),
        note: formNote.trim(),
        weight: Number(parsedWeight.toFixed(1)),
      });

      setRecords((currentRecords) => sortRecordsByDate([...currentRecords, savedRecord]));
      setFormWeight('');
      setFormNote('');
      setIsModalOpen(false);
      setNotice(DEFAULT_NOTICE);
      showToast('体重记录已保存，哥哥辛苦啦。');

      const summary = `哥哥刚记了体重 ${savedRecord.weight.toFixed(1)}kg${
        savedRecord.note ? `，备注是“${savedRecord.note}”` : ''
      }。`;
      void reactToActivity({ kind: 'weight', summary });
    } catch (error) {
      setNotice({
        tone: 'error',
        text: getErrorMessage(error, '体重保存失败，请稍后再试。'),
      });
    }
  }

  async function handleDelete(recordId: string) {
    showToast('正在删除记录...');

    try {
      await deleteWeightRecord(recordId);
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

  return (
    <div className="app-shell weight-app-shell">
      <div className="panel-header weight-panel-header">
        <div className="panel-heading">
          <h1>体重记录</h1>
          <p>每天记一次就够了，重点是看趋势慢慢变清楚，不是盯着单天波动较劲。</p>
        </div>

        <div className="header-actions weight-header-actions">
          {statusText ? <span className="status-chip sister-status-chip">{statusText}</span> : null}
          <StorageStatusChip />
          <button type="button" className="primary-button weight-add-button" onClick={() => setIsModalOpen(true)}>
            <Plus size={17} />
            <span>记录今天</span>
          </button>
        </div>
      </div>

      <NoticeBanner notice={notice} />

      <section className="weight-hero-panel">
        <div className="weight-hero-main">
          <div className="weight-hero-kicker">
            <Scale size={17} strokeWidth={2.2} />
            当前体重
          </div>
          <div className="weight-current-value">
            <span>{currentWeight ? currentWeight.toFixed(1) : '--'}</span>
            <small>kg</small>
          </div>
          <div className={`weight-delta-pill ${deltaTone}`}>
            <DeltaIcon size={16} strokeWidth={2.2} />
            <span>{deltaLabel}</span>
          </div>
        </div>

        <div className="weight-goal-panel">
          <div className="weight-goal-header">
            <span className="weight-goal-icon">
              <Target size={17} strokeWidth={2.2} />
            </span>
            <div>
              <strong>目标 {TARGET_WEIGHT} kg</strong>
              <span>{targetCaption}</span>
            </div>
          </div>
          <div className="weight-progress-track" aria-label={`目标进度 ${targetProgress}%`}>
            <span style={{ width: `${targetProgress}%` }} />
          </div>
          <div className="weight-goal-footer">
            <span>{targetProgress}%</span>
            <span>{firstRecord ? `从 ${formatDisplayDate(firstRecord.date)} 开始` : '先留下一条记录'}</span>
          </div>
        </div>
      </section>

      <div className="dashboard-cards weight-summary-grid">
        {summaryCards.map((card) => (
          <div key={card.label} className="dashboard-card weight-metric-card">
            <div className="dashboard-card-label">{card.label}</div>
            <div className="dashboard-card-value">
              <span>{card.value}</span>
              {card.unit ? <span className="dashboard-card-unit">{card.unit}</span> : null}
            </div>
            <div className="dashboard-card-caption">{card.caption}</div>
          </div>
        ))}
      </div>

      <div className="dashboard-content weight-content">
        <section className="panel-section chart-panel weight-chart-panel">
          <div className="section-header">
            <div>
              <div className="section-title">最近 7 次记录</div>
              <div className="section-subtitle">保留最近的变化，图表会更清爽一点。</div>
            </div>
          </div>

          {isLoading ? (
            <div className="loading-state">
              <Loader className="spin" size={18} />
              正在读取体重数据...
            </div>
          ) : trendRecords.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-title">还没有体重记录</div>
              <div className="empty-state-text">记下今天的体重后，Aurora 也会顺手来跟你说句话。</div>
              <button
                type="button"
                className="primary-button"
                style={{ marginTop: '12px' }}
                onClick={() => setIsModalOpen(true)}
              >
                + 记录今天
              </button>
            </div>
          ) : (
            <div className="chart-wrap">
              <Line data={chartData} options={chartOptions} />
            </div>
          )}
        </section>

        <section className="panel-section weight-history-panel">
          <div className="section-header">
            <div>
              <div className="section-title">最近记录</div>
              <div className="section-subtitle">默认展示最近 10 条，方便回看和纠错。</div>
            </div>
            <span className="muted-text">{records.length} 条记录</span>
          </div>

          {isLoading ? (
            <div className="loading-state">
              <Loader className="spin" size={18} />
              正在整理历史记录...
            </div>
          ) : recentRecords.length === 0 ? (
            <div className="empty-state">
              <div className="empty-state-title">这里还是空着</div>
              <div className="empty-state-text">从第一条开始也没关系，趋势总是慢慢长出来的。</div>
            </div>
          ) : (
            <div className="history-list weight-history-list">
              {recentRecords.map((record) => (
                <div key={record.id} className="history-item weight-history-item">
                  <div className="history-main weight-history-main">
                    <div className="history-title">{record.weight.toFixed(1)} kg</div>
                    <div className="history-description">
                      {formatDisplayDate(record.date)}
                      {record.note ? ` 路 ${record.note}` : ' 路 无备注'}
                    </div>
                  </div>

                  <button type="button" className="danger-button weight-delete-button" onClick={() => setDeleteTarget(record)}>
                    <Trash2 size={14} />
                    删除
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {isModalOpen ? createPortal(
        <>
          <div className="popover-backdrop" onClick={() => setIsModalOpen(false)} />
          <div className="popover-card record-popover-card">
            <form className="data-form" onSubmit={handleAddRecord}>
              <div className="form-field">
                <label className="form-label" htmlFor="weight-value">
                  体重 (kg)
                </label>
                <input
                  id="weight-value"
                  className="data-input large"
                  type="number"
                  step="0.1"
                  min="20"
                  max="300"
                  value={formWeight}
                  onChange={(event) => setFormWeight(event.target.value)}
                  placeholder="比如 92.6"
                  autoFocus
                  required
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="weight-note">
                  备注
                </label>
                <input
                  id="weight-note"
                  className="data-input"
                  type="text"
                  value={formNote}
                  onChange={(event) => setFormNote(event.target.value)}
                  placeholder="比如 早起空腹"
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

      {deleteTarget ? (
        <DeleteConfirmDialog
          title="确认删除这条体重记录？"
          description="删除后无法恢复，请再确认一次。"
          details={[
            `${deleteTarget.weight.toFixed(1)} kg`,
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
