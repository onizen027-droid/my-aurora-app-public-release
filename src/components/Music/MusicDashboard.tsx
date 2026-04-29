import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { Pause, Play, RefreshCw, X } from 'lucide-react';
import {
  AURORA_MUSIC_PLAY_EVENT,
  AURORA_MUSIC_UNLOCK_EVENT,
  emitAuroraMusicResult,
  recordAuroraMusicHistory,
  type AuroraMusicChoice,
  type AuroraMusicPlayRequest,
} from '../../lib/musicControl';

interface NeteaseProfile {
  avatarUrl?: string;
  nickname?: string;
  userId?: number | null;
}

interface MusicStatusResponse {
  loggedIn: boolean;
  profile: NeteaseProfile | null;
}

interface QrKeyResponse {
  key: string | null;
}

interface QrCreateResponse {
  qrimg: string | null;
  qrurl: string | null;
}

interface QrCheckResponse {
  code: number | null;
  loggedIn: boolean;
  message: string;
}

interface MusicSong {
  album?: {
    id: number | null;
    name: string;
    picUrl: string;
  };
  artists: Array<{
    id: number | null;
    name: string;
  }>;
  duration: number;
  id: number;
  name: string;
}

interface DailyRecommendationsResponse {
  songs?: MusicSong[];
}

interface MusicSearchResponse {
  songs?: MusicSong[];
}

interface MusicRadioResponse {
  candidates?: string[];
  queries?: string[];
  seed?: string;
}

interface MusicPlaylist {
  coverImgUrl?: string;
  id: number;
  name: string;
  trackCount?: number;
}

interface UserPlaylistsResponse {
  playlists?: MusicPlaylist[];
}

interface PlaylistTracksResponse {
  playlist?: MusicPlaylist | null;
  songs?: MusicSong[];
  tracks?: MusicSong[];
}

interface LyricResponse {
  lyric: string;
  translatedLyric: string;
}

interface LyricLine {
  id: string;
  text: string;
  time: number;
  translatedText?: string;
}

type LoginStatus = 'checking' | 'signed-out' | 'qr-loading' | 'qr' | 'confirming' | 'signed-in' | 'expired' | 'error';

interface LoginState {
  message: string;
  profile: NeteaseProfile | null;
  qrImage: string;
  qrKey: string;
  status: LoginStatus;
}

interface RadioSession {
  seed: string;
}

interface SpeechEpisode {
  subtitle: string;
  text: string;
  title: string;
}

const DEFAULT_DURATION = 64;
const RADIO_CONTEXT_TRACK_LIMIT = 12;
const RADIO_QUEUE_LOW_WATERMARK = 2;
const RADIO_SEARCH_LIMIT = 6;
const SCRUB_COUNT = 56;
const SCRUB_BARS = createScrubBars(SCRUB_COUNT);
const SILENT_AUDIO_SAMPLE_RATE = 8000;
const SILENT_AUDIO_SECONDS = 0.08;

export default function MusicDashboard() {
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [clockLabel, setClockLabel] = useState(() => formatClock(new Date()));
  const [isLoginPanelOpen, setIsLoginPanelOpen] = useState(false);
  const [loginState, setLoginState] = useState<LoginState>({
    message: 'Checking account',
    profile: null,
    qrImage: '',
    qrKey: '',
    status: 'checking',
  });
  const [activeTrack, setActiveTrack] = useState<MusicSong | null>(null);
  const [audioSrc, setAudioSrc] = useState('');
  const [audioPrimerSrc, setAudioPrimerSrc] = useState('');
  const [audioDuration, setAudioDuration] = useState(DEFAULT_DURATION);
  const [audioModeLabel, setAudioModeLabel] = useState('ours');
  const [activeSpeechEpisode, setActiveSpeechEpisode] = useState<SpeechEpisode | null>(null);
  const [lyricLines, setLyricLines] = useState<LyricLine[]>([]);
  const [lyricStatus, setLyricStatus] = useState('');
  const [queueIndex, setQueueIndex] = useState(0);
  const [queueTracks, setQueueTracks] = useState<MusicSong[]>([]);
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const audioSyncFrameRef = useRef<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserOutputConnectedRef = useRef(false);
  const audioPrimerActiveRef = useRef(false);
  const audioPrimerTimeoutRef = useRef<number | null>(null);
  const audioPrimerUrlRef = useRef<string | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeRef = useRef<MediaElementAudioSourceNode | null>(null);
  const silentWebAudioGainRef = useRef<GainNode | null>(null);
  const silentWebAudioSourceRef = useRef<OscillatorNode | null>(null);
  const webAudioActiveRef = useRef(false);
  const webAudioBufferRef = useRef<AudioBuffer | null>(null);
  const webAudioOffsetRef = useRef(0);
  const webAudioPlayingRef = useRef(false);
  const webAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const webAudioStartedAtRef = useRef(0);
  const webAudioTrackSrcRef = useRef('');
  const frequencyDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const waveLevelsRef = useRef<number[]>([]);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loginPanelRef = useRef<HTMLDivElement | null>(null);
  const loginPopoverRef = useRef<HTMLDivElement | null>(null);
  const loginRequestRef = useRef(0);
  const lyricRefs = useRef<Array<HTMLDivElement | null>>([]);
  const queueIndexRef = useRef(0);
  const queueTracksRef = useRef<MusicSong[]>([]);
  const radioFillInFlightRef = useRef(false);
  const radioSessionRef = useRef<RadioSession | null>(null);
  const seekPointerIdRef = useRef<number | null>(null);
  const speechAudioUrlRef = useRef<string | null>(null);

  const activeLyricIndex = useMemo(() => {
    for (let index = lyricLines.length - 1; index >= 0; index -= 1) {
      if (currentTime >= lyricLines[index].time - 0.12) {
        return index;
      }
    }

    return -1;
  }, [currentTime, lyricLines]);
  const playbackDuration = audioSrc ? audioDuration || DEFAULT_DURATION : DEFAULT_DURATION;
  const mediaSrc = audioSrc || audioPrimerSrc;
  const progress = Math.max(0, Math.min(1, currentTime / playbackDuration));
  const scrubPlayedCount = Math.round(progress * SCRUB_COUNT);
  const isSignedIn = loginState.status === 'signed-in';
  const loginAvatarSrc = isSignedIn && loginState.profile?.avatarUrl ? loginState.profile.avatarUrl : '/avatar.webp';
  const primaryTitle = activeSpeechEpisode?.title || activeTrack?.name || 'Aurora FM';
  const secondaryTitle = activeSpeechEpisode?.subtitle || (activeTrack ? getArtistLine(activeTrack) : 'Tell Aurora what to play');
  const metaLine = activeSpeechEpisode ? 'Aurora voice note' : activeTrack ? 'Aurora picked this up' : 'Chat command ready';
  const headerStatus = activeSpeechEpisode
    ? isPlaying
      ? 'Echo speaking'
      : 'Echo ready'
    : audioSrc
    ? isPlaying
      ? 'Music reactive'
      : 'Ready to listen'
    : isPlaying
      ? 'Speaking...'
      : currentTime >= playbackDuration
        ? 'Replay ready'
        : 'Paused';

  useEffect(() => {
    void refreshLoginStatus();
  }, []);

  useEffect(() => {
    queueTracksRef.current = queueTracks;
  }, [queueTracks]);

  useEffect(() => {
    queueIndexRef.current = queueIndex;
  }, [queueIndex]);

  useEffect(() => {
    const handleMusicEvent = (event: Event) => {
      const request = (event as CustomEvent<AuroraMusicPlayRequest>).detail;

      if (
        !request?.query &&
        !request?.candidates?.length &&
        !request?.playlistId &&
        !request?.playlistName &&
        !request?.song &&
        !request?.speechText &&
        request?.operation !== 'daily' &&
        request?.operation !== 'liked' &&
        request?.operation !== 'speech'
      ) {
        return;
      }

      void handleMusicRequest(request);
    };

    window.addEventListener(AURORA_MUSIC_PLAY_EVENT, handleMusicEvent);

    return () => {
      window.removeEventListener(AURORA_MUSIC_PLAY_EVENT, handleMusicEvent);
    };
  }, []);

  useEffect(() => {
    const handleUnlockEvent = () => {
      void unlockAudioPlayback();
    };

    window.addEventListener(AURORA_MUSIC_UNLOCK_EVENT, handleUnlockEvent);

    return () => {
      window.removeEventListener(AURORA_MUSIC_UNLOCK_EVENT, handleUnlockEvent);
    };
  }, [audioSrc]);

  useEffect(() => {
    return () => {
      clearAudioPrimerTimer();

      if (audioPrimerUrlRef.current) {
        URL.revokeObjectURL(audioPrimerUrlRef.current);
        audioPrimerUrlRef.current = null;
      }

      stopSilentWebAudioPrimer();
      stopWebAudioPlayback({ clearBuffer: true });
      clearSpeechAudioUrl();
    };
  }, []);

  useEffect(() => {
    if (!isLoginPanelOpen) {
      return;
    }

    const handlePointerDown = (event: globalThis.PointerEvent) => {
      const target = event.target;

      if (
        target instanceof Node &&
        (loginPanelRef.current?.contains(target) || loginPopoverRef.current?.contains(target))
      ) {
        return;
      }

      setIsLoginPanelOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsLoginPanelOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isLoginPanelOpen]);

  useEffect(() => {
    if (loginState.status !== 'qr' || !loginState.qrKey) {
      return;
    }

    let isDisposed = false;

    const timer = window.setInterval(async () => {
      try {
        const result = await fetchMusicJson<QrCheckResponse>(
          `/api/music/login/qr-check?key=${encodeURIComponent(loginState.qrKey)}`,
        );

        if (isDisposed) {
          return;
        }

        if (result.code === 803 && result.loggedIn) {
          window.clearInterval(timer);
          await refreshLoginStatus();
          setIsLoginPanelOpen(false);
          return;
        }

        if (result.code === 800) {
          window.clearInterval(timer);
          setLoginState((value) => ({
            ...value,
            message: 'QR code expired',
            status: 'expired',
          }));
          return;
        }

        if (result.code === 802) {
          setLoginState((value) => ({
            ...value,
            message: 'Confirming on phone',
            status: 'confirming',
          }));
          return;
        }

        setLoginState((value) => ({
          ...value,
          message: result.message || 'Waiting for scan',
        }));
      } catch (error) {
        if (!isDisposed) {
          setLoginState((value) => ({
            ...value,
            message: error instanceof Error ? error.message : 'Login check failed',
            status: 'error',
          }));
        }
      }
    }, 1800);

    return () => {
      isDisposed = true;
      window.clearInterval(timer);
    };
  }, [loginState.qrKey, loginState.status]);

  useEffect(() => {
    if (loginState.status !== 'confirming' || !loginState.qrKey) {
      return;
    }

    const timer = window.setTimeout(() => {
      setLoginState((value) => (value.status === 'confirming' ? { ...value, status: 'qr' } : value));
    }, 1400);

    return () => {
      window.clearTimeout(timer);
    };
  }, [loginState.qrKey, loginState.status]);

  useEffect(() => {
    if (!activeTrack?.id) {
      setLyricLines([]);
      setLyricStatus('');
      lyricRefs.current = [];
      return;
    }

    let isDisposed = false;

    setLyricLines([]);
    setLyricStatus('Loading lyrics');
    lyricRefs.current = [];

    void fetchMusicJson<LyricResponse>(`/api/music/lyric?id=${encodeURIComponent(String(activeTrack.id))}`)
      .then((body) => {
        if (isDisposed) {
          return;
        }

        const parsedLyrics = parseNeteaseLyrics(body.lyric, body.translatedLyric);
        setLyricLines(parsedLyrics);
        setLyricStatus(parsedLyrics.length > 0 ? '' : 'No synced lyrics for this song');
      })
      .catch((error) => {
        if (!isDisposed) {
          setLyricLines([]);
          setLyricStatus(error instanceof Error ? error.message : 'Lyrics unavailable');
        }
      });

    return () => {
      isDisposed = true;
    };
  }, [activeTrack?.id]);

  useEffect(() => {
    const updateClock = () => {
      setClockLabel(formatClock(new Date()));
    };

    updateClock();
    const timer = window.setInterval(updateClock, 30000);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (audioSrc) {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      lastFrameRef.current = null;
      return;
    }

    if (!isPlaying) {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      lastFrameRef.current = null;
      return;
    }

    const tick = (timestamp: number) => {
      const previous = lastFrameRef.current ?? timestamp;
      const deltaSeconds = (timestamp - previous) / 1000;
      lastFrameRef.current = timestamp;

      setCurrentTime((value) => {
        const nextValue = value + deltaSeconds;
        if (nextValue >= playbackDuration) {
          setIsPlaying(false);
          return playbackDuration;
        }

        return nextValue;
      });

      frameRef.current = window.requestAnimationFrame(tick);
    };

    frameRef.current = window.requestAnimationFrame(tick);

    return () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, [audioSrc, isPlaying, playbackDuration]);

  useEffect(() => {
    const audio = audioRef.current;

    if (!audio || !audioSrc) {
      return;
    }

    let isDisposed = false;

    if (isPlaying) {
      if (webAudioActiveRef.current) {
        audio.pause();
        return;
      }

      void audio.play().catch(() => {
        if (isDisposed) {
          return;
        }

        if (webAudioActiveRef.current) {
          return;
        }

        setIsPlaying(false);
        setAudioModeLabel('tap');
      });

      void ensureAudioAnalyzer().catch((error) => {
        console.warn('Audio analyzer unavailable', error);
      });
    } else {
      audio.pause();
    }

    return () => {
      isDisposed = true;
    };
  }, [audioSrc, isPlaying]);

  useEffect(() => {
    if (!audioSrc || !isPlaying) {
      if (audioSyncFrameRef.current !== null) {
        window.cancelAnimationFrame(audioSyncFrameRef.current);
        audioSyncFrameRef.current = null;
      }
      return;
    }

    const syncAudioClock = () => {
      const audio = audioRef.current;

      if (webAudioActiveRef.current && webAudioPlayingRef.current && audioContextRef.current) {
        const duration = webAudioBufferRef.current?.duration || playbackDuration;
        const time = audioContextRef.current.currentTime - webAudioStartedAtRef.current;

        if (Number.isFinite(duration) && duration > 0 && Math.abs(duration - playbackDuration) > 0.25) {
          setAudioDuration(duration);
        }

        if (Number.isFinite(time) && seekPointerIdRef.current === null) {
          setCurrentTime(Math.max(0, Math.min(time, duration)));
        }
      } else if (audio) {
        const time = audio.currentTime;
        const duration = audio.duration;

        if (Number.isFinite(duration) && duration > 0 && Math.abs(duration - playbackDuration) > 0.25) {
          setAudioDuration(duration);
        }

        if (Number.isFinite(time) && seekPointerIdRef.current === null) {
          setCurrentTime(Math.max(0, Math.min(time, playbackDuration)));
        }
      }

      audioSyncFrameRef.current = window.requestAnimationFrame(syncAudioClock);
    };

    audioSyncFrameRef.current = window.requestAnimationFrame(syncAudioClock);

    return () => {
      if (audioSyncFrameRef.current !== null) {
        window.cancelAnimationFrame(audioSyncFrameRef.current);
        audioSyncFrameRef.current = null;
      }
    };
  }, [audioSrc, isPlaying, playbackDuration]);

  useEffect(() => {
    const canvas = waveCanvasRef.current;

    if (!canvas) {
      return;
    }

    const context = canvas.getContext('2d');

    if (!context) {
      return;
    }

    const resizeCanvas = () => {
      const ratio = window.devicePixelRatio || 1;
      const { width, height } = canvas.getBoundingClientRect();
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.scale(ratio, ratio);
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    let animationFrame = 0;
    let phase = 0;

    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();

      context.clearRect(0, 0, width, height);

      const barWidth = 2;
      const gap = 2;
      const step = barWidth + gap;
      const count = Math.floor(width / step);
      const analyser = analyserRef.current;
      const frequencyData = frequencyDataRef.current;
      let hasAudioSignal = false;

      if (isPlaying && analyser && frequencyData) {
        analyser.getByteFrequencyData(frequencyData);
        hasAudioSignal = frequencyData.some((value) => value > 4);
      }

      phase += isPlaying ? 0.075 : 0.028;

      if (waveLevelsRef.current.length !== count) {
        waveLevelsRef.current = Array.from({ length: count }, () => 0);
      }

      for (let index = 0; index < count; index += 1) {
        const center = index / Math.max(1, count - 1);
        const envelope = 0.58 + Math.sin(center * Math.PI) * 0.42;
        let heightFactor = 0.18;
        let alpha = 0.5 + envelope * 0.32;

        if (isPlaying && hasAudioSignal && frequencyData) {
          const binLimit = Math.max(1, Math.floor(frequencyData.length * 0.86));
          const startRatio = Math.pow(index / Math.max(1, count), 1.42);
          const endRatio = Math.pow((index + 1) / Math.max(1, count), 1.42);
          const sampleStart = Math.min(binLimit - 1, Math.floor(startRatio * binLimit));
          const sampleEnd = Math.max(sampleStart + 1, Math.min(binLimit, Math.ceil(endRatio * binLimit)));
          let peak = 0;
          let sum = 0;

          for (let sampleIndex = sampleStart; sampleIndex < sampleEnd; sampleIndex += 1) {
            const energy = frequencyData[Math.min(frequencyData.length - 1, sampleIndex)] / 255;
            peak = Math.max(peak, energy);
            sum += energy;
          }

          const average = sum / Math.max(1, sampleEnd - sampleStart);
          const target = Math.min(1, Math.pow(peak * 0.42 + average * 0.88, 0.68) * 1.18);
          const previous = waveLevelsRef.current[index] ?? 0;
          const level = previous + (target - previous) * 0.38;
          waveLevelsRef.current[index] = level;
          heightFactor = 0.12 + Math.pow(level, 0.78) * envelope * 0.82;
          alpha = 0.48 + Math.min(0.42, level * 0.54);
        } else if (isPlaying) {
          const oscillationA = Math.sin(index * 0.21 + phase * 2.7) * 0.5 + 0.5;
          const oscillationB = Math.cos(index * 0.47 + phase * 1.4) * 0.5 + 0.5;
          const shimmer = Math.sin(index * 1.91 + phase * 5.1) * 0.5 + 0.5;
          const motion = oscillationA * 0.5 + oscillationB * 0.3 + shimmer * 0.2;
          heightFactor = 0.16 + motion * envelope * 0.7;
          alpha = 0.5 + motion * 0.36;
        } else {
          waveLevelsRef.current[index] = 0;
          const calm = Math.sin(index * 0.25 + phase) * 0.5 + 0.5;
          heightFactor = 0.14 + calm * envelope * 0.28;
        }

        const barHeight = Math.max(6, Math.min(height - 6, heightFactor * height));
        const x = index * step + (width - count * step) / 2;
        const y = height - barHeight;

        context.fillStyle = `rgba(255, 255, 255, ${Math.min(0.94, alpha)})`;
        context.fillRect(x, y, barWidth, barHeight);
      }

      animationFrame = window.requestAnimationFrame(draw);
    };

    animationFrame = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      window.cancelAnimationFrame(animationFrame);
    };
  }, [isPlaying]);

  useEffect(() => {
    if (lyricLines.length === 0 || activeLyricIndex < 0) {
      return;
    }

    lyricRefs.current[activeLyricIndex]?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLyricIndex, lyricLines.length]);

  return (
    <div className="claudio-shell">
      <section className="claudio-stage">
        <section className="claudio-card" aria-label="Aurora FM prototype">
          <header className="claudio-header">
            <div className="claudio-header-top">
              <div className="claudio-header-brand" ref={loginPanelRef}>
                <div className="claudio-header-name">
                  <button
                    type="button"
                    className={`claudio-header-avatar claudio-login-button ${isSignedIn ? 'signed-in' : ''}`}
                    onClick={handleLoginAvatarClick}
                    aria-label={isSignedIn ? 'Open Netease Music account' : 'Log in to Netease Music'}
                    title={isSignedIn ? loginState.profile?.nickname || 'Netease Music' : 'Log in to Netease Music'}
                  >
                    <img
                      src={loginAvatarSrc}
                      alt=""
                      onError={(event) => {
                        (event.currentTarget as HTMLImageElement).src = '/avatar.webp';
                      }}
                    />
                  </button>
                  Aurora FM
                </div>
                <div className="claudio-header-status">
                  <span className={`claudio-status-dot ${isPlaying ? 'live' : ''}`} />
                  <span>{headerStatus}</span>
                </div>
              </div>

              <div className="claudio-header-time">{clockLabel}</div>
            </div>

            <div className="claudio-wave-wrap">
              <canvas ref={waveCanvasRef} />
            </div>
          </header>

          <div className="claudio-body">
            <audio
              ref={audioRef}
              className="claudio-audio"
              src={mediaSrc}
              autoPlay={isPlaying || Boolean(audioPrimerSrc)}
              preload="auto"
              crossOrigin="anonymous"
              onEnded={handleAudioEnded}
              onError={handleAudioError}
              onDurationChange={handleAudioDurationChange}
              onLoadedMetadata={handleAudioLoadedMetadata}
              onSeeked={handleAudioTimeUpdate}
              onSeeking={handleAudioTimeUpdate}
              onTimeUpdate={handleAudioTimeUpdate}
            />

            <div className="claudio-meta">
              <div className="claudio-meta-name">
                <span className="claudio-meta-title">{primaryTitle}</span>
                <span className="claudio-meta-artist">{secondaryTitle}</span>
              </div>

              <div className="claudio-meta-sub">
                <span>{metaLine}</span>
                <span className="claudio-meta-note">{audioModeLabel}</span>
              </div>

              <div className="claudio-mini-player">
                <button
                  type="button"
                  className="claudio-mini-button"
                  onClick={togglePlayback}
                  aria-label={isPlaying ? 'Pause prototype episode' : 'Play prototype episode'}
                >
                  {isPlaying ? <Pause size={10} strokeWidth={2.4} /> : <Play size={10} strokeWidth={2.4} />}
                </button>

                <button
                  type="button"
                  className="claudio-mini-line"
                  onPointerDown={handleSeekPointerDown}
                  onPointerMove={handleSeekPointerMove}
                  onPointerUp={handleSeekPointerEnd}
                  onPointerCancel={handleSeekPointerEnd}
                  onLostPointerCapture={handleSeekPointerEnd}
                  aria-label="Seek song"
                >
                  <span className="claudio-mini-fill" style={{ width: `${(progress * 100).toFixed(2)}%` }} />
                </button>

                <div className="claudio-mini-time">
                  {formatMinutes(currentTime)} / {formatMinutes(playbackDuration)}
                </div>
              </div>
            </div>

            <div className="claudio-transcript-wrap">
              <div className="claudio-transcript-scroll">
                {lyricLines.length > 0 ? (
                  lyricLines.map((line, index) => {
                    const isActive = index === activeLyricIndex;
                    const isPending = currentTime < line.time;

                    return (
                      <div
                        key={line.id}
                        ref={(node) => {
                          lyricRefs.current[index] = node;
                        }}
                        className={`claudio-lyric-line ${isPending ? 'pending' : ''} ${isActive ? 'active' : ''}`}
                      >
                        <time>{formatMinutes(line.time)}</time>
                        <p>{line.text}</p>
                        {line.translatedText ? <span>{line.translatedText}</span> : null}
                      </div>
                    );
                  })
                ) : (
                  <div className="claudio-lyric-empty">
                    <strong>{lyricStatus || '等 Aurora 点一首歌'}</strong>
                    <span>{activeSpeechEpisode ? clipChoiceLabel(activeSpeechEpisode.text, 88) : activeTrack?.name || '在聊天里说“我想听...”就行'}</span>
                  </div>
                )}
              </div>

              <div className="claudio-transcript-fade" />
            </div>

            <div className="claudio-player">
              <div className="claudio-player-time">{formatMinutes(currentTime)}</div>

              <button
                type="button"
                className="claudio-scrubber"
                onPointerDown={handleSeekPointerDown}
                onPointerMove={handleSeekPointerMove}
                onPointerUp={handleSeekPointerEnd}
                onPointerCancel={handleSeekPointerEnd}
                onLostPointerCapture={handleSeekPointerEnd}
                aria-label="Seek song"
              >
                {SCRUB_BARS.map((height, index) => (
                  <span
                    key={`scrub-${index}`}
                    className={`claudio-player-bar ${index < scrubPlayedCount ? 'played' : ''}`}
                    style={{ height }}
                  />
                ))}
              </button>

              <button
                type="button"
                className="claudio-play-button"
                onClick={togglePlayback}
                aria-label={isPlaying ? 'Pause prototype episode' : 'Play prototype episode'}
              >
                {isPlaying ? <Pause size={14} strokeWidth={2.4} /> : <Play size={14} strokeWidth={2.4} />}
              </button>
            </div>
          </div>
        </section>

      </section>
      {isLoginPanelOpen && typeof document !== 'undefined'
        ? createPortal(
            <>
              <div className="claudio-login-backdrop" onClick={() => setIsLoginPanelOpen(false)} />
              <div
                ref={loginPopoverRef}
                className="claudio-login-layer"
                role="dialog"
                aria-modal="true"
                aria-label="Netease Music account"
              >
                {renderLoginPanel()}
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );

  function renderLoginPanel() {
    return (
      <div className="claudio-login-panel">
        <button
          type="button"
          className="claudio-login-close"
          onClick={() => setIsLoginPanelOpen(false)}
          aria-label="Close account panel"
        >
          <X size={13} strokeWidth={2.4} />
        </button>
        {isSignedIn ? (
          <>
            <div className="claudio-login-profile">
              <img src={loginAvatarSrc} alt="" />
              <div>
                <strong>{loginState.profile?.nickname || 'Netease Music'}</strong>
                <span>{activeTrack ? 'Daily sound loaded' : 'Account connected'}</span>
              </div>
            </div>
            <button type="button" className="claudio-login-action" onClick={() => void refreshLoginStatus()}>
              <RefreshCw size={13} strokeWidth={2.2} />
              <span>Refresh</span>
            </button>
          </>
        ) : (
          <>
            {loginState.qrImage ? (
              <img className="claudio-login-qr" src={loginState.qrImage} alt="" />
            ) : (
              <div className="claudio-login-placeholder">
                <RefreshCw size={18} strokeWidth={2.2} />
              </div>
            )}
            <strong>{getLoginTitle(loginState.status)}</strong>
            <span>{loginState.message}</span>
            {loginState.status === 'expired' || loginState.status === 'error' ? (
              <button type="button" className="claudio-login-action" onClick={() => void beginLogin()}>
                <RefreshCw size={13} strokeWidth={2.2} />
                <span>New code</span>
              </button>
            ) : null}
          </>
        )}
      </div>
    );
  }

  function handleLoginAvatarClick() {
    void handleLoginAvatarClickAsync();
  }

  async function handleLoginAvatarClickAsync() {
    if (isSignedIn) {
      const willOpen = !isLoginPanelOpen;
      setIsLoginPanelOpen(willOpen);

      if (willOpen) {
        void refreshLoginStatus();
      }

      return;
    }

    if (loginState.status === 'qr' || loginState.status === 'qr-loading' || loginState.status === 'confirming') {
      setIsLoginPanelOpen((value) => !value);
      return;
    }

    setIsLoginPanelOpen(true);

    if (loginState.status === 'checking') {
      const loggedIn = await refreshLoginStatus();

      if (!loggedIn) {
        await beginLogin({ skipStatusCheck: true });
      }

      return;
    }

    await beginLogin();
  }

  async function refreshLoginStatus() {
    const requestId = ++loginRequestRef.current;

    try {
      const status = await fetchMusicJson<MusicStatusResponse>('/api/music/status');

      if (requestId !== loginRequestRef.current) {
        return Boolean(status.loggedIn);
      }

      setLoginState({
        message: status.loggedIn ? 'Account connected' : 'Tap avatar to log in',
        profile: status.profile,
        qrImage: '',
        qrKey: '',
        status: status.loggedIn ? 'signed-in' : 'signed-out',
      });
      return Boolean(status.loggedIn);
    } catch (error) {
      if (requestId !== loginRequestRef.current) {
        return false;
      }

      setLoginState({
        message: error instanceof Error ? error.message : 'Login status unavailable',
        profile: null,
        qrImage: '',
        qrKey: '',
        status: 'error',
      });
      return false;
    }
  }

  async function beginLogin(options: { skipStatusCheck?: boolean } = {}) {
    setIsLoginPanelOpen(true);

    if (!options.skipStatusCheck) {
      const loggedIn = await refreshLoginStatus();

      if (loggedIn) {
        return;
      }
    }

    const requestId = ++loginRequestRef.current;

    setLoginState((value) => ({
      ...value,
      message: 'Creating QR code',
      qrImage: '',
      qrKey: '',
      status: 'qr-loading',
    }));

    try {
      const keyBody = await fetchMusicJson<QrKeyResponse>('/api/music/login/qr-key');

      if (!keyBody.key) {
        throw new Error('Login key unavailable');
      }

      const qrBody = await fetchMusicJson<QrCreateResponse>(
        `/api/music/login/qr-create?key=${encodeURIComponent(keyBody.key)}`,
      );

      if (!qrBody.qrimg) {
        throw new Error('QR code unavailable');
      }

      if (requestId !== loginRequestRef.current) {
        return;
      }

      setLoginState({
        message: 'Waiting for scan',
        profile: null,
        qrImage: qrBody.qrimg || '',
        qrKey: keyBody.key,
        status: 'qr',
      });
    } catch (error) {
      if (requestId !== loginRequestRef.current) {
        return;
      }

      setLoginState({
        message: error instanceof Error ? error.message : 'Unable to create login code',
        profile: null,
        qrImage: '',
        qrKey: '',
        status: 'error',
      });
    }
  }

  async function handleMusicRequest(request: AuroraMusicPlayRequest) {
    try {
      if (!request.radio) {
        radioSessionRef.current = null;
      }

      if (request.operation === 'speech') {
        const didStart = await loadSpeechEpisode(request);
        emitMusicResult(request, {
          message: didStart ? '每日回声语音版已经在 FM 里响起来了。' : '每日回声语音版已经放进 FM，哥哥点播放就能听。',
          status: 'played',
        });
        return;
      }

      if (request.operation === 'song' && request.song) {
        const didStart = await loadTrack(request.song, request.autoplay, 'aurora');
        emitPlaybackResult(request, request.song, didStart);
        return;
      }

      if (request.operation === 'daily') {
        await playDailyRequest(request);
        return;
      }

      if (request.operation === 'liked') {
        await playLikedRequest(request);
        return;
      }

      if (request.operation === 'playlist') {
        await playPlaylistRequest(request);
        return;
      }

      await playSearchRequest(request);
    } catch (error) {
      setAudioModeLabel('error');
      setLyricStatus(error instanceof Error ? error.message : 'Music request failed');
      emitMusicResult(request, {
        message: error instanceof Error ? error.message : '音乐请求失败了。',
        status: 'error',
      });
    }
  }

  async function playDailyRequest(request: AuroraMusicPlayRequest) {
    setAudioModeLabel('daily');
    setLyricStatus('Loading daily recommendations');
    const recommendations = await fetchMusicJson<DailyRecommendationsResponse>('/api/music/recommend/daily');
    const songs = normalizePlayableSongs(recommendations.songs);

    if (songs.length === 0) {
      throw new Error('今天的每日推荐没有拉到歌。');
    }

    const didStart = await loadTrack(songs[0], request.autoplay, 'daily', {
      queueIndex: 0,
      queueTracks: songs,
    });
    emitPlaybackResult(request, songs[0], didStart);
  }

  async function playLikedRequest(request: AuroraMusicPlayRequest) {
    setAudioModeLabel('liked');
    setLyricStatus('Loading liked songs');
    const body = await fetchMusicJson<PlaylistTracksResponse>('/api/music/me/liked?limit=80');
    const songs = normalizePlayableSongs(body.songs);

    if (songs.length === 0) {
      throw new Error('喜欢歌单里没有拉到可以播放的歌。');
    }

    const didStart = await loadTrack(songs[0], request.autoplay, 'liked', {
      queueIndex: 0,
      queueTracks: songs,
    });
    emitPlaybackResult(request, songs[0], didStart);
  }

  async function playPlaylistRequest(request: AuroraMusicPlayRequest) {
    setAudioModeLabel('playlist');
    setLyricStatus('Loading playlist');

    if (!request.playlistId) {
      const playlists = await fetchMusicJson<UserPlaylistsResponse>('/api/music/me/playlists?limit=50');
      const query = request.playlistName || request.query || '';
      const matchedPlaylists = findMatchedPlaylists(query, playlists.playlists || []);

      if (matchedPlaylists.length === 0) {
        throw new Error(query ? `没有找到叫「${query}」的歌单。` : '还没有找到要播放哪张歌单。');
      }

      if (matchedPlaylists.length > 1 && request.selectionMode === 'ask') {
        const choices = matchedPlaylists.slice(0, 3).map((playlist, index) => ({
          id: `playlist-${playlist.id}`,
          label: `${index + 1}. ${clipChoiceLabel(playlist.name, 28)}${
            playlist.trackCount ? ` · ${playlist.trackCount} 首` : ''
          }`,
          playlist,
          query: playlist.name,
        }));
        emitMusicResult(request, {
          choices,
          message: `选一个歌单：\n${choices.map((choice) => choice.label).join('\n')}`,
          status: 'choices',
        });
        return;
      }

      request.playlistId = matchedPlaylists[0].id;
      request.playlistName = matchedPlaylists[0].name;
    }

    const body = await fetchMusicJson<PlaylistTracksResponse>(
      `/api/music/playlist/tracks?id=${encodeURIComponent(String(request.playlistId))}&limit=100`,
    );
    const songs = normalizePlayableSongs(body.songs || body.tracks);

    if (songs.length === 0) {
      throw new Error('这张歌单里没有拉到可以播放的歌。');
    }

    const didStart = await loadTrack(songs[0], request.autoplay, 'playlist', {
      queueIndex: 0,
      queueTracks: songs,
    });
    emitPlaybackResult(request, songs[0], didStart);
  }

  async function playSearchRequest(request: AuroraMusicPlayRequest) {
    const baseCandidates = request.candidates || [];
    const rawQueries =
      request.operation === 'recommend' && isGenericRecommendationQuery(request.query || '')
        ? [...baseCandidates, request.query || '']
        : [request.query || '', ...baseCandidates];
    const queries = rawQueries.map((item) => item.trim()).filter(Boolean);

    if (queries.length === 0) {
      throw new Error('还没有拿到要搜索的歌。');
    }

    setAudioModeLabel(request.operation === 'recommend' ? 'picked' : 'finding');
    setLyricLines([]);
    setLyricStatus(`Searching ${queries[0]}`);

    const shouldAsk = request.selectionMode === 'ask';
    const firstSearch = await searchSongs(queries[0], shouldAsk ? 6 : 10);

    if (shouldAsk && firstSearch.length > 1 && !request.radio) {
      const choices = buildSongChoices(firstSearch);
      emitMusicResult(request, {
        choices,
        message: `选一首：\n${choices.map((choice) => choice.label).join('\n')}`,
        status: 'choices',
      });
      return;
    }

    if (request.radio) {
      const queueSongs = await buildRadioQueueFromQueries(queries, firstSearch);

      if (queueSongs.length === 0) {
        throw new Error(`没有找到「${queries[0]}」。`);
      }

      radioSessionRef.current = {
        seed: request.radioSeed || request.reason || request.query || queries.join(' / '),
      };

      const didStart = await loadTrack(queueSongs[0], request.autoplay, 'radio', {
        queueIndex: 0,
        queueTracks: queueSongs,
      });
      emitPlaybackResult(request, queueSongs[0], didStart);

      if (queueSongs.length <= RADIO_QUEUE_LOW_WATERMARK + 1) {
        void fillRadioQueue();
      }

      return;
    }

    let song = pickBestSong(queries[0], firstSearch);

    for (const query of queries.slice(1)) {
      if (song) {
        break;
      }

      song = pickBestSong(query, await searchSongs(query, 6));
    }

    if (!song) {
      throw new Error(`没有找到「${queries[0]}」。`);
    }

    const didStart = await loadTrack(song, request.autoplay, request.operation === 'recommend' ? 'picked' : 'aurora');
    emitPlaybackResult(request, song, didStart);
  }

  async function buildRadioQueueFromQueries(queries: string[], firstSearch: MusicSong[] = []) {
    const songs: MusicSong[] = [];

    for (const [index, query] of queries.entries()) {
      const searchResults = index === 0 && firstSearch.length ? firstSearch : await searchSongs(query, RADIO_SEARCH_LIMIT);
      addUniqueSong(songs, pickBestSong(query, searchResults) || searchResults[0]);
    }

    if (songs.length < 4) {
      for (const song of firstSearch) {
        addUniqueSong(songs, song);
      }
    }

    return songs.slice(0, 8);
  }

  async function fillRadioQueue(options: { playWhenReady?: boolean } = {}) {
    const radioSession = radioSessionRef.current;

    if (!radioSession || radioFillInFlightRef.current) {
      return false;
    }

    radioFillInFlightRef.current = true;
    setAudioModeLabel('radio');
    setLyricStatus('Aurora picking the next songs');

    try {
      const body = await postMusicJson<MusicRadioResponse>('/api/music/radio', {
        currentTrack: activeTrack ? summarizeRadioTrack(activeTrack) : null,
        playedTracks: getRadioPlayedTracks(),
        seed: radioSession.seed,
      });
      const queries = normalizeRadioCandidateQueries(body);

      if (queries.length === 0) {
        return false;
      }

      radioSessionRef.current = {
        seed: body.seed?.trim() || radioSession.seed,
      };

      const nextSongs = await buildRadioQueueFromQueries(queries);
      const existingSongs = queueTracksRef.current;
      const mergedSongs = appendUniqueSongs(existingSongs, nextSongs);

      if (mergedSongs.length === existingSongs.length) {
        return false;
      }

      queueTracksRef.current = mergedSongs;
      setQueueTracks(mergedSongs);

      if (options.playWhenReady) {
        const nextQueueIndex = Math.min(mergedSongs.length - 1, Math.max(0, queueIndexRef.current + 1));
        const nextSong = mergedSongs[nextQueueIndex];

        if (nextSong) {
          await loadTrack(nextSong, true, 'radio', {
            queueIndex: nextQueueIndex,
            queueTracks: mergedSongs,
          });
        }
      }

      return true;
    } catch (error) {
      console.warn('Aurora radio refill failed', error);
      setLyricStatus(error instanceof Error ? error.message : 'Aurora radio paused');
      return false;
    } finally {
      radioFillInFlightRef.current = false;
    }
  }

  function getRadioPlayedTracks() {
    const playedTracks = queueTracksRef.current.slice(
      Math.max(0, queueIndexRef.current - RADIO_CONTEXT_TRACK_LIMIT + 1),
      queueIndexRef.current + 1,
    );

    return playedTracks.map(summarizeRadioTrack);
  }

  async function searchSongs(query: string, limit: number) {
    const search = await fetchMusicJson<MusicSearchResponse>(
      `/api/music/search?keywords=${encodeURIComponent(query)}&type=1&limit=${limit}`,
    );

    return normalizePlayableSongs(search.songs);
  }

  async function loadTrack(
    song: MusicSong,
    shouldAutoplay: boolean,
    modeLabel: string,
    options: { preserveQueue?: boolean; queueIndex?: number; queueTracks?: MusicSong[] } = {},
  ) {
    const nextAudioSrc = `/api/music/audio?id=${encodeURIComponent(String(song.id))}`;

    clearSpeechAudioUrl();
    setActiveSpeechEpisode(null);

    if (options.queueTracks) {
      queueTracksRef.current = options.queueTracks;
      setQueueTracks(options.queueTracks);
    } else if (!options.preserveQueue) {
      queueTracksRef.current = [];
      setQueueTracks([]);
    }

    if (typeof options.queueIndex === 'number') {
      queueIndexRef.current = options.queueIndex;
      setQueueIndex(options.queueIndex);
    } else if (!options.preserveQueue) {
      queueIndexRef.current = 0;
      setQueueIndex(0);
    }

    setActiveTrack(song);
    setAudioSrc(nextAudioSrc);
    setAudioPrimerSrc('');
    setAudioDuration(song.duration > 0 ? song.duration / 1000 : DEFAULT_DURATION);
    setAudioModeLabel(modeLabel);
    setCurrentTime(0);
    setIsPlaying(false);
    recordAuroraMusicHistory(song, modeLabel);

    if (audioRef.current) {
      const audio = audioRef.current;
      const wasPrimed = audioPrimerActiveRef.current;
      const primerUrl = audioPrimerUrlRef.current;

      if (!wasPrimed) {
        audio.pause();
      }

      audio.loop = false;
      audio.autoplay = shouldAutoplay;
      audio.src = nextAudioSrc;

      if (!wasPrimed) {
        audio.load();
      }

      clearAudioPrimerTimer();
      audioPrimerActiveRef.current = false;
      audioPrimerUrlRef.current = null;

      if (primerUrl) {
        URL.revokeObjectURL(primerUrl);
      }

      try {
        audio.currentTime = 0;
      } catch {
        // Some mobile browsers only allow seeking after metadata is ready.
      }
    }

    if (!shouldAutoplay) {
      stopWebAudioPlayback({ clearBuffer: true });
      return true;
    }

    const didStartWithWebAudio = await startWebAudioTrack(nextAudioSrc);
    return didStartWithWebAudio || startAudioPlayback(nextAudioSrc);
  }

  async function loadSpeechEpisode(request: AuroraMusicPlayRequest) {
    const text = (request.speechText || request.query || '').trim();

    if (!text) {
      throw new Error('每日回声语音没有拿到可朗读内容。');
    }

    setAudioModeLabel('echo');
    setLyricLines([]);
    setLyricStatus('Generating daily echo voice');

    const nextAudioSrc = await createSpeechAudioUrl(text);
    clearSpeechAudioUrl();
    speechAudioUrlRef.current = nextAudioSrc;
    queueTracksRef.current = [];
    queueIndexRef.current = 0;
    setQueueTracks([]);
    setQueueIndex(0);
    setActiveTrack(null);
    setActiveSpeechEpisode({
      subtitle: request.speechSubtitle || '每日回声语音版',
      text,
      title: request.speechTitle || '每日回声',
    });
    setAudioSrc(nextAudioSrc);
    setAudioPrimerSrc('');
    setAudioDuration(DEFAULT_DURATION);
    setAudioModeLabel('echo');
    setCurrentTime(0);
    setIsPlaying(false);
    setLyricStatus('每日回声语音版');

    if (audioRef.current) {
      const audio = audioRef.current;
      const wasPrimed = audioPrimerActiveRef.current;
      const primerUrl = audioPrimerUrlRef.current;

      if (!wasPrimed) {
        audio.pause();
      }

      audio.loop = false;
      audio.autoplay = request.autoplay;
      audio.src = nextAudioSrc;

      if (!wasPrimed) {
        audio.load();
      }

      clearAudioPrimerTimer();
      audioPrimerActiveRef.current = false;
      audioPrimerUrlRef.current = null;

      if (primerUrl) {
        URL.revokeObjectURL(primerUrl);
      }

      try {
        audio.currentTime = 0;
      } catch {
        // Some mobile browsers only allow seeking after metadata is ready.
      }
    }

    if (!request.autoplay) {
      stopWebAudioPlayback({ clearBuffer: true });
      return false;
    }

    const didStartWithWebAudio = await startWebAudioTrack(nextAudioSrc);
    return didStartWithWebAudio || startAudioPlayback(nextAudioSrc);
  }

  async function createSpeechAudioUrl(text: string) {
    const response = await fetch('/api/sister-tts', {
      body: JSON.stringify({ text }),
      headers: {
        'Content-Type': 'application/json',
      },
      method: 'POST',
    });

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(typeof body?.error === 'string' ? body.error : '每日回声语音生成失败。');
    }

    const audioBlob = await response.blob();
    return URL.createObjectURL(audioBlob);
  }

  function clearSpeechAudioUrl() {
    if (speechAudioUrlRef.current) {
      URL.revokeObjectURL(speechAudioUrlRef.current);
      speechAudioUrlRef.current = null;
    }
  }

  async function startAudioPlayback(expectedSrc: string) {
    const audio = audioRef.current;

    if (!audio) {
      return false;
    }

    const expectedUrl = new URL(expectedSrc, window.location.href).href;

    if (audio.currentSrc !== expectedUrl && audio.src !== expectedUrl) {
      audio.src = expectedSrc;
      audio.load();
    }

    try {
      await ensureAudioAnalyzer();
    } catch (error) {
      console.warn('Audio analyzer unavailable', error);
    }

    try {
      await audio.play();
      setIsPlaying(true);
      return true;
    } catch (error) {
      console.warn('Audio autoplay blocked', error);
      setIsPlaying(false);
      setAudioModeLabel('tap');
      return false;
    }
  }

  async function startWebAudioTrack(trackSrc: string) {
    try {
      const context = await ensureRunningAudioContext();
      const response = await fetch(trackSrc);

      if (!response.ok) {
        throw new Error(`Audio fetch failed: ${response.status}`);
      }

      const audioData = await response.arrayBuffer();
      const decodedBuffer = await context.decodeAudioData(audioData.slice(0));

      stopWebAudioPlayback({ clearBuffer: true });
      webAudioBufferRef.current = decodedBuffer;
      webAudioTrackSrcRef.current = trackSrc;
      setAudioDuration(decodedBuffer.duration || DEFAULT_DURATION);

      return await startWebAudioBuffer(0);
    } catch (error) {
      console.warn('Web Audio playback failed', error);
      stopWebAudioPlayback({ clearBuffer: true });
      return false;
    }
  }

  async function startWebAudioBuffer(offset: number) {
    const context = await ensureRunningAudioContext();
    const buffer = webAudioBufferRef.current;

    if (!buffer) {
      return false;
    }

    const analyser = ensureAnalyserNode(context);
    const source = context.createBufferSource();
    const safeOffset = Math.max(0, Math.min(offset, Math.max(0, buffer.duration - 0.05)));

    stopWebAudioSource();
    source.buffer = buffer;
    source.connect(analyser);
    source.onended = () => {
      if (webAudioSourceRef.current !== source) {
        return;
      }

      webAudioSourceRef.current = null;
      webAudioPlayingRef.current = false;
      webAudioActiveRef.current = false;
      webAudioOffsetRef.current = 0;
      setIsPlaying(false);
      setCurrentTime(buffer.duration || playbackDuration);
      handleAudioEnded();
    };

    webAudioSourceRef.current = source;
    webAudioActiveRef.current = true;
    webAudioPlayingRef.current = true;
    webAudioOffsetRef.current = safeOffset;
    webAudioStartedAtRef.current = context.currentTime - safeOffset;
    stopSilentWebAudioPrimer();

    source.start(0, safeOffset);
    setIsPlaying(true);
    return true;
  }

  function stopWebAudioSource() {
    const source = webAudioSourceRef.current;

    if (!source) {
      return;
    }

    source.onended = null;

    try {
      source.stop();
    } catch {
      // Already stopped.
    }

    try {
      source.disconnect();
    } catch {
      // Already disconnected.
    }

    webAudioSourceRef.current = null;
  }

  function stopWebAudioPlayback(options: { clearBuffer?: boolean } = {}) {
    stopWebAudioSource();
    webAudioActiveRef.current = false;
    webAudioPlayingRef.current = false;
    webAudioOffsetRef.current = 0;

    if (options.clearBuffer) {
      webAudioBufferRef.current = null;
      webAudioTrackSrcRef.current = '';
    }
  }

  function getWebAudioCurrentTime() {
    if (!webAudioPlayingRef.current || !audioContextRef.current) {
      return webAudioOffsetRef.current;
    }

    const duration = webAudioBufferRef.current?.duration || playbackDuration;
    return Math.max(0, Math.min(audioContextRef.current.currentTime - webAudioStartedAtRef.current, duration));
  }

  function pauseWebAudioPlayback() {
    webAudioOffsetRef.current = getWebAudioCurrentTime();
    stopWebAudioSource();
    webAudioPlayingRef.current = false;
    setIsPlaying(false);
  }

  async function resumeWebAudioPlayback() {
    if (!webAudioBufferRef.current) {
      return false;
    }

    return startWebAudioBuffer(webAudioOffsetRef.current);
  }

  function emitPlaybackResult(request: AuroraMusicPlayRequest, song: MusicSong, didStart: boolean) {
    if (request.autoplay && !didStart) {
      emitMusicResult(request, {
        message: `已加载：${formatSongLabel(song)}，但浏览器拦住了自动播放。`,
        playedTrack: song,
        status: 'played',
      });
      return;
    }

    emitMusicResult(request, {
      message: `正在播放：${formatSongLabel(song)}`,
      playedTrack: song,
      status: 'played',
    });
  }

  async function unlockAudioPlayback() {
    try {
      const context = await ensureRunningAudioContext();
      startSilentWebAudioPrimer(context);
      scheduleAudioPrimerCleanup();
    } catch (error) {
      console.warn('Web Audio unlock was not accepted', error);
    }

    const audio = audioRef.current;

    if (!audio || audioSrc) {
      return;
    }

    if (audioPrimerActiveRef.current) {
      scheduleAudioPrimerCleanup();
      return;
    }

    const silentUrl = createSilentAudioUrl();
    const previousSrc = audio.currentSrc || audio.src;
    const previousLoop = audio.loop;

    try {
      audio.loop = true;
      audio.src = silentUrl;
      setAudioPrimerSrc(silentUrl);
      audio.load();
      await audio.play();
      audioPrimerActiveRef.current = true;
      audioPrimerUrlRef.current = silentUrl;
      scheduleAudioPrimerCleanup();
    } catch (error) {
      console.warn('Audio unlock was not accepted', error);
      audio.loop = previousLoop;
      setAudioPrimerSrc('');

      if (previousSrc) {
        audio.src = previousSrc;
        audio.load();
      } else {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      }

      URL.revokeObjectURL(silentUrl);
    }
  }

  function scheduleAudioPrimerCleanup() {
    clearAudioPrimerTimer();

    // Remove the aggressive 90s timeout that kills the audio primer.
    // The primer should stay active until an actual song is loaded or the user leaves.
    // This gives the AI enough time to process and trigger the music request
    // without the browser autoplay context expiring.
  }

  function clearAudioPrimerTimer() {
    if (audioPrimerTimeoutRef.current !== null) {
      window.clearTimeout(audioPrimerTimeoutRef.current);
      audioPrimerTimeoutRef.current = null;
    }
  }

  async function ensureRunningAudioContext() {
    const AudioContextClass =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error('AudioContext unavailable');
    }

    if (!audioContextRef.current) {
      audioContextRef.current = new AudioContextClass();
    }

    const context = audioContextRef.current;

    if (context.state === 'suspended') {
      await context.resume();
    }

    return context;
  }

  function ensureAnalyserNode(context: AudioContext) {
    if (!analyserRef.current) {
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.74;
      analyserRef.current = analyser;
      frequencyDataRef.current = new Uint8Array(analyser.frequencyBinCount);
    } else if (!frequencyDataRef.current) {
      frequencyDataRef.current = new Uint8Array(analyserRef.current.frequencyBinCount);
    }

    if (!analyserOutputConnectedRef.current) {
      analyserRef.current.connect(context.destination);
      analyserOutputConnectedRef.current = true;
    }

    return analyserRef.current;
  }

  function startSilentWebAudioPrimer(context: AudioContext) {
    if (silentWebAudioSourceRef.current) {
      return;
    }

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.00001;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    silentWebAudioSourceRef.current = oscillator;
    silentWebAudioGainRef.current = gain;
  }

  function stopSilentWebAudioPrimer() {
    const oscillator = silentWebAudioSourceRef.current;

    if (oscillator) {
      try {
        oscillator.stop();
      } catch {
        // Already stopped.
      }

      try {
        oscillator.disconnect();
      } catch {
        // Already disconnected.
      }
    }

    try {
      silentWebAudioGainRef.current?.disconnect();
    } catch {
      // Already disconnected.
    }

    silentWebAudioSourceRef.current = null;
    silentWebAudioGainRef.current = null;
  }

  async function ensureAudioAnalyzer() {
    const audio = audioRef.current;

    if (!audio || (!audioSrc && !audio.currentSrc)) {
      return;
    }

    const context = await ensureRunningAudioContext();
    const analyser = ensureAnalyserNode(context);

    if (!sourceNodeRef.current) {
      sourceNodeRef.current = context.createMediaElementSource(audio);
      sourceNodeRef.current.connect(analyser);
    }
  }

  function handleAudioLoadedMetadata() {
    if (!audioSrc) {
      return;
    }

    handleAudioDurationChange();
    handleAudioTimeUpdate();
  }

  function handleAudioDurationChange() {
    if (!audioSrc) {
      return;
    }

    const duration = audioRef.current?.duration;

    if (duration && Number.isFinite(duration)) {
      setAudioDuration(duration);
    }
  }

  function handleAudioTimeUpdate() {
    if (!audioSrc) {
      return;
    }

    const time = audioRef.current?.currentTime;

    if (typeof time === 'number' && Number.isFinite(time)) {
      setCurrentTime(time);
    }
  }

  function handleAudioEnded() {
    if (!audioSrc) {
      return;
    }

    const nextQueueIndex = queueIndexRef.current + 1;
    const nextSong = queueTracksRef.current[nextQueueIndex];

    if (nextSong) {
      void loadTrack(nextSong, true, audioModeLabel, {
        preserveQueue: true,
        queueIndex: nextQueueIndex,
      });

      if (
        radioSessionRef.current &&
        queueTracksRef.current.length - nextQueueIndex - 1 <= RADIO_QUEUE_LOW_WATERMARK
      ) {
        void fillRadioQueue();
      }

      return;
    }

    if (radioSessionRef.current) {
      void fillRadioQueue({ playWhenReady: true }).then((didFill) => {
        if (!didFill) {
          setIsPlaying(false);
          setCurrentTime(audioDuration || playbackDuration);
        }
      });
      return;
    }

    setIsPlaying(false);
    setCurrentTime(audioDuration || playbackDuration);
  }

  function handleAudioError() {
    if (webAudioActiveRef.current) {
      return;
    }

    setIsPlaying(false);
    setAudioModeLabel('local');
  }

  function togglePlayback() {
    if (webAudioActiveRef.current || webAudioBufferRef.current) {
      if (isPlaying) {
        pauseWebAudioPlayback();
      } else {
        void resumeWebAudioPlayback();
      }

      return;
    }

    if (audioSrc) {
      void ensureAudioAnalyzer().catch((error) => {
        console.warn('Audio analyzer unavailable', error);
      });
    }

    setIsPlaying((value) => {
      if (currentTime >= playbackDuration && !value) {
        setCurrentTime(0);
        if (audioRef.current) {
          audioRef.current.currentTime = 0;
        }
      }

      return !value;
    });
  }

  function handleSeekPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    event.preventDefault();
    seekPointerIdRef.current = event.pointerId;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    seekFromClientX(event.currentTarget, event.clientX);
  }

  function handleSeekPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    if (seekPointerIdRef.current !== event.pointerId) {
      return;
    }

    event.preventDefault();
    seekFromClientX(event.currentTarget, event.clientX);
  }

  function handleSeekPointerEnd(event: ReactPointerEvent<HTMLButtonElement>) {
    if (seekPointerIdRef.current !== event.pointerId) {
      return;
    }

    seekPointerIdRef.current = null;

    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId);
    } catch {
      // The browser may already have released capture after pointer cancellation.
    }

    handleAudioTimeUpdate();
  }

  function seekFromClientX(element: HTMLElement, clientX: number) {
    const bounds = element.getBoundingClientRect();
    const fraction = (clientX - bounds.left) / bounds.width;
    seekTo(fraction);
  }

  function seekTo(fraction: number) {
    const clamped = Math.max(0, Math.min(1, fraction));
    const nextTime = clamped * playbackDuration;

    if (webAudioBufferRef.current && webAudioTrackSrcRef.current === audioSrc) {
      webAudioOffsetRef.current = nextTime;

      if (webAudioPlayingRef.current) {
        void startWebAudioBuffer(nextTime);
      }

      setCurrentTime(nextTime);
      return;
    }

    if (audioRef.current && audioSrc) {
      audioRef.current.currentTime = nextTime;
    }

    setCurrentTime(nextTime);
  }
}

async function fetchMusicJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Music service unavailable');
  }

  return body as T;
}

async function postMusicJson<T>(url: string, payload: unknown): Promise<T> {
  const response = await fetch(url, {
    body: JSON.stringify(payload),
    headers: {
      'Content-Type': 'application/json',
    },
    method: 'POST',
  });
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Music service unavailable');
  }

  return body as T;
}

function emitMusicResult(
  request: AuroraMusicPlayRequest,
  result: Omit<Parameters<typeof emitAuroraMusicResult>[0], 'requestId'>,
) {
  emitAuroraMusicResult({
    ...result,
    requestId: request.requestId,
  });
}

function normalizePlayableSongs(songs: MusicSong[] | undefined) {
  return (songs || []).filter((song) => song?.id && song.name);
}

function addUniqueSong(songs: MusicSong[], song: MusicSong | null | undefined) {
  if (!song || songs.some((item) => item.id === song.id)) {
    return;
  }

  songs.push(song);
}

function appendUniqueSongs(existingSongs: MusicSong[], nextSongs: MusicSong[]) {
  const mergedSongs = [...existingSongs];

  for (const song of nextSongs) {
    addUniqueSong(mergedSongs, song);
  }

  return mergedSongs;
}

function summarizeRadioTrack(song: MusicSong) {
  return {
    artists: song.artists.map((artist) => artist.name).filter(Boolean),
    name: song.name,
  };
}

function normalizeRadioCandidateQueries(body: MusicRadioResponse) {
  const source = Array.isArray(body.candidates) ? body.candidates : Array.isArray(body.queries) ? body.queries : [];

  return source.map((item) => item.trim()).filter(Boolean).slice(0, 6);
}

function createSilentAudioUrl() {
  const sampleCount = Math.floor(SILENT_AUDIO_SAMPLE_RATE * SILENT_AUDIO_SECONDS);
  const bytesPerSample = 2;
  const dataSize = sampleCount * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SILENT_AUDIO_SAMPLE_RATE, true);
  view.setUint32(28, SILENT_AUDIO_SAMPLE_RATE * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 8 * bytesPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function writeAscii(view: DataView, offset: number, text: string) {
  for (let index = 0; index < text.length; index += 1) {
    view.setUint8(offset + index, text.charCodeAt(index));
  }
}

function getArtistLine(song: MusicSong) {
  const artists = song.artists.map((artist) => artist.name).filter(Boolean);
  return artists.length > 0 ? artists.join(' / ') : song.album?.name || 'Netease Music';
}

function formatSongLabel(song: MusicSong) {
  return `${song.name} - ${getArtistLine(song)}`;
}

function pickBestSong(query: string, songs: MusicSong[]) {
  const normalizedQuery = normalizeSearchText(query);
  const sameNameSong = findFirstSameNameSong(query, songs);

  if (sameNameSong) {
    return sameNameSong;
  }

  return (
    songs.find((song) => normalizeSearchText(formatSongLabel(song)).includes(normalizedQuery)) ||
    songs.find((song) => normalizeSearchText(song.name) === normalizedQuery) ||
    songs[0] ||
    null
  );
}

function findFirstSameNameSong(query: string, songs: MusicSong[]) {
  const normalizedQuery = normalizeSongTitleText(query);
  const titleCandidates = getQueryTitleCandidates(query).map(normalizeSongTitleText).filter(Boolean);

  return (
    songs.find((song) => {
      const songName = normalizeSongTitleText(song.name);

      if (!songName) {
        return false;
      }

      if (titleCandidates.includes(songName)) {
        return true;
      }

      return isLeadingSongTitle(normalizedQuery, songName);
    }) ?? null
  );
}

function getQueryTitleCandidates(query: string) {
  const cleanedQuery = query.replace(/\s+/g, ' ').trim();

  if (!cleanedQuery) {
    return [];
  }

  const delimiterMatch = cleanedQuery.match(/^(.+?)\s*(?:-|–|—|\||｜|\/|\bby\b)\s+.+$/i);

  return delimiterMatch ? [cleanedQuery, delimiterMatch[1]] : [cleanedQuery];
}

function isLeadingSongTitle(normalizedQuery: string, songName: string) {
  if (normalizedQuery === songName) {
    return true;
  }

  if (normalizedQuery.startsWith(`${songName} `)) {
    return true;
  }

  if (/[\u3400-\u9fff]/.test(songName) && songName.length >= 2 && normalizedQuery.startsWith(songName)) {
    return true;
  }

  return false;
}

function normalizeSongTitleText(value: string) {
  return value
    .toLowerCase()
    .replace(/[《》"'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGenericRecommendationQuery(query: string) {
  const normalizedQuery = normalizeSearchText(query);

  return (
    !normalizedQuery ||
    /推荐|风格|类型|歌单|英文|中文|适合|类似|随便|来一首|r&b|rnb|hip hop|jazz|pop|rock|music|song|recommend/.test(
      normalizedQuery,
    )
  );
}

function buildSongChoices(songs: MusicSong[]): AuroraMusicChoice[] {
  return songs.slice(0, 3).map((song, index) => ({
    id: `song-${song.id}`,
    label: `${index + 1}. ${clipChoiceLabel(formatSongLabel(song), 34)}`,
    query: formatSongLabel(song),
    song,
  }));
}

function clipChoiceLabel(label: string, maxLength: number) {
  const cleanedLabel = label.replace(/\s+/g, ' ').trim();
  return cleanedLabel.length > maxLength ? `${cleanedLabel.slice(0, maxLength - 1)}…` : cleanedLabel;
}

function findMatchedPlaylists(query: string, playlists: MusicPlaylist[]) {
  const normalizedQuery = normalizeSearchText(query);

  if (!normalizedQuery) {
    return playlists.slice(0, 5);
  }

  const exactMatches = playlists.filter((playlist) => normalizeSearchText(playlist.name) === normalizedQuery);

  if (exactMatches.length > 0) {
    return exactMatches;
  }

  return playlists.filter((playlist) => normalizeSearchText(playlist.name).includes(normalizedQuery)).slice(0, 5);
}

function normalizeSearchText(value: string) {
  return value
    .toLowerCase()
    .replace(/[《》"'“”‘’]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLoginTitle(status: LoginStatus) {
  if (status === 'qr-loading') {
    return 'Preparing login';
  }

  if (status === 'confirming') {
    return 'Confirm on phone';
  }

  if (status === 'expired') {
    return 'Code expired';
  }

  if (status === 'error') {
    return 'Login paused';
  }

  return 'Netease Music';
}

function parseNeteaseLyrics(lyric: string, translatedLyric: string) {
  const primaryLines = parseLyricRows(lyric);
  const translatedLines = parseLyricRows(translatedLyric);
  const sourceLines = primaryLines.length > 0 ? primaryLines : translatedLines;

  return sourceLines.map((line, index) => {
    const translatedText =
      primaryLines.length > 0 ? findMatchedTranslation(line.time, line.text, translatedLines) : undefined;

    return {
      id: `${line.time.toFixed(3)}-${index}-${line.text}`,
      text: line.text,
      time: line.time,
      translatedText,
    };
  });
}

function parseLyricRows(rawLyric: string) {
  const timeTagPattern = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const rows: Array<{ text: string; time: number }> = [];

  rawLyric.split(/\r?\n/).forEach((rawLine) => {
    const matches = [...rawLine.matchAll(timeTagPattern)];

    if (matches.length === 0) {
      return;
    }

    const text = rawLine.replace(timeTagPattern, '').trim();

    if (!text || isLyricCreditLine(text)) {
      return;
    }

    matches.forEach((match) => {
      const minutes = Number(match[1]);
      const seconds = Number(match[2]);
      const fraction = match[3] ? Number(match[3].padEnd(3, '0').slice(0, 3)) / 1000 : 0;

      if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) {
        return;
      }

      rows.push({
        text,
        time: minutes * 60 + seconds + fraction,
      });
    });
  });

  return rows
    .sort((first, second) => first.time - second.time)
    .filter((line, index, allLines) => {
      const previousLine = allLines[index - 1];
      return !previousLine || Math.abs(previousLine.time - line.time) > 0.01 || previousLine.text !== line.text;
    });
}

function findMatchedTranslation(
  time: number,
  primaryText: string,
  translatedLines: Array<{ text: string; time: number }>,
) {
  const matchedLine = translatedLines.find((line) => Math.abs(line.time - time) < 0.08);
  const translatedText = matchedLine?.text.trim();

  if (!translatedText || translatedText === primaryText.trim()) {
    return undefined;
  }

  return translatedText;
}

function isLyricCreditLine(text: string) {
  return /^(作词|作曲|编曲|制作人|出品|发行|录音|混音|母带|监制|和声|吉他|贝斯|鼓|键盘|统筹|企划|策划|封面|OP|SP|Composer|Lyricist|Arranger|Producer)\s*[:：]/i.test(
    text,
  );
}

function createScrubBars(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const waveA = Math.sin(index * 0.62) * 0.5 + 0.5;
    const waveB = Math.cos(index * 0.24 + 1.1) * 0.5 + 0.5;
    const envelope = 0.56 + Math.sin((index / Math.max(1, count - 1)) * Math.PI) * 0.44;
    return `${6 + (waveA * 0.62 + waveB * 0.38) * envelope * 18}px`;
  });
}

function formatMinutes(value: number) {
  const totalSeconds = Math.max(0, Math.floor(value));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function formatClock(date: Date) {
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
  });
}
