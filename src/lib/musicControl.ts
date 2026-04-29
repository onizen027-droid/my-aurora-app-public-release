import {
  MUSIC_HISTORY_LIMIT,
  MUSIC_CONTEXT_HISTORY_LIMIT,
  MUSIC_RESULT_TIMEOUT,
  MUSIC_PLAYLIST_CONTEXT_LIMIT,
} from './constants';

export const AURORA_MUSIC_PLAY_EVENT = 'aurora:music-play';
export const AURORA_MUSIC_RESULT_EVENT = 'aurora:music-result';
export const AURORA_MUSIC_UNLOCK_EVENT = 'aurora:music-unlock';

const MUSIC_HISTORY_KEY = 'mine.aurora-music-history';

export type AuroraMusicOperation = 'daily' | 'liked' | 'playlist' | 'recommend' | 'search' | 'song' | 'speech';

export interface AuroraMusicArtist {
  id: number | null;
  name: string;
}

export interface AuroraMusicSong {
  album?: {
    id: number | null;
    name: string;
    picUrl: string;
  };
  artists: AuroraMusicArtist[];
  duration: number;
  id: number;
  name: string;
}

export interface AuroraMusicPlaylist {
  coverImgUrl?: string;
  id: number;
  name: string;
  trackCount?: number;
}

export interface AuroraMusicChoice {
  id: string;
  label: string;
  playlist?: AuroraMusicPlaylist;
  query?: string;
  song?: AuroraMusicSong;
}

export interface AuroraMusicPlayRequest {
  autoplay: boolean;
  candidates?: string[];
  operation: AuroraMusicOperation;
  playlistId?: number;
  playlistName?: string;
  query?: string;
  radio?: boolean;
  radioSeed?: string;
  reason?: string;
  requestId?: string;
  selectionMode?: 'ask' | 'best';
  song?: AuroraMusicSong;
  speechSubtitle?: string;
  speechText?: string;
  speechTitle?: string;
  source: 'chat';
}

export interface AuroraMusicControlResult {
  choices?: AuroraMusicChoice[];
  message: string;
  playedTrack?: AuroraMusicSong;
  requestId?: string;
  status: 'choices' | 'error' | 'played';
}

export interface AuroraMusicHistoryItem {
  album?: string;
  artists: string[];
  id: number;
  name: string;
  playedAt: string;
  source: string;
}

export interface AuroraMusicContext {
  account: {
    loggedIn: boolean;
    nickname: string | null;
  } | null;
  localHistory: AuroraMusicHistoryItem[];
  playlists: Array<{
    id: number;
    name: string;
    trackCount: number;
  }>;
}

interface BuildAuroraMusicContextOptions {
  includeLocalHistory?: boolean;
}

export function requestAuroraMusicPlayback(request: AuroraMusicPlayRequest) {
  if (typeof window === 'undefined') {
    return Promise.resolve<AuroraMusicControlResult>({
      message: '音乐播放器还没准备好。',
      status: 'error',
    });
  }

  const requestId = request.requestId || crypto.randomUUID();

  return new Promise<AuroraMusicControlResult>((resolve) => {
    let timeoutId = 0;

    const cleanup = () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener(AURORA_MUSIC_RESULT_EVENT, handleResult);
    };

    const handleResult = (event: Event) => {
      const detail = (event as CustomEvent<AuroraMusicControlResult>).detail;

      if (detail?.requestId !== requestId) {
        return;
      }

      cleanup();
      resolve(detail);
    };

    timeoutId = window.setTimeout(() => {
      cleanup();
      resolve({
        message: '音乐播放器这次没有回上来，哥哥再点一下音乐页我看一眼。',
        requestId,
        status: 'error',
      });
    }, MUSIC_RESULT_TIMEOUT);

    window.addEventListener(AURORA_MUSIC_RESULT_EVENT, handleResult);
    window.dispatchEvent(
      new CustomEvent<AuroraMusicPlayRequest>(AURORA_MUSIC_PLAY_EVENT, {
        detail: {
          ...request,
          requestId,
        },
      }),
    );
  });
}

export function requestAuroraMusicUnlock() {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new CustomEvent(AURORA_MUSIC_UNLOCK_EVENT));
}

export function emitAuroraMusicResult(result: AuroraMusicControlResult) {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<AuroraMusicControlResult>(AURORA_MUSIC_RESULT_EVENT, {
      detail: result,
    }),
  );
}

export function recordAuroraMusicHistory(song: AuroraMusicSong, source: string) {
  if (typeof window === 'undefined' || !song.id) {
    return;
  }

  const nextItem: AuroraMusicHistoryItem = {
    album: song.album?.name || '',
    artists: song.artists.map((artist) => artist.name).filter(Boolean),
    id: song.id,
    name: song.name,
    playedAt: new Date().toISOString(),
    source,
  };
  const dedupedHistory = getAuroraMusicHistory().filter((item) => item.id !== song.id);
  const nextHistory = [nextItem, ...dedupedHistory].slice(0, MUSIC_HISTORY_LIMIT);
  window.localStorage.setItem(MUSIC_HISTORY_KEY, JSON.stringify(nextHistory));
}

export function getAuroraMusicHistory() {
  if (typeof window === 'undefined') {
    return [] as AuroraMusicHistoryItem[];
  }

  try {
    const parsedValue = JSON.parse(window.localStorage.getItem(MUSIC_HISTORY_KEY) || '[]') as unknown;

    if (!Array.isArray(parsedValue)) {
      return [];
    }

    return parsedValue
      .map(normalizeHistoryItem)
      .filter((item): item is NonNullable<ReturnType<typeof normalizeHistoryItem>> => Boolean(item))
      .slice(0, 40);
  } catch {
    return [];
  }
}

export async function buildAuroraMusicContext(options: BuildAuroraMusicContextOptions = {}) {
  const localHistory = options.includeLocalHistory
    ? getAuroraMusicHistory().slice(0, MUSIC_CONTEXT_HISTORY_LIMIT)
    : [];
  const context: AuroraMusicContext = {
    account: null,
    localHistory,
    playlists: [],
  };

  try {
    const status = await fetchJson<{ loggedIn: boolean; profile?: { nickname?: string } | null }>('/api/music/status');
    context.account = {
      loggedIn: Boolean(status.loggedIn),
      nickname: status.profile?.nickname || null,
    };

    if (status.loggedIn) {
      const playlists = await fetchJson<{
        playlists?: Array<{ id: number; name: string; trackCount?: number }>;
      }>(`/api/music/me/playlists?limit=${MUSIC_PLAYLIST_CONTEXT_LIMIT}`);
      context.playlists = (playlists.playlists || [])
        .filter((playlist) => playlist.id && playlist.name)
        .map((playlist) => ({
          id: playlist.id,
          name: playlist.name,
          trackCount: Number(playlist.trackCount ?? 0) || 0,
        }));
    }
  } catch {
    context.account = context.account || {
      loggedIn: false,
      nickname: null,
    };
  }

  return context;
}

function normalizeHistoryItem(value: unknown) {
  if (!value || typeof value !== 'object') {
    return null;
  }

  const item = value as Partial<AuroraMusicHistoryItem>;
  const id = Number(item.id);
  const name = typeof item.name === 'string' ? item.name.trim() : '';

  if (!Number.isFinite(id) || !name) {
    return null;
  }

  return {
    album: typeof item.album === 'string' ? item.album : '',
    artists: Array.isArray(item.artists) ? item.artists.filter((artist): artist is string => typeof artist === 'string') : [],
    id,
    name,
    playedAt: typeof item.playedAt === 'string' ? item.playedAt : '',
    source: typeof item.source === 'string' ? item.source : 'aurora',
  };
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(typeof body?.error === 'string' ? body.error : 'Music request failed');
  }

  return body as T;
}
