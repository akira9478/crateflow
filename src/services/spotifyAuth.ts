import type { SpotifyAuthTokens, TagEnrichProvider } from '../types/music';

const STORAGE_KEYS = {
  CLIENT_ID: 'crateflow_spotify_client_id',
  LASTFM_KEY: 'crateflow_lastfm_api_key',
  AI_PROVIDER: 'crateflow_ai_provider',
  GEMINI_KEY: 'crateflow_gemini_api_key',
  CLAUDE_KEY: 'crateflow_claude_api_key',
  OPENAI_KEY: 'crateflow_openai_api_key',
  TAG_PROVIDER: 'crateflow_tag_provider',
  TOKENS: 'crateflow_spotify_tokens',
  CODE_VERIFIER: 'crateflow_pkce_code_verifier',
  OAUTH_STATE: 'crateflow_pkce_oauth_state',
} as const;

export const SPOTIFY_SCOPES = [
  'user-read-private',
  'user-library-read',
  'playlist-read-private',
  'playlist-read-collaborative',
  'playlist-modify-private',
  'playlist-modify-public',
  'user-top-read',
  'streaming',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');

export const PKCE_CALLBACK_MSG_TYPE = 'CRATEFLOW_SPOTIFY_PKCE_CALLBACK';

export function getSpotifyClientId(): string {
  const stored = localStorage.getItem(STORAGE_KEYS.CLIENT_ID)?.trim();
  if (stored) return stored;
  const envId = (import.meta.env.VITE_SPOTIFY_CLIENT_ID as string | undefined)?.trim();
  return envId || '';
}

export function setSpotifyClientId(clientId: string): void {
  const trimmed = clientId.trim();
  if (trimmed) {
    localStorage.setItem(STORAGE_KEYS.CLIENT_ID, trimmed);
  } else {
    localStorage.removeItem(STORAGE_KEYS.CLIENT_ID);
  }
}

export function getLastFmApiKey(): string {
  const stored = localStorage.getItem(STORAGE_KEYS.LASTFM_KEY)?.trim();
  if (stored) return stored;
  const envKey = (import.meta.env.VITE_LASTFM_API_KEY as string | undefined)?.trim();
  return envKey || '';
}

export function setLastFmApiKey(apiKey: string): void {
  const trimmed = apiKey.trim();
  if (trimmed) {
    localStorage.setItem(STORAGE_KEYS.LASTFM_KEY, trimmed);
  } else {
    localStorage.removeItem(STORAGE_KEYS.LASTFM_KEY);
  }
}

export function getTagEnrichProvider(): TagEnrichProvider {
  const stored = localStorage.getItem(STORAGE_KEYS.TAG_PROVIDER);
  if (stored === 'musicbrainz' || stored === 'lastfm' || stored === 'none') {
    return stored;
  }
  return getLastFmApiKey() ? 'lastfm' : 'musicbrainz';
}

export function setTagEnrichProvider(provider: TagEnrichProvider): void {
  localStorage.setItem(STORAGE_KEYS.TAG_PROVIDER, provider);
}

export type AiProvider = 'gemini' | 'claude' | 'openai';

export function getAiProvider(): AiProvider {
  const stored = localStorage.getItem(STORAGE_KEYS.AI_PROVIDER);
  if (stored === 'gemini' || stored === 'claude' || stored === 'openai') {
    return stored;
  }
  return 'gemini';
}

export function setAiProvider(provider: AiProvider): void {
  localStorage.setItem(STORAGE_KEYS.AI_PROVIDER, provider);
}

export function getAiApiKey(provider: AiProvider): string {
  const keyName =
    provider === 'claude'
      ? STORAGE_KEYS.CLAUDE_KEY
      : provider === 'openai'
        ? STORAGE_KEYS.OPENAI_KEY
        : STORAGE_KEYS.GEMINI_KEY;
  return localStorage.getItem(keyName)?.trim() || '';
}

export function setAiApiKey(provider: AiProvider, apiKey: string): void {
  const keyName =
    provider === 'claude'
      ? STORAGE_KEYS.CLAUDE_KEY
      : provider === 'openai'
        ? STORAGE_KEYS.OPENAI_KEY
        : STORAGE_KEYS.GEMINI_KEY;
  const trimmed = apiKey.trim();
  if (trimmed) {
    localStorage.setItem(keyName, trimmed);
  } else {
    localStorage.removeItem(keyName);
  }
}

export function getGeminiApiKey(): string {
  return getAiApiKey('gemini');
}

export function setGeminiApiKey(apiKey: string): void {
  setAiApiKey('gemini', apiKey);
}

/**
 * Computes exact Redirect URI for static SPA (works on localhost, GitHub Pages, Vercel, Netlify).
 */
export function getRedirectUri(): string {
  const { origin, pathname } = window.location;
  const normalizedPath = pathname.replace(/\/index\.html$/, '/');
  return `${origin}${normalizedPath}`;
}

export function getStoredTokens(): SpotifyAuthTokens | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TOKENS);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SpotifyAuthTokens>;
    if (typeof parsed.accessToken === 'string' && typeof parsed.expiresAt === 'number') {
      return {
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken ?? '',
        expiresAt: parsed.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveTokens(tokens: SpotifyAuthTokens): void {
  localStorage.setItem(STORAGE_KEYS.TOKENS, JSON.stringify(tokens));
}

export function clearSpotifyAuth(): void {
  localStorage.removeItem(STORAGE_KEYS.TOKENS);
  localStorage.removeItem(STORAGE_KEYS.CODE_VERIFIER);
  localStorage.removeItem(STORAGE_KEYS.OAUTH_STATE);
}

// --- PKCE Cryptographic Helpers ---

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomString(byteLength = 64): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return base64UrlEncode(bytes);
}

async function generateCodeChallenge(verifier: string): Promise<string> {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Builds the Spotify PKCE authorization URL and persists verifier/state in localStorage.
 */
export async function buildSpotifyAuthorizeUrl(clientId: string): Promise<string> {
  const verifier = generateRandomString(64);
  const state = generateRandomString(24);
  const challenge = await generateCodeChallenge(verifier);

  localStorage.setItem(STORAGE_KEYS.CODE_VERIFIER, verifier);
  localStorage.setItem(STORAGE_KEYS.OAUTH_STATE, state);

  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    scope: SPOTIFY_SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    show_dialog: 'true',
  });

  return `https://accounts.spotify.com/authorize?${params.toString()}`;
}

/**
 * Initiates PKCE Login. Uses popup first (iframe-safe), falling back to full-page redirect if popup is blocked.
 */
export async function startSpotifyPkceLogin(
  clientId: string,
  preferRedirect = false
): Promise<{ mode: 'popup' | 'redirect' }> {
  const trimmedId = clientId.trim();
  if (!trimmedId) {
    throw new Error('請先填入 Spotify Client ID');
  }
  setSpotifyClientId(trimmedId);
  const authUrl = await buildSpotifyAuthorizeUrl(trimmedId);

  const isStandalonePwa =
    (window.navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches;

  if (preferRedirect || isStandalonePwa) {
    window.location.href = authUrl;
    return { mode: 'redirect' };
  }

  const width = 520;
  const height = 680;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

  const popup = window.open(
    authUrl,
    'crateflow_spotify_pkce',
    `width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`
  );

  if (!popup) {
    // Fallback to top-level redirect for standalone static deployments when popups are blocked
    window.location.href = authUrl;
    return { mode: 'redirect' };
  }

  return { mode: 'popup' };
}

/**
 * Exchanges authorization code + stored PKCE code_verifier for Spotify tokens.
 */
export async function exchangeCodeForTokens(
  code: string,
  returnedState?: string | null
): Promise<SpotifyAuthTokens> {
  const clientId = getSpotifyClientId();
  const codeVerifier = localStorage.getItem(STORAGE_KEYS.CODE_VERIFIER);
  const expectedState = localStorage.getItem(STORAGE_KEYS.OAUTH_STATE);

  if (!clientId) {
    throw new Error('找不到 Spotify Client ID，請重新於設定中輸入');
  }
  if (!codeVerifier) {
    throw new Error('PKCE 驗證碼已遺失或過期，請重新登入');
  }
  if (expectedState && returnedState && expectedState !== returnedState) {
    throw new Error('OAuth state 驗證不符，已中止登入以確保安全');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: getRedirectUri(),
    code_verifier: codeVerifier,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.error || 'Spotify Token 換發失敗');
  }

  const tokens: SpotifyAuthTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || '',
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };

  saveTokens(tokens);
  localStorage.removeItem(STORAGE_KEYS.CODE_VERIFIER);
  localStorage.removeItem(STORAGE_KEYS.OAUTH_STATE);
  return tokens;
}

/**
 * Refreshes an expired access token using the stored PKCE refresh token (no Client Secret needed).
 */
export async function refreshSpotifyToken(): Promise<SpotifyAuthTokens> {
  const existing = getStoredTokens();
  const clientId = getSpotifyClientId();

  if (!existing?.refreshToken || !clientId) {
    clearSpotifyAuth();
    throw new Error('登入憑證已過期，請重新登入 Spotify');
  }

  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'refresh_token',
    refresh_token: existing.refreshToken,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  const data = await res.json();
  if (!res.ok) {
    clearSpotifyAuth();
    throw new Error(data.error_description || 'Refresh Token 換發失敗，請重新登入');
  }

  const updated: SpotifyAuthTokens = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || existing.refreshToken,
    expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
  };

  saveTokens(updated);
  return updated;
}

let inFlightRefresh: Promise<SpotifyAuthTokens> | null = null;

/**
 * Returns a guaranteed fresh access token, automatically refreshing if < 60s from expiry.
 */
export async function getValidAccessToken(): Promise<string> {
  const tokens = getStoredTokens();
  if (!tokens) {
    throw new Error('尚未登入 Spotify');
  }

  // Still valid with 60-second safety margin
  if (Date.now() < tokens.expiresAt - 60_000) {
    return tokens.accessToken;
  }

  if (!inFlightRefresh) {
    inFlightRefresh = refreshSpotifyToken().finally(() => {
      inFlightRefresh = null;
    });
  }

  const refreshed = await inFlightRefresh;
  return refreshed.accessToken;
}

/**
 * Handles Spotify OAuth callback query parameters (?code=...&state=...) on page load.
 * If running inside a popup, forwards the code to window.opener via postMessage and closes.
 */
export async function handleOAuthCallbackIfPresent(): Promise<{
  handled: boolean;
  isPopupRelay?: boolean;
  tokens?: SpotifyAuthTokens;
  error?: string;
}> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const state = params.get('state');
  const error = params.get('error');

  if (!code && !error) {
    return { handled: false };
  }

  // If this window was opened as an OAuth popup, relay back to opener & close
  if (window.opener && window.opener !== window) {
    try {
      window.opener.postMessage(
        {
          type: PKCE_CALLBACK_MSG_TYPE,
          code,
          state,
          error,
        },
        window.location.origin
      );
      window.close();
      return { handled: true, isPopupRelay: true };
    } catch {
      // Fall through to direct exchange if opener is unreachable
    }
  }

  // Clean query params from browser URL immediately
  const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash}`;
  window.history.replaceState({}, document.title, cleanUrl);

  if (error) {
    return { handled: true, error: `Spotify 授權已取消或失敗 (${error})` };
  }

  if (code) {
    try {
      const tokens = await exchangeCodeForTokens(code, state);
      return { handled: true, tokens };
    } catch (err) {
      return {
        handled: true,
        error: err instanceof Error ? err.message : 'Spotify 授權驗證失敗',
      };
    }
  }

  return { handled: false };
}
