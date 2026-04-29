import { useCallback, useEffect, useRef, useState } from 'react';

const TTS_STORAGE_KEY = 'mine.tts-enabled';

function prepareTtsText(text: string) {
  const normalizedText = text
    .normalize('NFKC')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b[A-Za-z]:\\\S*/g, ' ')
    .replace(/[#>*_~|]/g, ' ')
    .replace(/(?:^|\s)[-+]\s+/gm, ' ')
    .replace(/[\r\n]+/g, ' ')
    .trim();

  if (!normalizedText) {
    return '';
  }

  const plainDialogueText = normalizedText
    .replace(/[^0-9A-Za-z\u4E00-\u9FFF\uFF08\uFF09\u3010\u3011\uFF0C\u3002\uFF01\uFF1F\u3001,.!?\[\]\(\)\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/([\u4E00-\u9FFF])\s+(?=[\u4E00-\u9FFF])/g, '$1')
    .replace(/([\u4E00-\u9FFF])\s+(?=[\(\[\uFF08\u3010])/g, '$1')
    .replace(/([\)\]\uFF09\u3011])\s+(?=[\u4E00-\u9FFF])/g, '$1')
    .replace(/([\(\[\uFF08\u3010])\s+/g, '$1')
    .replace(/\s+([\)\]\uFF09\u3011])/g, '$1')
    .replace(/\s*([\uFF0C\u3002\uFF01\uFF1F\u3001,.!?])\s*/g, '$1')
    .replace(/([\uFF0C\u3002\uFF01\uFF1F\u3001,.!?]){2,}/g, '$1')
    .replace(/^[\uFF0C\u3002\uFF01\uFF1F\u3001,.!? ]+|[\uFF0C\u3002\uFF01\uFF1F\u3001,.!? ]+$/g, '')
    .trim();

  if (!plainDialogueText) {
    return '';
  }

  const readableCharacterCount = (plainDialogueText.match(/[\u4E00-\u9FFF0-9A-Za-z]/g) || []).length;
  if (readableCharacterCount === 0) {
    return '';
  }

  return plainDialogueText;
}

function buildTtsStreamUrl(text: string) {
  const params = new URLSearchParams();
  params.set('text', text);
  params.set('_', Date.now().toString());
  return `/api/sister-tts?${params.toString()}`;
}

function stopAudioPlayback(audioRef: React.MutableRefObject<HTMLAudioElement | null>, setIsSpeaking: (value: boolean) => void) {
  const audio = audioRef.current;
  if (!audio) {
    setIsSpeaking(false);
    return;
  }

  audio.onended = null;
  audio.onerror = null;
  audio.onplaying = null;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  audioRef.current = null;
  setIsSpeaking(false);
}

export function useCloudTTS() {
  const [isEnabled, setIsEnabled] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.localStorage.getItem(TTS_STORAGE_KEY) === 'true';
    }
    return false;
  });

  const [isSpeaking, setIsSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Initialize the Audio object once to allow unlocking on iOS
  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
    }
  }, []);

  const unlock = useCallback(() => {
    if (audioRef.current && isEnabled && !isSpeaking) {
      // Try to play a silent sound to unlock the audio element on mobile
      const originalSrc = audioRef.current.src;
      audioRef.current.src = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
      audioRef.current.play().then(() => {
        if (audioRef.current) audioRef.current.src = originalSrc;
      }).catch(() => {});
    }
  }, [isEnabled, isSpeaking]);

  const toggleEnabled = useCallback(() => {
    setIsEnabled((prev) => {
      const next = !prev;
      window.localStorage.setItem(TTS_STORAGE_KEY, String(next));
      if (!next && audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        setIsSpeaking(false);
      } else if (next) {
        // We'll unlock it in the next interaction or via this click
        setTimeout(unlock, 0);
      }
      return next;
    });
  }, [unlock]);

  const interrupt = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      setIsSpeaking(false);
    }
  }, []);

  const speak = useCallback(
    async (text: string) => {
      if (!isEnabled || !audioRef.current) return;

      interrupt();

      const cleanText = prepareTtsText(text);
      if (!cleanText) return;

      try {
        const audio = audioRef.current;
        audio.src = buildTtsStreamUrl(cleanText);

        audio.onplaying = () => setIsSpeaking(true);
        audio.onended = () => {
          setIsSpeaking(false);
        };
        audio.onerror = () => {
          setIsSpeaking(false);
        };

        await audio.play();
      } catch (error) {
        console.error('TTS Playback error:', error);
        interrupt();
      }
    },
    [interrupt, isEnabled],
  );

  useEffect(() => {
    return () => {
      stopAudioPlayback(audioRef, setIsSpeaking);
    };
  }, []);

  return {
    isEnabled,
    isSpeaking,
    toggleEnabled,
    speak,
    interrupt,
    unlock,
  };
}
