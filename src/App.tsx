import { Suspense, lazy, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  AudioWaveform,
  BookOpen,
  BrainCircuit,
  ChevronRight,
  Loader,
  MessageCircle,
  Moon,
  PiggyBank,
  Plus,
  Radio,
  Sparkles,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { useSisterChat } from './context/SisterChatContext';
import { ErrorBoundary } from './components/Shared/ErrorBoundary';
import { ButterflyIcon } from './components/Shared/ButterflyIcon';
import {
  MEMORY_RECORDS_CHANGED_EVENT,
  addMemoryRecord,
  deleteMemoryRecord,
  fetchMemoryRecords,
  type MemoryRecord,
} from './lib/appData';
import { useEscapeToClose } from './hooks/useEscapeToClose';
import type { SisterModelProvider } from './lib/sisterChat';
import { runDueDailySummaryAutomation } from './lib/dailySummary';
import { formatDisplayDate } from './lib/date';
import { useToast } from './context/ToastContext';

const ChatDashboard = lazy(() => import('./components/Chat/ChatDashboard'));
const MusicDashboard = lazy(() => import('./components/Music/MusicDashboard'));
const DiaryDashboard = lazy(() => import('./components/Diary/DiaryDashboard'));
const WeightDashboard = lazy(() => import('./components/Weight/WeightDashboard'));
const MoneyDashboard = lazy(() => import('./components/Money/MoneyDashboard'));

type TabId = 'chat' | 'music' | 'diary' | 'weight' | 'money';
type ThemeId = 'rose' | 'green' | 'blue';
type AppearanceMode = 'day' | 'night';

const TAB_STORAGE_KEY = 'mine.active-tab';
const THEME_STORAGE_KEY = 'mine.theme';
const APPEARANCE_STORAGE_KEY = 'mine.appearance';

const THEMES: Array<{ color: string; id: ThemeId; label: string }> = [
  { color: '#c2a3a3', id: 'rose', label: '玫瑰' },
  { color: '#a3b198', id: 'green', label: '鼠尾草' },
  { color: '#97a8b6', id: 'blue', label: '雾蓝' },
];

const TABS = [
  { id: 'chat', icon: MessageCircle, title: 'Aurora' },
  { id: 'music', icon: Radio, title: 'Music' },
  { id: 'diary', icon: AudioWaveform, title: '每日回声' },
  { id: 'weight', icon: Activity, title: '体重记录' },
  { id: 'money', icon: PiggyBank, title: '收支记录' },
] as const satisfies ReadonlyArray<{
  icon: typeof MessageCircle;
  id: TabId;
  title: string;
}>;

const MODEL_PROVIDERS: Array<{
  description: string;
  icon: typeof Sparkles;
  id: SisterModelProvider;
  label: string;
}> = [
  {
    description: 'MiMo API',
    icon: Sparkles,
    id: 'mimo',
    label: 'MiMo',
  },
  {
    description: 'DeepSeek 接口',
    icon: BrainCircuit,
    id: 'deepseek',
    label: 'DeepSeek',
  },
];

function getMemoryErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  if (/row-level security|permission|42501/i.test(message)) {
    return '数据库没有放开长期记忆的写入权限。';
  }

  if (/fetch failed|failed to fetch|network/i.test(message)) {
    return '长期记忆暂时连不上数据库。';
  }

  return message || '长期记忆没有保存成功。';
}

function readStoredValue<T extends string>(key: string, fallbackValue: T, allowedValues: readonly T[]) {
  if (typeof window === 'undefined') {
    return fallbackValue;
  }

  const storedValue = window.localStorage.getItem(key);
  return storedValue && allowedValues.includes(storedValue as T) ? (storedValue as T) : fallbackValue;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    readStoredValue(TAB_STORAGE_KEY, 'chat', ['chat', 'music', 'diary', 'weight', 'money']),
  );
  const [theme, setTheme] = useState<ThemeId>(() =>
    readStoredValue(THEME_STORAGE_KEY, 'rose', ['rose', 'green', 'blue']),
  );
  const [appearance, setAppearance] = useState<AppearanceMode>(() =>
    readStoredValue(APPEARANCE_STORAGE_KEY, 'day', ['day', 'night']),
  );
  const [isDockPanelOpen, setIsDockPanelOpen] = useState(false);
  const [isMemoryManagerOpen, setIsMemoryManagerOpen] = useState(false);
  const [memoryDraft, setMemoryDraft] = useState('');
  const [isMemorySaving, setIsMemorySaving] = useState(false);
  const [memoryError, setMemoryError] = useState('');
  const [memoryRecords, setMemoryRecords] = useState<MemoryRecord[]>([]);
  const navTrackRef = useRef<HTMLDivElement | null>(null);
  const autoSummaryToastDateRef = useRef('');
  const { hasUnreadMessages, markAsRead, modelProvider, setModelProvider } = useSisterChat();
  const { showToast } = useToast();
  const AppearanceIcon = appearance === 'night' ? Moon : Sun;
  const nextAppearance: AppearanceMode = appearance === 'night' ? 'day' : 'night';

  useEscapeToClose(isDockPanelOpen, () => setIsDockPanelOpen(false));
  useEscapeToClose(isMemoryManagerOpen, () => setIsMemoryManagerOpen(false));

  useEffect(() => {
    if (activeTab === 'chat' && markAsRead) {
      markAsRead();
    }
  }, [activeTab, markAsRead]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-appearance', appearance);
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, appearance);
  }, [appearance]);

  useEffect(() => {
    window.localStorage.setItem(TAB_STORAGE_KEY, activeTab);
  }, [activeTab]);

  useEffect(() => {
    let isDisposed = false;
    let isChecking = false;

    async function checkDailySummaryAutomation() {
      if (isChecking) {
        return;
      }

      isChecking = true;

      try {
        const result = await runDueDailySummaryAutomation(modelProvider);
        if (
          !isDisposed &&
          result.status === 'generated' &&
          autoSummaryToastDateRef.current !== result.record.date
        ) {
          autoSummaryToastDateRef.current = result.record.date;
          showToast(`${formatDisplayDate(result.record.date)} 的每日回声已生成。`, 'info');
        }
      } catch (error) {
        console.warn('Failed to run daily summary automation', error);
      } finally {
        isChecking = false;
      }
    }

    void checkDailySummaryAutomation();
    const intervalId = window.setInterval(checkDailySummaryAutomation, 60_000);

    return () => {
      isDisposed = true;
      window.clearInterval(intervalId);
    };
  }, [modelProvider, showToast]);

  useEffect(() => {
    const activeNavItem = navTrackRef.current?.querySelector<HTMLElement>('.nav-item.active');
    activeNavItem?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [activeTab]);

  useEffect(() => {
    let isCancelled = false;

    async function loadMemoryRecords() {
      try {
        const records = await fetchMemoryRecords();
        if (!isCancelled) {
          setMemoryRecords(records);
        }
      } catch (error) {
        console.warn('Failed to load Aurora memories', error);
        if (!isCancelled) {
          setMemoryError(getMemoryErrorMessage(error));
        }
      }
    }

    function handleMemoryRecordsChanged() {
      void loadMemoryRecords();
    }

    void loadMemoryRecords();
    window.addEventListener(MEMORY_RECORDS_CHANGED_EVENT, handleMemoryRecordsChanged);

    return () => {
      isCancelled = true;
      window.removeEventListener(MEMORY_RECORDS_CHANGED_EVENT, handleMemoryRecordsChanged);
    };
  }, []);

  async function handleAddMemory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanedText = memoryDraft.trim();
    if (!cleanedText) {
      return;
    }

    setIsMemorySaving(true);
    setMemoryError('');

    try {
      await addMemoryRecord(cleanedText);
      setMemoryRecords(await fetchMemoryRecords());
      setMemoryDraft('');
    } catch (error) {
      console.warn('Failed to save Aurora memory', error);
      setMemoryError(getMemoryErrorMessage(error));
    } finally {
      setIsMemorySaving(false);
    }
  }

  async function handleDeleteMemory(recordId: string) {
    setMemoryError('');

    try {
      await deleteMemoryRecord(recordId);
      setMemoryRecords(await fetchMemoryRecords());
    } catch (error) {
      console.warn('Failed to delete Aurora memory', error);
      setMemoryError(getMemoryErrorMessage(error));
    }
  }

  function openMemoryManager() {
    setIsMemoryManagerOpen(true);
    setIsDockPanelOpen(false);
  }

  const activeIndex = TABS.findIndex((tab) => tab.id === activeTab);
  const showNotificationDot = activeTab !== 'chat' && hasUnreadMessages;

  return (
    <div className="app-container">
      <div className={`data-panel data-panel-${activeTab}`}>
        <ErrorBoundary fallbackLabel="面板加载出了点问题">
          <Suspense
            fallback={
              <div className="loading-state full-panel-loader">
                <Loader className="spin" size={18} />
                正在加载面板...
              </div>
            }
          >
            {activeTab === 'chat' && <ChatDashboard />}
            <div
              className={`persistent-tab-panel ${activeTab === 'music' ? 'active' : 'hidden'}`}
              aria-hidden={activeTab !== 'music'}
            >
              <MusicDashboard />
            </div>
            {activeTab === 'diary' && <DiaryDashboard />}
            {activeTab === 'weight' && <WeightDashboard />}
            {activeTab === 'money' && <MoneyDashboard />}
          </Suspense>
        </ErrorBoundary>
      </div>

      <aside className="sidebar">
        <button
          type="button"
          className={`dock-butterfly-button ${isDockPanelOpen ? 'active' : ''}`}
          onClick={() => setIsDockPanelOpen((currentValue) => !currentValue)}
          title="记忆与主题"
          aria-label="记忆与主题"
          aria-expanded={isDockPanelOpen}
        >
          <ButterflyIcon />
        </button>

        <div className="nav-track" aria-label="功能切换" ref={navTrackRef}>
          <div className={`nav-slider pos-${activeIndex}`} />

          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                className={`nav-item ${isActive ? 'active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                title={tab.title}
                aria-label={tab.title}
                type="button"
              >
                <Icon size={20} />
                {tab.id === 'chat' && showNotificationDot ? <span className="nav-dot" /> : null}
              </button>
            );
          })}
        </div>

      </aside>

      {isDockPanelOpen ? (
        <>
          <div className="dock-panel-backdrop" onClick={() => setIsDockPanelOpen(false)} />
          <section className="dock-panel" aria-label="Aurora 控制台">
            <div className="dock-panel-header">
              <div>
                <div className="dock-panel-title">Aurora 控制台</div>
                <div className="dock-panel-subtitle">模型与主题</div>
              </div>
              <button
                type="button"
                className="dock-appearance-toggle"
                onClick={() => setAppearance(nextAppearance)}
                aria-label={appearance === 'night' ? '切换到日间' : '切换到夜间'}
                title={appearance === 'night' ? '切换到日间' : '切换到夜间'}
              >
                <AppearanceIcon size={18} strokeWidth={2.2} />
              </button>
            </div>

            <div className="dock-panel-section">
              <button type="button" className="dock-memory-button" onClick={openMemoryManager}>
                <span className="dock-memory-icon">
                  <BookOpen size={18} strokeWidth={2.2} />
                </span>
                <span className="dock-memory-copy">
                  <strong>长期记忆</strong>
                  <span>{memoryRecords.length > 0 ? `已记住 ${memoryRecords.length} 件事` : '还没有长期记忆'}</span>
                </span>
                <ChevronRight size={17} strokeWidth={2.2} />
              </button>
              {memoryError ? <div className="memory-error" role="alert">{memoryError}</div> : null}
            </div>

            <div className="dock-panel-section">
              <div className="dock-section-title">模型</div>
              <div className="dock-model-list" aria-label="模型切换">
                {MODEL_PROVIDERS.map((providerOption) => {
                  const Icon = providerOption.icon;
                  const isActive = modelProvider === providerOption.id;

                  return (
                    <button
                      key={providerOption.id}
                      type="button"
                      className={`dock-model-option ${isActive ? 'active' : ''}`}
                      onClick={() => setModelProvider(providerOption.id)}
                      aria-pressed={isActive}
                    >
                      <Icon size={16} />
                      <span>
                        <strong>{providerOption.label}</strong>
                        <small>{providerOption.description}</small>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="dock-panel-section">
              <div className="dock-section-title">主题色</div>
              <div className="dock-theme-list" aria-label="主题切换">
                {THEMES.map((themeOption) => (
                  <button
                    key={themeOption.id}
                    type="button"
                    className={`dock-theme-option ${theme === themeOption.id ? 'active' : ''}`}
                    onClick={() => setTheme(themeOption.id)}
                    aria-pressed={theme === themeOption.id}
                  >
                    <span className="dock-theme-swatch" style={{ backgroundColor: themeOption.color }} />
                    <span>{themeOption.label}</span>
                  </button>
                ))}
              </div>
            </div>

          </section>
        </>
      ) : null}

      {isMemoryManagerOpen ? (
        <>
          <div className="popover-backdrop" onClick={() => setIsMemoryManagerOpen(false)} />
          <section className="popover-card memory-manager-card" aria-label="长期记忆管理">
            <div className="memory-manager-header">
              <div>
                <div className="memory-manager-title">长期记忆</div>
                <div className="memory-manager-subtitle">
                  {memoryRecords.length > 0 ? `已记住 ${memoryRecords.length} 件事` : '把重要的事交给 Aurora'}
                </div>
              </div>
              <button
                type="button"
                className="memory-manager-close"
                onClick={() => setIsMemoryManagerOpen(false)}
                aria-label="关闭长期记忆管理"
              >
                <X size={16} strokeWidth={2.2} />
              </button>
            </div>

            <form className="memory-form" onSubmit={handleAddMemory}>
              <input
                className="memory-input"
                type="text"
                value={memoryDraft}
                onChange={(event) => setMemoryDraft(event.target.value)}
                placeholder="记住一件事"
                maxLength={120}
              />
              <button
                type="submit"
                className="memory-add-button"
                disabled={!memoryDraft.trim() || isMemorySaving}
                aria-label="添加记忆"
              >
                {isMemorySaving ? <Loader className="spin" size={15} /> : <Plus size={16} />}
              </button>
            </form>
            {memoryError ? <div className="memory-error" role="alert">{memoryError}</div> : null}

            <div className="memory-list memory-manager-list">
              {memoryRecords.length === 0 ? (
                <div className="memory-empty">还没有长期记忆</div>
              ) : (
                memoryRecords.map((record) => (
                  <div key={record.id} className="memory-item">
                    <span>{record.text}</span>
                    <button
                      type="button"
                      className="memory-delete-button"
                      onClick={() => void handleDeleteMemory(record.id)}
                      aria-label="删除记忆"
                      title="删除记忆"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
