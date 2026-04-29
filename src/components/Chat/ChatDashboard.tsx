import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { ImagePlus, Loader2, SendHorizonal, X } from 'lucide-react';
import { useSisterChat } from '../../context/SisterChatContext';
import type { ChatImageAttachment } from '../../lib/sisterChat';
import { ButterflyIcon } from '../Shared/ButterflyIcon';
import { ChatMarkdown } from '../Shared/ChatMarkdown';

export default function ChatDashboard() {
  const [draft, setDraft] = useState('');
  const [imageError, setImageError] = useState('');
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [selectedImage, setSelectedImage] = useState<ChatImageAttachment | null>(null);
  const {
    isTyping,
    messages,
    sendUserMessage,
    ttsEnabled,
    toggleTts,
    ttsSpeaking,
  } = useSisterChat();
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const latestAssistantMessage = [...messages].reverse().find((message) => message.role === 'assistant');
  const ttsStatusLabel = ttsEnabled ? 'Aurora 说话中' : 'Aurora 在线中';
  const canSubmit = Boolean(draft.trim() || selectedImage) && !isPreparingImage;

  useEffect(() => {
    const container = threadRef.current;
    if (!container) {
      return;
    }

    container.scrollTop = container.scrollHeight;
  }, [isTyping, messages]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    const currentDraft = draft.trim() || '帮我看一下这张图';
    const currentImage = selectedImage;
    setDraft('');
    setSelectedImage(null);
    setImageError('');
    await sendUserMessage(currentDraft, currentImage ? [currentImage] : []);
  }

  async function handleImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';

    if (!file) {
      return;
    }

    setImageError('');
    setIsPreparingImage(true);

    try {
      setSelectedImage(await prepareChatImage(file));
    } catch (error) {
      setSelectedImage(null);
      setImageError(error instanceof Error ? error.message : '这张图暂时处理不了。');
    } finally {
      setIsPreparingImage(false);
    }
  }

  return (
    <div className="app-shell chat-page-shell">
      <div className="panel-header chat-panel-header">
        <div className="panel-heading">
          <div className="chat-title-row">
            <h1>Aurora</h1>
            <span className="chat-title-butterfly" aria-hidden="true">
              <ButterflyIcon />
            </span>
          </div>
        </div>

        <div className="chat-header-sub">
          <button
            type="button"
            className={`status-chip sister-online-chip provider-chip tts-chip${ttsSpeaking ? ' is-speaking' : ''}${
              ttsEnabled ? ' is-enabled' : ' is-disabled'
            }`}
            onClick={toggleTts}
            aria-pressed={ttsEnabled}
            title={ttsEnabled ? '点击关闭语音播报' : '点击开启语音播报'}
          >
            <span>{ttsStatusLabel}</span>
          </button>
        </div>
      </div>

      <div className="dashboard-content chat-dashboard-content">
        <section className="panel-section chat-shell">
          <div className="chat-thread" ref={threadRef}>
            {messages.map((message) => {
              if (message.role === 'system') {
                return (
                  <div key={message.id} className="chat-row system">
                    <div className="chat-system-pill">
                      <span>{message.text}</span>
                      <time className="chat-system-time">{formatMessageTime(message.createdAt)}</time>
                    </div>
                  </div>
                );
              }

              const isAssistant = message.role === 'assistant';
              const messageText = isAssistant ? stripDisplayReasoning(message.text) : message.text;
              const imageAttachments = message.imageAttachments ?? [];
              const hasMessageText = Boolean(messageText.trim());
              const hasImages = imageAttachments.length > 0;
              const isSpeakingNow =
                isAssistant && message.id === latestAssistantMessage?.id && ttsSpeaking;

              return (
                <div key={message.id} className={`chat-row ${isAssistant ? 'assistant' : 'user'}`}>
                  <div
                    className={`chat-avatar ${isAssistant ? 'assistant' : 'user'}${
                      isSpeakingNow ? ' speaking' : ''
                    }`}
                  >
                    {isAssistant ? (
                      <img
                        src="/aurora.webp"
                        alt="Aurora"
                        onError={(event) => {
                          (event.target as HTMLImageElement).src =
                            'https://api.dicebear.com/7.x/notionists/svg?seed=Aurora&backgroundColor=f6f1f1';
                        }}
                      />
                    ) : (
                      <img
                        src="/avatar.webp"
                        alt="User"
                        onError={(event) => {
                          (event.target as HTMLImageElement).src =
                            'https://api.dicebear.com/7.x/notionists/svg?seed=Felix';
                        }}
                      />
                    )}
                  </div>

                  <div className="chat-bubble-wrap">
                    {hasMessageText || hasImages ? (
                      <div className={`chat-bubble ${isAssistant ? 'assistant' : 'user'}`}>
                        {hasImages ? (
                          <div className="chat-bubble-images">
                            {imageAttachments.map((image) => (
                              <img
                                key={`${image.mediaType}-${image.data.slice(0, 16)}`}
                                src={`data:${image.mediaType};base64,${image.data}`}
                                alt={image.name || '上传的图片'}
                              />
                            ))}
                          </div>
                        ) : null}
                        {hasMessageText ? (isAssistant ? <ChatMarkdown>{messageText}</ChatMarkdown> : messageText) : null}
                      </div>
                    ) : null}
                    {hasMessageText || hasImages ? (
                      <div className="chat-time">{formatMessageTime(message.createdAt)}</div>
                    ) : null}
                  </div>
                </div>
              );
            })}

            {isTyping ? (
              <div className="chat-row assistant">
                <div className="chat-avatar assistant">
                  <img
                    src="/aurora.webp"
                    alt="Aurora"
                    onError={(event) => {
                      (event.target as HTMLImageElement).src =
                        'https://api.dicebear.com/7.x/notionists/svg?seed=Aurora&backgroundColor=f6f1f1';
                    }}
                  />
                </div>
                <div className="chat-bubble-wrap">
                  <div className="chat-bubble assistant typing-bubble">
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                    <span className="typing-dot" />
                    <span className="typing-text">Aurora 正在思考...</span>
                  </div>
                </div>
              </div>
            ) : null}
          </div>

          <form className={`chat-composer ${selectedImage ? 'has-attachment' : ''}`} onSubmit={handleSubmit}>
            <input
              ref={imageInputRef}
              className="visually-hidden"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleImageChange}
            />

            {selectedImage ? (
              <div className="chat-attachment-preview">
                <img
                  src={`data:${selectedImage.mediaType};base64,${selectedImage.data}`}
                  alt={selectedImage.name || '待发送图片'}
                />
                <span>{selectedImage.name || '图片'}</span>
                <button type="button" onClick={() => setSelectedImage(null)} aria-label="移除图片">
                  <X size={14} />
                </button>
              </div>
            ) : null}

            {imageError ? <div className="chat-attachment-error">{imageError}</div> : null}

            <div className="chat-composer-row">
              <button
                className="chat-tool-button"
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={isPreparingImage}
                aria-label="添加图片"
                title="添加图片"
              >
                {isPreparingImage ? <Loader2 size={18} /> : <ImagePlus size={18} />}
              </button>
              <input
                className="chat-input"
                type="text"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="和 Aurora 说点什么..."
              />
            </div>
            <button className="chat-send-button" type="submit" disabled={!canSubmit}>
              <SendHorizonal size={16} />
              发送
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}

async function prepareChatImage(file: File): Promise<ChatImageAttachment> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('这张图格式暂时不支持。');
  }

  const sourceUrl = URL.createObjectURL(file);

  try {
    const image = await loadImage(sourceUrl);
    const maxSide = 1280;
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('这张图暂时处理不了。');
    }

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.78);

    if (blob.size > 1_800_000) {
      throw new Error('这张图有点大，换一张小一点的试试。');
    }

    return {
      data: await blobToBase64(blob),
      mediaType: 'image/jpeg',
      name: file.name.slice(0, 48),
    };
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

function loadImage(sourceUrl: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('这张图暂时读不了。'));
    image.src = sourceUrl;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
        return;
      }

      reject(new Error('这张图暂时处理不了。'));
    }, type, quality);
  });
}

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = () => reject(new Error('这张图暂时处理不了。'));
    reader.readAsDataURL(blob);
  });
}

function formatMessageTime(timestamp: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

function stripDisplayReasoning(text: string) {
  return text
    .replace(/<(think|thinking|reasoning|thought)\b[^>]*>([\s\S]*?)<\/\1>/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
