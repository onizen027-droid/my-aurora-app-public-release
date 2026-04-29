import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import {
  addMemoryRecord,
  addMoneyRecord,
  addWeightRecord,
  deleteMoneyRecord,
  deleteWeightRecord,
  fetchChatMessageBySource,
  fetchMoneyRecords,
  fetchChatMessages,
  fetchWeightRecords,
  saveChatMessage,
  storageMode,
  updateMoneyRecord,
  updateWeightRecord,
  type ChatMessageRecord,
} from '../lib/appData';
import { getChatWindowInfo, getCurrentConversationKey, getPreviousConversationKey } from '../lib/date';
import {
  buildAuroraMusicContext,
  requestAuroraMusicPlayback,
  requestAuroraMusicUnlock,
  type AuroraMusicChoice,
  type AuroraMusicControlResult,
  type AuroraMusicPlayRequest,
} from '../lib/musicControl';
import {
  CHAT_SYNC_INTERVAL,
  CHAT_STATUS_VISIBLE_DURATION,
  CONVERSATION_KEY_CHECK_INTERVAL,
  MIN_TYPING_DELAY,
  MAX_TYPING_JITTER,
  TYPING_BASE_DELAY,
} from '../lib/constants';
import {
  buildFallbackMessage,
  buildActionErrorMessage,
  buildPreviousWindowSummary,
  buildSisterReferenceContext,
  createMessage,
  fromStoredMessage,
  getLatestAssistantMessage,
  getTypingStatus,
  isSameMessageSet,
  normalizeReplyPayload,
  serializeReasoningForStorage,
  sleep,
  toApiHistory,
  upsertMessage,
  type SisterActivityKind,
  type SisterActivityPayload,
  type ChatImageAttachment,
  type SisterMessage,
  type SisterMessageSource,
  type SisterMemoryAction,
  type SisterModelProvider,
  type SisterMusicAction,
  type SisterRecordAction,
} from '../lib/sisterChat';

export type {
  SisterActivityKind,
  SisterActivityPayload,
  SisterMessage,
  SisterMessageRole,
  SisterMessageSource,
} from '../lib/sisterChat';

interface SisterChatContextValue {
  isTyping: boolean;

  messages: SisterMessage[];
  reactToActivity: (payload: SisterActivityPayload) => Promise<void>;
  sendUserMessage: (text: string, imageAttachments?: ChatImageAttachment[]) => Promise<void>;
  statusText: string | null;
  hasUnreadMessages: boolean;
  markAsRead: () => void;
  modelProvider: SisterModelProvider;
  setModelProvider: (provider: SisterModelProvider) => void;
  ttsEnabled: boolean;
  ttsSpeaking: boolean;
  toggleTts: () => void;
}

const UNREAD_STORAGE_KEY = 'mine.sister-unread';
const PROVIDER_STORAGE_KEY = 'mine.sister-provider';
const LEGACY_CONVERSATION_KEY = 'default';
import { useCloudTTS } from '../hooks/useCloudTTS';

const SisterChatContext = createContext<SisterChatContextValue | null>(null);

function getInitialMessages() {
  return [];
}

function getInitialProvider(): SisterModelProvider {
  if (typeof window === 'undefined') {
    return 'mimo';
  }

  const storedProvider = window.localStorage.getItem(PROVIDER_STORAGE_KEY);
  return storedProvider === 'mimo' || storedProvider === 'deepseek' ? storedProvider : 'mimo';
}

export function SisterChatProvider({ children }: PropsWithChildren) {
  const [messages, setMessages] = useState<SisterMessage[]>(() => getInitialMessages());
  const [hasUnreadMessages, setHasUnreadMessages] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return false;
    }

    return window.localStorage.getItem(UNREAD_STORAGE_KEY) === 'true';
  });
  const [pendingReplies, setPendingReplies] = useState(0);
  const [modelProvider, setModelProviderState] = useState<SisterModelProvider>(() => getInitialProvider());
  const [statusText, setStatusText] = useState<string | null>(null);
  const [conversationKey, setConversationKey] = useState(() => getCurrentConversationKey());
  const conversationKeyRef = useRef(conversationKey);
  const messagesRef = useRef(messages);
  const pendingMessageSavesRef = useRef(0);
  const pendingMusicChoicesRef = useRef<AuroraMusicChoice[]>([]);
  const pendingRepliesRef = useRef(pendingReplies);
  const { isEnabled: ttsEnabled, isSpeaking: ttsSpeaking, toggleEnabled: toggleTts, speak, interrupt, unlock } = useCloudTTS();

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    conversationKeyRef.current = conversationKey;
  }, [conversationKey]);

  useEffect(() => {
    window.localStorage.setItem(UNREAD_STORAGE_KEY, hasUnreadMessages.toString());
  }, [hasUnreadMessages]);

  useEffect(() => {
    pendingRepliesRef.current = pendingReplies;
  }, [pendingReplies]);

  useEffect(() => {
    window.localStorage.setItem(PROVIDER_STORAGE_KEY, modelProvider);
  }, [modelProvider]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const timer = window.setInterval(() => {
      const nextConversationKey = getCurrentConversationKey();
      setConversationKey((currentValue) => (currentValue === nextConversationKey ? currentValue : nextConversationKey));
    }, CONVERSATION_KEY_CHECK_INTERVAL);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let isCancelled = false;

    async function syncMessages() {
      try {
        const storedMessages = await fetchChatMessages(conversationKey);
        if (isCancelled) {
          return;
        }

        if (storedMessages.length === 0 && conversationKey !== LEGACY_CONVERSATION_KEY) {
          const legacyMessages = await fetchChatMessages(LEGACY_CONVERSATION_KEY);
          if (isCancelled) {
            return;
          }

          const { windowStartIso } = getChatWindowInfo();
          const migratableLegacyMessages = legacyMessages.filter((record) => record.createdAt >= windowStartIso);

          if (migratableLegacyMessages.length > 0) {
            await Promise.all(
              migratableLegacyMessages.map((record) =>
                saveChatMessage({
                  conversationKey,
                  createdAt: record.createdAt,
                  id: record.id,
                  reasoningText: record.reasoningText,
                  role: record.role,
                  source: record.source,
                  text: record.text,
                }),
              ),
            );

            if (isCancelled) {
              return;
            }

            replaceMessagesIfChanged(migratableLegacyMessages.map((record) => fromStoredMessage(record)));
            return;
          }
        }

        if (storedMessages.length === 0) {
          replaceMessagesIfChanged([]);
          return;
        }

        replaceMessagesIfChanged(storedMessages.map((record) => fromStoredMessage(record)));
      } catch {
        if (!isCancelled && messagesRef.current.length === 0) {
          replaceMessages([]);
        }
      }
    }

    void syncMessages();

    if (storageMode !== 'cloud') {
      return () => {
        isCancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      if (pendingRepliesRef.current > 0 || pendingMessageSavesRef.current > 0) {
        return;
      }

      void syncMessages();
    }, CHAT_SYNC_INTERVAL);

    return () => {
      isCancelled = true;
      window.clearInterval(timer);
    };
  }, [conversationKey]);

  useEffect(() => {
    if (pendingReplies > 0) {
      setStatusText(getTypingStatus());
      return;
    }

    const latestAssistantMessage = getLatestAssistantMessage(messages);
    if (!latestAssistantMessage) {
      setStatusText(null);
      return;
    }

    const age = Date.now() - new Date(latestAssistantMessage.createdAt).getTime();
    const visibleDuration = CHAT_STATUS_VISIBLE_DURATION;

    if (age >= visibleDuration) {
      setStatusText(null);
      return;
    }

    setStatusText(`Aurora：${latestAssistantMessage.text}`);

    const timer = window.setTimeout(() => {
      setStatusText(null);
    }, visibleDuration - age);

    return () => window.clearTimeout(timer);
  }, [messages, pendingReplies]);

  function replaceMessages(nextMessages: SisterMessage[]) {
    messagesRef.current = nextMessages;
    setMessages(nextMessages);
  }

  function replaceMessagesIfChanged(nextMessages: SisterMessage[]) {
    if (isSameMessageSet(messagesRef.current, nextMessages)) {
      return;
    }

    replaceMessages(nextMessages);
  }

  async function persistMessage(nextMessage: SisterMessage) {
    pendingMessageSavesRef.current += 1;

    try {
      await saveChatMessage({
        conversationKey: conversationKeyRef.current,
        createdAt: nextMessage.createdAt,
        id: nextMessage.id,
        reasoningText: serializeReasoningForStorage(nextMessage.reasoningText ?? null, nextMessage.reasoningModelLabel ?? null),
        role: nextMessage.role,
        source: nextMessage.source,
        text: nextMessage.text,
      });
    } finally {
      pendingMessageSavesRef.current = Math.max(0, pendingMessageSavesRef.current - 1);
    }
  }

  function appendMessage(nextMessage: SisterMessage, options?: { persist?: boolean }) {
    replaceMessages(upsertMessage(messagesRef.current, nextMessage));

    if (options?.persist === false) {
      return;
    }

    void persistMessage(nextMessage);
  }

  function appendAssistantMessage(
    text: string,
    source: SisterMessageSource,
    reasoningText?: string | null,
    reasoningModelLabel?: string | null,
  ) {
    appendMessage(
      createMessage('assistant', text, source, {
        reasoningModelLabel,
        reasoningText,
      }),
    );
    setHasUnreadMessages(true);
    speak(text);
  }

  function appendSystemMessage(text: string) {
    appendMessage(createMessage('system', text, 'receipt'));
  }

  async function saveRecord(action: SisterRecordAction) {
    if (action.operation === 'delete') {
      if (action.kind === 'weight') {
        await deleteWeightRecord(action.targetId);
        return;
      }

      await deleteMoneyRecord(action.targetId);
      return;
    }

    if (action.operation === 'update') {
      if (action.kind === 'weight') {
        await updateWeightRecord(action.targetId, action.record);
        return;
      }

      await updateMoneyRecord(action.targetId, action.record);
      return;
    }

    if (action.kind === 'weight') {
      await addWeightRecord(action.record);
      return;
    }

    await addMoneyRecord(action.record);
  }

  async function saveMemory(action: SisterMemoryAction) {
    await addMemoryRecord(action.text);
  }

  async function runMusicAction(action: SisterMusicAction) {
    const result = await requestAuroraMusicPlayback(buildMusicPlaybackRequest(action));

    if (result.status === 'choices' && result.choices?.length) {
      pendingMusicChoicesRef.current = result.choices;
      return result;
    }

    pendingMusicChoicesRef.current = [];

    return result;
  }

  function buildMusicReceipt(result: AuroraMusicControlResult) {
    if (result.status === 'error') {
      if (result.playedTrack) {
        return `已拉到播放器 · ${formatMusicSongLabel(result.playedTrack)}`;
      }

      if (/没有回上来|再点一下音乐页/i.test(result.message)) {
        return '已递给音乐播放器 · 响应有点慢，我先不判失败。';
      }

      return `播放器没拉起来：${result.message}`;
    }

    return result.message;
  }

  function buildMusicCompanionReply(action: SisterMusicAction, result: AuroraMusicControlResult, plannedReply: string) {
    const trimmedReply = plannedReply.trim();

    if (result.status === 'choices') {
      return trimmedReply || '我找到几个像的，哥哥挑一个我就放。';
    }

    if (result.status === 'error') {
      if (result.playedTrack) {
        return `我已经把 ${formatMusicSongLabel(result.playedTrack)} 拉到播放器了，但浏览器这下没让它自己响，哥哥点一下播放键。`;
      }

      return trimmedReply || '播放器刚才没接住，我陪你换个关键词再试一下。';
    }

    if (trimmedReply) {
      return trimmedReply;
    }

    if (result.playedTrack) {
      return `给哥哥放上 ${formatMusicSongLabel(result.playedTrack)} 了。`;
    }

    if (action.operation === 'daily') {
      return '我先给你接上今天的推荐。';
    }

    if (action.operation === 'liked') {
      return '我先从你喜欢里挑一首。';
    }

    if (action.operation === 'playlist') {
      return '好，先从这张歌单开始。';
    }

    if (action.radio) {
      return '好，我给你开一个 Aurora 电台，先接上这一组。';
    }

    if (action.operation === 'recommend') {
      return '我按这个感觉给你挑了一首。';
    }

    return '好，给你放上。';
  }

  function formatMusicSongLabel(song: NonNullable<AuroraMusicControlResult['playedTrack']>) {
    const artistLine = song.artists.map((artist) => artist.name).filter(Boolean).join(' / ');
    return artistLine ? `${song.name} - ${artistLine}` : song.name;
  }

  function buildMusicPlaybackRequest(action: SisterMusicAction): AuroraMusicPlayRequest {
    return {
      autoplay: action.autoplay,
      candidates: action.candidates,
      operation: action.operation,
      playlistId: action.playlistId ?? undefined,
      playlistName: action.playlistName || undefined,
      query: action.query || undefined,
      radio: action.radio,
      radioSeed: action.radioSeed || undefined,
      reason: action.reason || undefined,
      selectionMode: action.selectionMode,
      source: 'chat',
    };
  }

  async function requestReply(options: {
    activity?: SisterActivityPayload;
    timeline: SisterMessage[];
    trigger: SisterActivityKind | 'manual';
  }) {
    const startedAt = Date.now();
    setPendingReplies((currentValue) => currentValue + 1);

    try {
      const activeConversationKey = conversationKeyRef.current;
      const [moneyRecords, weightRecords, todayWindowRecords, hiddenSummaryRecord] = await Promise.all([
        fetchMoneyRecords(),
        fetchWeightRecords(),
        fetchChatMessages(activeConversationKey),
        fetchChatMessageBySource(activeConversationKey, 'summary'),
      ]);
      const previousWindowSummary =
        hiddenSummaryRecord?.text ||
        buildPreviousWindowSummary(await fetchChatMessages(getPreviousConversationKey()));
      const todayMemoryRecords = mergeChatRecords(
        todayWindowRecords,
        timelineToChatRecords(options.timeline, activeConversationKey),
      );
      const referenceContext = buildSisterReferenceContext(
        moneyRecords,
        weightRecords,
        previousWindowSummary,
        todayMemoryRecords,
      );
      const musicContext = await buildAuroraMusicContext({
        includeLocalHistory: shouldIncludeMusicHistoryContext(options.timeline),
      });
      const response = await fetch('/api/sister-chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          activity: options.activity ?? null,
          messages: toApiHistory(options.timeline),
          musicContext,
          provider: modelProvider,
          referenceContext,
          thinkingMode: 'deep',
          trigger: options.trigger,
        }),
      });

      const rawPayload = (await response.json()) as { error?: string; reply?: string };
      if (!response.ok) {
        console.error('Aurora API request failed', {
          error: rawPayload.error ?? null,
          status: response.status,
        });
        throw new Error('Aurora 现在没有回上来。');
      }

      const payload = normalizeReplyPayload(rawPayload);
      const typingDelay = MIN_TYPING_DELAY + Math.round(Math.random() * MAX_TYPING_JITTER) + TYPING_BASE_DELAY;
      const remainingDelay = typingDelay - (Date.now() - startedAt);
      if (remainingDelay > 0) {
        await sleep(remainingDelay);
      }

      return payload;
    } finally {
      setPendingReplies((currentValue) => Math.max(0, currentValue - 1));
    }
  }

  async function completeAssistantTurn(options: {
    activity?: SisterActivityPayload;
    timeline: SisterMessage[];
    trigger: SisterActivityKind | 'manual';
  }) {
    try {
      const payload = await requestReply(options);

      if (payload.action) {
        try {
          await saveRecord(payload.action);
          appendSystemMessage(payload.action.receipt);
        } catch {
          appendAssistantMessage(buildActionErrorMessage(payload.action), 'fallback', null, null);
          return;
        }
      }

      if (payload.memoryAction) {
        try {
          await saveMemory(payload.memoryAction);
          appendSystemMessage(payload.memoryAction.receipt);
        } catch (error) {
          console.warn('Failed to save Aurora memory', error);
        }
      }

      if (payload.musicAction) {
        const musicResult = await runMusicAction(payload.musicAction);
        appendAssistantMessage(
          buildMusicCompanionReply(payload.musicAction, musicResult, payload.reply),
          'music',
          payload.reasoning,
          payload.reasoningModelLabel,
        );
        appendSystemMessage(buildMusicReceipt(musicResult));
        return;
      }

      const nextSource = payload.action?.kind || (options.trigger === 'manual' ? 'manual' : options.trigger);
      appendAssistantMessage(payload.reply, nextSource, payload.reasoning, payload.reasoningModelLabel);
    } catch (error) {
      console.error('Failed to complete Aurora reply', error);
      appendAssistantMessage(buildFallbackMessage(options.trigger), 'fallback', null, null);
    }
  }

  async function sendUserMessage(text: string, imageAttachments: ChatImageAttachment[] = []) {
    const trimmedText = text.trim();
    if (!trimmedText && imageAttachments.length === 0) {
      return;
    }

    interrupt();
    unlock();
    requestAuroraMusicUnlock();

    const userMessage = createMessage('user', trimmedText || '帮我看一下这张图', 'manual', {
      imageAttachments,
    });
    appendMessage(userMessage);
    const nextMessages = [...messagesRef.current];

    const selectedMusicChoice =
      imageAttachments.length === 0 ? findPendingMusicChoice(trimmedText, pendingMusicChoicesRef.current) : null;

    if (selectedMusicChoice?.song || selectedMusicChoice?.playlist) {
      pendingMusicChoicesRef.current = [];
      const result = await requestAuroraMusicPlayback({
        autoplay: true,
        operation: selectedMusicChoice.song ? 'song' : 'playlist',
        playlistId: selectedMusicChoice.playlist?.id,
        playlistName: selectedMusicChoice.playlist?.name,
        song: selectedMusicChoice.song,
        source: 'chat',
      });
      appendAssistantMessage(result.status === 'played' ? '好，就放这首。' : '这首没接住，我再陪你换一个。', 'music', null, null);
      appendSystemMessage(buildMusicReceipt(result));
      return;
    }

    await completeAssistantTurn({
      timeline: nextMessages,
      trigger: 'manual',
    });
  }

  async function reactToActivity(payload: SisterActivityPayload) {
    await completeAssistantTurn({
      activity: payload,
      timeline: messagesRef.current,
      trigger: payload.kind,
    });
  }

  return (
    <SisterChatContext.Provider
      value={{
        isTyping: pendingReplies > 0,

        messages,
        reactToActivity,
        sendUserMessage,
        statusText,
        hasUnreadMessages,
        markAsRead: () => setHasUnreadMessages(false),
        modelProvider,
        setModelProvider: setModelProviderState,
        ttsEnabled,
        ttsSpeaking,
        toggleTts,
      }}
    >
      {children}
    </SisterChatContext.Provider>
  );
}

export function useSisterChat() {
  const contextValue = useContext(SisterChatContext);

  if (!contextValue) {
    throw new Error('useSisterChat must be used within SisterChatProvider.');
  }

  return contextValue;
}

function timelineToChatRecords(messages: SisterMessage[], conversationKey: string): ChatMessageRecord[] {
  return messages.map((message) => ({
    conversationKey,
    createdAt: message.createdAt,
    id: message.id,
    reasoningText: message.reasoningText ?? null,
    role: message.role,
    source: message.source,
    text: message.text,
  }));
}

function mergeChatRecords(left: ChatMessageRecord[], right: ChatMessageRecord[]) {
  const recordsById = new Map<string, ChatMessageRecord>();

  for (const record of [...left, ...right]) {
    recordsById.set(record.id, record);
  }

  return [...recordsById.values()].sort(
    (leftRecord, rightRecord) =>
      leftRecord.createdAt.localeCompare(rightRecord.createdAt) || leftRecord.id.localeCompare(rightRecord.id),
  );
}

function shouldIncludeMusicHistoryContext(messages: SisterMessage[]) {
  const latestUserMessage = [...messages].reverse().find((message) => message.role === 'user');
  const latestText = latestUserMessage?.text ?? '';

  return /最近.*(?:听|放|播|歌|音乐)|(?:播放|听歌|音乐).*历史|历史.*(?:播放|听歌|音乐)|听过的|放过的|播过的|上次.*(?:听|放|播)|刚刚那首|刚才那首|上一首|前一首|之前那首|按.*最近.*(?:听|歌|音乐|播放)|根据.*最近.*(?:听|歌|音乐|播放)|参考.*最近.*(?:听|歌|音乐|播放)/i.test(
    latestText,
  );
}

function findPendingMusicChoice(text: string, choices: AuroraMusicChoice[]) {
  const cleanedText = text.trim().toLowerCase();

  if (!cleanedText || choices.length === 0) {
    return null;
  }

  const ordinalMatch = cleanedText.match(/^(?:第)?([1-9]\d*)\s*(?:首|个|条)?$/);
  if (ordinalMatch) {
    const index = Number(ordinalMatch[1]) - 1;
    return choices[index] ?? null;
  }

  const chineseOrdinals = ['一', '二', '三', '四', '五', '六'];
  const chineseIndex = chineseOrdinals.findIndex((value) => cleanedText === `第${value}首` || cleanedText === value);
  if (chineseIndex >= 0) {
    return choices[chineseIndex] ?? null;
  }

  return (
    choices.find((choice) => {
      const label = choice.label.toLowerCase();
      const query = (choice.query || choice.song?.name || choice.playlist?.name || '').toLowerCase();
      return label.includes(cleanedText) || query.includes(cleanedText) || cleanedText.includes(query || label);
    }) ?? null
  );
}
