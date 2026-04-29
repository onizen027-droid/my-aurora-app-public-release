import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const require = createRequire(import.meta.url);
const DEFAULT_SEARCH_LIMIT = 18;
const MAX_SEARCH_LIMIT = 50;
const DEFAULT_TRACK_LIMIT = 60;
const MAX_TRACK_LIMIT = 200;
const VALID_SEARCH_TYPES = new Set(['1', '1000', 'all']);
const VALID_LEVELS = new Set([
  'standard',
  'higher',
  'exhigh',
  'lossless',
  'hires',
  'jyeffect',
  'sky',
  'jymaster',
]);
const QR_LOGIN_STATUS_CODES = new Set([800, 801, 802, 803]);
const SESSION_FILE = new URL('../.netease-music-session.json', import.meta.url);
const BROWSER_SESSION_COOKIE = 'aurora_netease_session';
const BROWSER_SESSION_CHUNK_PREFIX = `${BROWSER_SESSION_COOKIE}_`;
const BROWSER_SESSION_CHUNK_COUNT_COOKIE = `${BROWSER_SESSION_COOKIE}_count`;
const BROWSER_SESSION_CHUNK_SIZE = 3000;
const BROWSER_SESSION_MAX_CHUNKS = 12;
const BROWSER_SESSION_MAX_AGE = 60 * 60 * 24 * 60;
const NETEASE_RETRY_ATTEMPTS = 3;
const NETEASE_RETRY_BASE_DELAY = 360;
const TRANSIENT_NETEASE_ERROR_PATTERN =
  /socket disconnected|secure TLS|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|fetch failed|network|timeout|temporarily unavailable/i;

let neteaseApi = null;
let sessionCookie = loadStoredSessionCookie();
let sessionSource = sessionCookie ? 'stored' : 'none';
let sessionProfile = null;

export async function handleNeteaseMusicRequest({ env = process.env, request, requestUrl, response, sendJson }) {
  ensureSessionCookie(env, request);

  const route = requestUrl.pathname.replace(/^\/api\/music/, '') || '/';

  try {
    if (route === '/status') {
      await handleStatus(requestUrl, response, sendJson);
      return;
    }

    if (route === '/login/qr-key') {
      const body = await callNetease('login_qr_key', {
        noCookie: true,
        timestamp: Date.now(),
      });
      sendJson(response, 200, {
        key: body?.data?.unikey ?? body?.unikey ?? null,
      });
      return;
    }

    if (route === '/login/qr-create') {
      const key = requireParam(requestUrl, 'key');
      const body = await callNetease('login_qr_create', {
        key,
        noCookie: true,
        qrimg: true,
        timestamp: Date.now(),
      });
      sendJson(response, 200, {
        qrimg: body?.data?.qrimg ?? null,
        qrurl: body?.data?.qrurl ?? null,
      });
      return;
    }

    if (route === '/login/qr-check') {
      const key = requireParam(requestUrl, 'key');
      const result = await callNeteaseResult(
        'login_qr_check',
        {
          key,
          noCookie: true,
          timestamp: Date.now(),
        },
        { allowedCodes: QR_LOGIN_STATUS_CODES },
      );
      const body = result.body;
      const responseCookie = extractCookie(result);
      const statusCode = Number(body?.code ?? 0);

      if (statusCode === 803 && responseCookie) {
        sessionCookie = responseCookie;
        sessionSource = 'browser';
        sessionProfile = null;
        persistSessionCookie(sessionCookie);
        setBrowserSessionCookie(response, requestUrl, sessionCookie);
      }

      sendJson(response, 200, {
        code: statusCode || null,
        loggedIn: statusCode === 803 && Boolean(sessionCookie),
        message: body?.message || body?.msg || '',
      });
      return;
    }

    if (route === '/search') {
      await handleSearch(requestUrl, response, sendJson);
      return;
    }

    if (route === '/playlist') {
      await handlePlaylistDetail(requestUrl, response, sendJson);
      return;
    }

    if (route === '/playlist/tracks') {
      await handlePlaylistTracks(requestUrl, response, sendJson);
      return;
    }

    if (route === '/me/playlists') {
      await handleUserPlaylists(requestUrl, response, sendJson);
      return;
    }

    if (route === '/me/liked') {
      await handleLikedSongs(requestUrl, response, sendJson);
      return;
    }

    if (route === '/song/url') {
      await handleSongUrl(requestUrl, response, sendJson);
      return;
    }

    if (route === '/audio') {
      await handleAudioProxy(request, requestUrl, response);
      return;
    }

    if (route === '/lyric') {
      await handleLyric(requestUrl, response, sendJson);
      return;
    }

    if (route === '/recommend/daily') {
      await handleDailyRecommendations(response, sendJson);
      return;
    }

    sendJson(response, 404, { error: 'Unknown music route.' });
  } catch (error) {
    if (response.headersSent) {
      response.destroy(error);
      return;
    }

    const statusCode = error?.statusCode || 500;
    sendJson(response, statusCode, {
      error: getPublicErrorMessage(error),
    });
  }
}

async function handleStatus(requestUrl, response, sendJson) {
  if (!sessionCookie) {
    sendJson(response, 200, {
      loggedIn: false,
      profile: null,
      source: 'none',
    });
    return;
  }

  try {
    const body = await callNetease('login_status', {
      cookie: sessionCookie,
      timestamp: Date.now(),
    });
    sessionProfile = body?.data?.profile ?? body?.profile ?? sessionProfile;
  } catch (error) {
    if (looksLikeAuthFailure(error)) {
      clearPersistedSession();
      clearBrowserSessionCookie(response, requestUrl);
      sendJson(response, 200, {
        loggedIn: false,
        profile: null,
        source: 'none',
      });
      return;
    }

    // A freshly confirmed QR cookie can be valid even if profile hydration fails once.
  }

  sendJson(response, 200, {
    loggedIn: Boolean(sessionCookie),
    profile: sessionProfile ? normalizeProfile(sessionProfile) : null,
    source: sessionCookie ? sessionSource : 'none',
  });
}

async function handleSearch(requestUrl, response, sendJson) {
  const keywords = requireParam(requestUrl, 'keywords');
  const type = normalizeSearchType(requestUrl.searchParams.get('type'));
  const limit = normalizePositiveInteger(requestUrl.searchParams.get('limit'), DEFAULT_SEARCH_LIMIT, MAX_SEARCH_LIMIT);
  const offset = normalizePositiveInteger(requestUrl.searchParams.get('offset'), 0, 1000);

  if (type === 'all') {
    const [songBody, playlistBody] = await Promise.all([
      callNetease('cloudsearch', withSessionCookie({
        keywords,
        limit,
        offset,
        type: '1',
      })),
      callNetease('cloudsearch', withSessionCookie({
        keywords,
        limit: Math.min(limit, 12),
        offset,
        type: '1000',
      })),
    ]);
    const songResult = songBody?.result ?? {};
    const playlistResult = playlistBody?.result ?? {};

    sendJson(response, 200, {
      count: Number(songResult.songCount ?? 0) + Number(playlistResult.playlistCount ?? 0),
      hasMore: Boolean(songResult.hasMore || playlistResult.hasMore),
      playlists: Array.isArray(playlistResult.playlists) ? playlistResult.playlists.map(normalizePlaylist) : [],
      songs: Array.isArray(songResult.songs) ? songResult.songs.map(normalizeSong) : [],
      type,
    });
    return;
  }

  const body = await callNetease('cloudsearch', withSessionCookie({
    keywords,
    limit,
    offset,
    type,
  }));
  const result = body?.result ?? {};

  sendJson(response, 200, {
    count: result.songCount ?? result.playlistCount ?? 0,
    hasMore: Boolean(result.hasMore),
    playlists: Array.isArray(result.playlists) ? result.playlists.map(normalizePlaylist) : [],
    songs: Array.isArray(result.songs) ? result.songs.map(normalizeSong) : [],
    type,
  });
}

async function handlePlaylistDetail(requestUrl, response, sendJson) {
  const id = requireNumericParam(requestUrl, 'id');
  const body = await callNetease('playlist_detail', withSessionCookie({
    id,
    timestamp: Date.now(),
  }));
  const playlist = body?.playlist ?? null;

  sendJson(response, 200, {
    playlist: playlist ? normalizePlaylist(playlist) : null,
    trackIds: Array.isArray(playlist?.trackIds) ? playlist.trackIds.map((track) => track.id).filter(Boolean) : [],
    tracks: Array.isArray(playlist?.tracks) ? playlist.tracks.map(normalizeSong) : [],
  });
}

async function handlePlaylistTracks(requestUrl, response, sendJson) {
  const id = requireNumericParam(requestUrl, 'id');
  const limit = normalizePositiveInteger(requestUrl.searchParams.get('limit'), DEFAULT_TRACK_LIMIT, MAX_TRACK_LIMIT);
  const offset = normalizePositiveInteger(requestUrl.searchParams.get('offset'), 0, 10000);
  const body = await callNetease('playlist_track_all', withSessionCookie({
    id,
    limit,
    offset,
  }));

  sendJson(response, 200, {
    songs: Array.isArray(body?.songs) ? body.songs.map(normalizeSong) : [],
  });
}

async function handleUserPlaylists(requestUrl, response, sendJson) {
  const profile = await getCurrentUserProfile();
  const limit = normalizePositiveInteger(requestUrl.searchParams.get('limit'), 30, 100);
  const offset = normalizePositiveInteger(requestUrl.searchParams.get('offset'), 0, 1000);
  const body = await callNetease('user_playlist', withSessionCookie({
    limit,
    offset,
    timestamp: Date.now(),
    uid: profile.userId,
  }));

  sendJson(response, 200, {
    playlists: Array.isArray(body?.playlist) ? body.playlist.map(normalizePlaylist) : [],
    profile: normalizeProfile(profile),
  });
}

async function handleLikedSongs(requestUrl, response, sendJson) {
  const profile = await getCurrentUserProfile();
  const limit = normalizePositiveInteger(requestUrl.searchParams.get('limit'), DEFAULT_TRACK_LIMIT, MAX_TRACK_LIMIT);
  const offset = normalizePositiveInteger(requestUrl.searchParams.get('offset'), 0, 10000);
  const body = await callNetease('likelist', withSessionCookie({
    timestamp: Date.now(),
    uid: profile.userId,
  }));
  const ids = Array.isArray(body?.ids) ? body.ids.filter(Boolean) : [];
  const pagedIds = ids.slice(offset, offset + limit);

  if (pagedIds.length === 0) {
    sendJson(response, 200, {
      count: ids.length,
      songs: [],
    });
    return;
  }

  const detailBody = await callNetease('song_detail', withSessionCookie({
    ids: pagedIds.join(','),
    timestamp: Date.now(),
  }));

  sendJson(response, 200, {
    count: ids.length,
    songs: Array.isArray(detailBody?.songs) ? detailBody.songs.map(normalizeSong) : [],
  });
}

async function handleSongUrl(requestUrl, response, sendJson) {
  const id = requireNumericParam(requestUrl, 'id');
  const level = normalizeLevel(requestUrl.searchParams.get('level'));
  sendJson(response, 200, await resolveSongUrl(id, level));
}

async function handleAudioProxy(request, requestUrl, response) {
  const id = requireNumericParam(requestUrl, 'id');
  const level = normalizeLevel(requestUrl.searchParams.get('level'));
  const songUrl = await resolveSongUrl(id, level);
  const rangeHeader = request.headers.range;
  const requestHeaders = {
    Referer: 'https://music.163.com/',
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
  };

  if (rangeHeader) {
    requestHeaders.Range = rangeHeader;
  }

  const audioResponse = await fetch(songUrl.url, {
    headers: requestHeaders,
  });

  if (!audioResponse.ok || !audioResponse.body) {
    throw createHttpError(audioResponse.status || 502, 'Unable to stream this song right now.');
  }

  const responseHeaders = {
    'Accept-Ranges': audioResponse.headers.get('accept-ranges') || 'bytes',
    'Cache-Control': 'no-store',
    'Content-Type': audioResponse.headers.get('content-type') || 'audio/mpeg',
  };
  const contentLength = audioResponse.headers.get('content-length');
  const contentRange = audioResponse.headers.get('content-range');

  if (contentLength) {
    responseHeaders['Content-Length'] = contentLength;
  }

  if (contentRange) {
    responseHeaders['Content-Range'] = contentRange;
  }

  response.writeHead(audioResponse.status, responseHeaders);

  await pipeline(Readable.fromWeb(audioResponse.body), response);
}

async function resolveSongUrl(id, level) {
  const body = await callNetease('song_url_v1', withSessionCookie({
    id,
    level,
    timestamp: Date.now(),
  }));
  let firstItem = Array.isArray(body?.data) ? body.data[0] : null;

  if (!firstItem?.url) {
    const fallbackBody = await callNetease('song_url', withSessionCookie({
      br: 320000,
      id,
      timestamp: Date.now(),
    }));
    firstItem = Array.isArray(fallbackBody?.data) ? fallbackBody.data[0] : firstItem;
  }

  const outerUrl = `https://music.163.com/song/media/outer/url?id=${id}.mp3`;
  const playableUrl = firstItem?.url || outerUrl;

  return {
    br: firstItem?.br ?? null,
    code: firstItem?.code ?? body?.code ?? null,
    fee: firstItem?.fee ?? null,
    freeTrialInfo: firstItem?.freeTrialInfo ?? null,
    id,
    isFallbackUrl: !firstItem?.url,
    level,
    time: firstItem?.time ?? null,
    type: firstItem?.type ?? null,
    url: playableUrl,
  };
}

async function handleLyric(requestUrl, response, sendJson) {
  const id = requireNumericParam(requestUrl, 'id');
  const body = await callNetease('lyric', withSessionCookie({
    id,
    timestamp: Date.now(),
  }));

  sendJson(response, 200, {
    lyric: body?.lrc?.lyric ?? '',
    translatedLyric: body?.tlyric?.lyric ?? '',
  });
}

async function handleDailyRecommendations(response, sendJson) {
  requireLoggedIn();

  const [songBody, playlistBody] = await Promise.all([
    callNetease('recommend_songs', withSessionCookie({
      timestamp: Date.now(),
    })),
    callNetease('recommend_resource', withSessionCookie({
      timestamp: Date.now(),
    })),
  ]);

  const dailySongs = Array.isArray(songBody?.data?.dailySongs)
    ? songBody.data.dailySongs
    : Array.isArray(songBody?.recommend)
      ? songBody.recommend
      : Array.isArray(songBody?.dailySongs)
        ? songBody.dailySongs
        : [];
  const recommendedPlaylists = Array.isArray(playlistBody?.recommend)
    ? playlistBody.recommend
    : Array.isArray(playlistBody?.data?.recommend)
      ? playlistBody.data.recommend
      : [];

  sendJson(response, 200, {
    playlists: recommendedPlaylists.map(normalizePlaylist),
    songs: dailySongs.map(normalizeSong),
  });
}

async function callNetease(methodName, params = {}) {
  const result = await callNeteaseResult(methodName, params);
  return result.body;
}

async function callNeteaseResult(methodName, params = {}, options = {}) {
  const api = getNeteaseApi();
  const method = api[methodName];

  if (typeof method !== 'function') {
    throw createHttpError(500, `Music API method is unavailable: ${methodName}`);
  }

  let lastError = null;

  for (let attempt = 0; attempt < NETEASE_RETRY_ATTEMPTS; attempt += 1) {
    try {
      const result = await method(params);
      const body = result?.body ?? result;

      const code = Number(body?.code ?? 0);

      if (code >= 400 && !options.allowedCodes?.has(code)) {
        const error = createHttpError(502, body.message || body.msg || 'Netease music request failed.');
        lastError = error;

        if (shouldRetryNeteaseFailure(error, code) && attempt < NETEASE_RETRY_ATTEMPTS - 1) {
          await delayNeteaseRetry(attempt);
          continue;
        }

        throw error;
      }

      return {
        body,
        cookie: result?.cookie ?? [],
        status: result?.status ?? body?.code ?? 200,
      };
    } catch (error) {
      const normalizedError = normalizeNeteaseError(error);
      lastError = normalizedError;

      if (shouldRetryNeteaseFailure(normalizedError) && attempt < NETEASE_RETRY_ATTEMPTS - 1) {
        await delayNeteaseRetry(attempt);
        continue;
      }

      throw normalizedError;
    }
  }

  throw lastError || createHttpError(502, 'Netease music request failed.');
}

function getNeteaseApi() {
  if (neteaseApi) {
    return neteaseApi;
  }

  try {
    neteaseApi = require('NeteaseCloudMusicApi');
    return neteaseApi;
  } catch (error) {
    throw createHttpError(
      500,
      'NeteaseCloudMusicApi is not installed. Run npm install before using music features.',
    );
  }
}

function normalizeSong(song) {
  const artists = song.ar ?? song.artists ?? [];
  const album = song.al ?? song.album ?? {};

  return {
    album: {
      id: album.id ?? null,
      name: album.name ?? '',
      picUrl: album.picUrl ?? '',
    },
    alias: Array.isArray(song.alia) ? song.alia : Array.isArray(song.alias) ? song.alias : [],
    artists: Array.isArray(artists)
      ? artists.map((artist) => ({
          id: artist.id ?? null,
          name: artist.name ?? '',
        }))
      : [],
    duration: Number(song.dt ?? song.duration ?? 0) || 0,
    id: song.id,
    name: song.name ?? '',
  };
}

function normalizePlaylist(playlist) {
  return {
    coverImgUrl: playlist.coverImgUrl ?? '',
    creator: playlist.creator
      ? {
          avatarUrl: playlist.creator.avatarUrl ?? '',
          nickname: playlist.creator.nickname ?? '',
          userId: playlist.creator.userId ?? null,
        }
      : null,
    description: playlist.description ?? '',
    id: playlist.id,
    name: playlist.name ?? '',
    playCount: Number(playlist.playCount ?? 0) || 0,
    trackCount: Number(playlist.trackCount ?? 0) || 0,
  };
}

function normalizeProfile(profile) {
  return {
    avatarUrl: profile.avatarUrl ?? '',
    nickname: profile.nickname ?? '',
    userId: profile.userId ?? null,
  };
}

function withSessionCookie(params) {
  return sessionCookie ? { ...params, cookie: sessionCookie } : params;
}

async function getCurrentUserProfile() {
  requireLoggedIn();

  if (sessionProfile?.userId) {
    return sessionProfile;
  }

  const body = await callNetease('login_status', {
    cookie: sessionCookie,
    timestamp: Date.now(),
  });
  sessionProfile = body?.data?.profile ?? body?.profile ?? sessionProfile;

  if (!sessionProfile?.userId) {
    throw createHttpError(401, 'Please sign in to load your music library.');
  }

  return sessionProfile;
}

function requireLoggedIn() {
  if (!sessionCookie) {
    throw createHttpError(401, 'Please sign in to load daily recommendations.');
  }
}

function requireParam(requestUrl, key) {
  const value = requestUrl.searchParams.get(key)?.trim();

  if (!value) {
    throw createHttpError(400, `Missing required parameter: ${key}`);
  }

  return value;
}

function requireNumericParam(requestUrl, key) {
  const value = requireParam(requestUrl, key);

  if (!/^\d+$/.test(value)) {
    throw createHttpError(400, `Invalid numeric parameter: ${key}`);
  }

  return value;
}

function normalizeSearchType(value) {
  return VALID_SEARCH_TYPES.has(value ?? '') ? value : 'all';
}

function normalizeLevel(value) {
  return VALID_LEVELS.has(value ?? '') ? value : 'standard';
}

function normalizePositiveInteger(value, fallbackValue, maxValue) {
  const numberValue = Number(value);

  if (!Number.isFinite(numberValue) || numberValue < 0) {
    return fallbackValue;
  }

  return Math.min(Math.floor(numberValue), maxValue);
}

function normalizeCookie(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function ensureSessionCookie(env, request) {
  const browserCookie = readBrowserSessionCookie(request);
  const envCookie = normalizeCookie(env?.NETEASE_COOKIE) || normalizeCookie(process.env.NETEASE_COOKIE);
  const storedCookie = loadStoredSessionCookie();
  const nextCookie = browserCookie || envCookie || storedCookie;
  const nextSource = browserCookie ? 'browser' : envCookie ? 'env' : storedCookie ? 'stored' : 'none';

  if (!nextCookie) {
    if (sessionCookie) {
      sessionCookie = '';
      sessionSource = 'none';
      sessionProfile = null;
    }
    return;
  }

  if (sessionCookie !== nextCookie || sessionSource !== nextSource) {
    sessionCookie = nextCookie;
    sessionSource = nextSource;
    sessionProfile = null;
  }
}

function loadStoredSessionCookie() {
  try {
    if (!existsSync(SESSION_FILE)) {
      return '';
    }

    const rawValue = JSON.parse(readFileSync(SESSION_FILE, 'utf8'));
    return normalizeCookie(rawValue?.cookie);
  } catch {
    return '';
  }
}

function persistSessionCookie(cookie) {
  const normalizedCookie = normalizeCookie(cookie);

  try {
    writeFileSync(SESSION_FILE, JSON.stringify({ cookie: normalizedCookie }, null, 2), 'utf8');
  } catch {
    // Best effort only. The in-memory cookie can still keep the session alive.
  }
}

function clearPersistedSession() {
  sessionCookie = '';
  sessionSource = 'none';
  sessionProfile = null;
  persistSessionCookie('');
}

function readBrowserSessionCookie(request) {
  const rawCookieHeader =
    typeof request?.headers?.get === 'function'
      ? request.headers.get('cookie')
      : typeof request?.headers?.cookie === 'string'
        ? request.headers.cookie
        : '';

  if (!rawCookieHeader) {
    return '';
  }

  const cookies = parseCookieHeader(rawCookieHeader);
  const chunkCount = Number(cookies.get(BROWSER_SESSION_CHUNK_COUNT_COOKIE));
  const encodedCookie =
    Number.isInteger(chunkCount) && chunkCount > 0 && chunkCount <= BROWSER_SESSION_MAX_CHUNKS
      ? Array.from({ length: chunkCount }, (_, index) => cookies.get(`${BROWSER_SESSION_CHUNK_PREFIX}${index}`) || '').join('')
      : cookies.get(BROWSER_SESSION_COOKIE) || '';

  if (!encodedCookie) {
    return '';
  }

  try {
    return decodeBrowserSessionValue(encodedCookie);
  } catch {
    return '';
  }
}

function setBrowserSessionCookie(response, requestUrl, cookie) {
  const normalizedCookie = normalizeCookie(cookie);

  if (!normalizedCookie) {
    return;
  }

  setResponseCookieHeader(response, buildBrowserSessionCookies(requestUrl, normalizedCookie));
}

function clearBrowserSessionCookie(response, requestUrl) {
  setResponseCookieHeader(response, buildClearBrowserSessionCookies(requestUrl));
}

function buildBrowserSessionCookies(requestUrl, cookie) {
  const encodedCookie = encodeBrowserSessionValue(cookie);
  const chunks = encodedCookie.match(new RegExp(`.{1,${BROWSER_SESSION_CHUNK_SIZE}}`, 'g')) || [];

  if (chunks.length > BROWSER_SESSION_MAX_CHUNKS) {
    throw createHttpError(500, 'Netease login cookie is too large to persist in this browser.');
  }

  const cookieAttributes = buildCookieAttributes(requestUrl, BROWSER_SESSION_MAX_AGE);
  const clearAttributes = buildCookieAttributes(requestUrl, 0);

  return [
    `${BROWSER_SESSION_COOKIE}=; ${clearAttributes}`,
    `${BROWSER_SESSION_CHUNK_COUNT_COOKIE}=${chunks.length}; ${cookieAttributes}`,
    ...chunks.map((chunk, index) => `${BROWSER_SESSION_CHUNK_PREFIX}${index}=${chunk}; ${cookieAttributes}`),
    ...Array.from({ length: BROWSER_SESSION_MAX_CHUNKS - chunks.length }, (_, index) => {
      const chunkIndex = chunks.length + index;
      return `${BROWSER_SESSION_CHUNK_PREFIX}${chunkIndex}=; ${clearAttributes}`;
    }),
  ];
}

function buildClearBrowserSessionCookies(requestUrl) {
  const clearAttributes = buildCookieAttributes(requestUrl, 0);

  return [
    `${BROWSER_SESSION_COOKIE}=; ${clearAttributes}`,
    `${BROWSER_SESSION_CHUNK_COUNT_COOKIE}=; ${clearAttributes}`,
    ...Array.from(
      { length: BROWSER_SESSION_MAX_CHUNKS },
      (_, index) => `${BROWSER_SESSION_CHUNK_PREFIX}${index}=; ${clearAttributes}`,
    ),
  ];
}

function buildCookieAttributes(requestUrl, maxAge) {
  return `Path=/; Max-Age=${maxAge}; SameSite=Lax; HttpOnly${isSecureRequest(requestUrl) ? '; Secure' : ''}`;
}

function encodeBrowserSessionValue(cookie) {
  return encodeURIComponent(Buffer.from(cookie, 'utf8').toString('base64url'));
}

function decodeBrowserSessionValue(encodedCookie) {
  return Buffer.from(decodeURIComponent(encodedCookie), 'base64url').toString('utf8').trim();
}

function parseCookieHeader(rawCookieHeader) {
  const cookies = new Map();

  rawCookieHeader.split(';').forEach((rawCookie) => {
    const cookie = rawCookie.trim();
    const separatorIndex = cookie.indexOf('=');

    if (separatorIndex <= 0) {
      return;
    }

    cookies.set(cookie.slice(0, separatorIndex), cookie.slice(separatorIndex + 1));
  });

  return cookies;
}

function setResponseCookieHeader(response, cookieValue) {
  const cookieValues = Array.isArray(cookieValue) ? cookieValue : [cookieValue];
  const existingValue = typeof response.getHeader === 'function' ? response.getHeader('Set-Cookie') : undefined;
  const nextValue = Array.isArray(existingValue)
    ? [...existingValue, ...cookieValues]
    : existingValue
      ? [String(existingValue), ...cookieValues]
      : cookieValues;

  if (typeof response.setHeader === 'function') {
    response.setHeader('Set-Cookie', nextValue);
  }
}

function isSecureRequest(requestUrl) {
  return requestUrl.protocol === 'https:' || process.env.VERCEL === '1';
}

function extractCookie(result) {
  const bodyCookie = normalizeCookie(result?.body?.cookie);

  if (bodyCookie) {
    return bodyCookie;
  }

  if (Array.isArray(result?.cookie) && result.cookie.length > 0) {
    return result.cookie.join(';');
  }

  return '';
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function normalizeNeteaseError(error) {
  if (error instanceof Error) {
    return error;
  }

  const message = extractErrorMessage(error) || 'Netease music request failed.';
  const statusCode = extractErrorStatusCode(error) || 502;
  return createHttpError(statusCode, message);
}

function shouldRetryNeteaseFailure(error, code = null) {
  const statusCode = Number(code ?? extractErrorStatusCode(error) ?? 0);
  const message = extractErrorMessage(error);

  return statusCode >= 500 || TRANSIENT_NETEASE_ERROR_PATTERN.test(message);
}

function delayNeteaseRetry(attempt) {
  return new Promise((resolve) => {
    setTimeout(resolve, NETEASE_RETRY_BASE_DELAY * (attempt + 1));
  });
}

function extractErrorMessage(error) {
  if (!error) {
    return '';
  }

  if (typeof error === 'string') {
    return error;
  }

  if (error instanceof Error) {
    return error.message || '';
  }

  if (typeof error !== 'object') {
    return '';
  }

  const candidates = [
    error.message,
    error.msg,
    error.error,
    error.body?.message,
    error.body?.msg,
    error.body?.error,
    error.cause?.message,
    error.cause?.msg,
  ];

  return candidates.find((value) => typeof value === 'string' && value.trim())?.trim() || '';
}

function extractErrorStatusCode(error) {
  if (!error || typeof error !== 'object') {
    return null;
  }

  const candidates = [error.statusCode, error.status, error.body?.code, error.body?.status];
  const statusCode = candidates.map(Number).find((value) => Number.isFinite(value) && value >= 400);

  return statusCode ?? null;
}

function getPublicErrorMessage(error) {
  const message = extractErrorMessage(error);

  return message || 'Music service is temporarily unavailable.';
}

function looksLikeAuthFailure(error) {
  if (!(error instanceof Error) || !error.message) {
    return false;
  }

  return /login|sign in|登录|请先登录|需要登录/i.test(error.message);
}
