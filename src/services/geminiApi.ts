import type { CultureCategory, MoodCategory, TrackMaster } from '../types/music';
import type { AiProvider } from './spotifyAuth';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const CLAUDE_API_BASE = 'https://api.anthropic.com/v1';
const OPENAI_API_BASE = 'https://api.openai.com/v1';

export const DEFAULT_MODELS_BY_PROVIDER: Record<AiProvider, string[]> = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.5-flash'],
  claude: ['claude-haiku-4-5', 'claude-sonnet-4-6'],
  openai: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4.1', 'gpt-4o'],
};

export const DEFAULT_GEMINI_MODELS = DEFAULT_MODELS_BY_PROVIDER.gemini;

function modelStorageKey(provider: AiProvider): string {
  return provider === 'gemini' ? 'crateflow_gemini_model' : `crateflow_${provider}_model`;
}

export function getSelectedAiModel(provider: AiProvider): string {
  return localStorage.getItem(modelStorageKey(provider))?.trim() || 'auto';
}

export function setSelectedAiModel(provider: AiProvider, model: string): void {
  localStorage.setItem(modelStorageKey(provider), model.trim() || 'auto');
}

/**
 * Fetches available chat/generation models for the chosen provider using the user's API key.
 */
export async function listAvailableAiModels(
  provider: AiProvider,
  apiKey: string
): Promise<string[]> {
  const key = apiKey.trim();
  const defaults = DEFAULT_MODELS_BY_PROVIDER[provider];
  if (!key) return defaults;

  if (provider === 'gemini') {
    const res = await fetch(`${GEMINI_API_BASE}?key=${encodeURIComponent(key)}`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`無法取得 Gemini 模型清單 (${res.status})`);
    const data = await res.json();
    const models: string[] = (Array.isArray(data?.models) ? data.models : [])
      .filter(
        (m: { name?: string; supportedGenerationMethods?: string[] }) =>
          typeof m?.name === 'string' &&
          m.name.includes('gemini') &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.includes('generateContent')
      )
      .map((m: { name: string }) => m.name.replace(/^models\//, ''));
    return models.length > 0 ? Array.from(new Set(models)) : defaults;
  }

  if (provider === 'claude') {
    const res = await fetch(`${CLAUDE_API_BASE}/models`, {
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    if (!res.ok) throw new Error(`無法取得 Claude 模型清單 (${res.status})`);
    const data = await res.json();
    const models: string[] = (Array.isArray(data?.data) ? data.data : [])
      .map((m: { id?: string }) => m?.id)
      .filter((id: unknown): id is string => typeof id === 'string' && id.startsWith('claude'));
    return models.length > 0 ? Array.from(new Set(models)) : defaults;
  }

  // OpenAI
  const res = await fetch(`${OPENAI_API_BASE}/models`, {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`無法取得 OpenAI 模型清單 (${res.status})`);
  const data = await res.json();
  const models: string[] = (Array.isArray(data?.data) ? data.data : [])
    .map((m: { id?: string }) => m?.id)
    .filter(
      (id: unknown): id is string =>
        typeof id === 'string' &&
        /^(gpt-|o3-|o4-)/i.test(id) &&
        !/audio|realtime|transcribe|tts|image|embedding|moderation/i.test(id)
    )
    .sort((a: string, b: string) => a.localeCompare(b));
  return models.length > 0 ? Array.from(new Set([...defaults, ...models])) : defaults;
}

export interface AiUsageMeta {
  provider: AiProvider;
  model: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  searchQueries?: string[];
  usedWebSearch?: boolean;
  searchFallbackReason?: string;
}

export interface DailyAiUsage {
  date: string; // YYYY-MM-DD
  requests: number;
  totalTokens: number;
  lastModel: string;
}

const USAGE_STORAGE_KEY = 'crateflow_gemini_daily_usage';

function getTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getDailyAiUsage(): DailyAiUsage {
  const today = getTodayStr();
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyAiUsage>;
      if (parsed.date === today) {
        return {
          date: today,
          requests: Number(parsed.requests || 0),
          totalTokens: Number(parsed.totalTokens || 0),
          lastModel: String(parsed.lastModel || ''),
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { date: today, requests: 0, totalTokens: 0, lastModel: '' };
}

function recordAiUsage(meta: AiUsageMeta): DailyAiUsage {
  const cur = getDailyAiUsage();
  const next: DailyAiUsage = {
    date: cur.date,
    requests: cur.requests + 1,
    totalTokens: cur.totalTokens + meta.totalTokens,
    lastModel: meta.model,
  };
  try {
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

export interface AiLibraryPick {
  id: string;
  reason: string;
}

export interface AiLibraryRecommendation {
  playlistName: string;
  summary: string;
  picks: AiLibraryPick[];
  usage: AiUsageMeta;
}

export interface AiDiscoveryPick {
  name: string;
  artist: string;
  reason: string;
}

export interface AiDiscoveryRecommendation {
  playlistName: string;
  summary: string;
  picks: AiDiscoveryPick[];
  usage: AiUsageMeta;
}

export interface AiIdentifyCandidate {
  name: string;
  artist: string;
  confidence: string;
  matchedLyric: string;
  reason: string;
}

export interface AiIdentifyResult {
  summary: string;
  candidates: AiIdentifyCandidate[];
  usage: AiUsageMeta;
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const braceMatch = candidate.match(/\{[\s\S]*\}/);
  return braceMatch ? braceMatch[0] : candidate;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiJson<T>(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  preferredModel = 'auto',
  temperature = 0.7
): Promise<{ data: T; usage: AiUsageMeta }> {
  const defaults = DEFAULT_MODELS_BY_PROVIDER.gemini;
  const modelsToTry =
    preferredModel && preferredModel !== 'auto' ? [preferredModel, preferredModel] : defaults;

  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: { temperature, responseMimeType: 'application/json' },
  });

  let lastError = 'Gemini API 暫時無法回應，請稍後再試';

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    const res = await fetch(
      `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }
    );
    const payload = await res.json().catch(() => ({}));
    if (res.ok) {
      const parts: { text?: string }[] = payload?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('\n').trim();
      if (!text) throw new Error('Gemini 未回傳有效結果，請稍後再試');
      const usage: AiUsageMeta = {
        provider: 'gemini',
        model,
        promptTokens: Number(payload?.usageMetadata?.promptTokenCount || 0),
        outputTokens: Number(payload?.usageMetadata?.candidatesTokenCount || 0),
        totalTokens: Number(payload?.usageMetadata?.totalTokenCount || 0),
      };
      recordAiUsage(usage);
      try {
        return { data: JSON.parse(extractJsonText(text)) as T, usage };
      } catch {
        throw new Error('AI 回傳格式解析失敗，請再試一次');
      }
    }

    const rawMsg: string = payload?.error?.message || `Gemini API 錯誤 (${res.status})`;
    lastError = `[${model}] ${rawMsg}`;
    const nextModel = modelsToTry[i + 1];

    if (res.status === 429) {
      if (nextModel && nextModel !== model) {
        await sleep(600);
        continue;
      }
      throw new Error(
        `模型「${model}」額度不足 (429)：可能是該模型不提供免費額度，或已達每分鐘/每日上限，請改選 gemini-3.5-flash-lite 或切換為「自動」再試。`
      );
    }
    if (res.status === 503 || res.status === 404) {
      if (nextModel) {
        await sleep(1200);
        continue;
      }
    } else {
      throw new Error(lastError);
    }
  }

  throw new Error(
    /high demand|overloaded|503/i.test(lastError)
      ? 'Gemini 伺服器目前尖峰負載中，請過幾秒再試一次。'
      : lastError
  );
}

async function callClaudeJson<T>(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  preferredModel = 'auto',
  temperature = 0.7
): Promise<{ data: T; usage: AiUsageMeta }> {
  const model =
    preferredModel && preferredModel !== 'auto'
      ? preferredModel
      : DEFAULT_MODELS_BY_PROVIDER.claude[0];

  const res = await fetch(`${CLAUDE_API_BASE}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2048,
      temperature,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = payload?.error?.message || `Claude API 錯誤 (${res.status})`;
    throw new Error(`[${model}] ${rawMsg}`);
  }

  const blocks: { type?: string; text?: string }[] = Array.isArray(payload?.content)
    ? payload.content
    : [];
  const text = blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim();

  if (!text) throw new Error('Claude 未回傳有效結果，請稍後再試');

  const promptTokens = Number(payload?.usage?.input_tokens || 0);
  const outputTokens = Number(payload?.usage?.output_tokens || 0);
  const usage: AiUsageMeta = {
    provider: 'claude',
    model,
    promptTokens,
    outputTokens,
    totalTokens: promptTokens + outputTokens,
  };
  recordAiUsage(usage);

  try {
    return { data: JSON.parse(extractJsonText(text)) as T, usage };
  } catch {
    throw new Error('Claude 回傳格式解析失敗，請再試一次');
  }
}

async function callOpenAiJson<T>(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  preferredModel = 'auto',
  temperature = 0.7
): Promise<{ data: T; usage: AiUsageMeta }> {
  const model =
    preferredModel && preferredModel !== 'auto'
      ? preferredModel
      : DEFAULT_MODELS_BY_PROVIDER.openai[0];

  const res = await fetch(`${OPENAI_API_BASE}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const rawMsg = payload?.error?.message || `OpenAI API 錯誤 (${res.status})`;
    throw new Error(`[${model}] ${rawMsg}`);
  }

  const text: string | undefined = payload?.choices?.[0]?.message?.content;
  if (!text) throw new Error('OpenAI 未回傳有效結果，請稍後再試');

  const promptTokens = Number(payload?.usage?.prompt_tokens || 0);
  const outputTokens = Number(payload?.usage?.completion_tokens || 0);
  const usage: AiUsageMeta = {
    provider: 'openai',
    model,
    promptTokens,
    outputTokens,
    totalTokens: Number(payload?.usage?.total_tokens || promptTokens + outputTokens),
  };
  recordAiUsage(usage);

  try {
    return { data: JSON.parse(extractJsonText(text)) as T, usage };
  } catch {
    throw new Error('OpenAI 回傳格式解析失敗，請再試一次');
  }
}

async function callAiJson<T>(params: {
  provider: AiProvider;
  apiKey: string;
  systemPrompt: string;
  userPrompt: string;
  model?: string;
  temperature?: number;
}): Promise<{ data: T; usage: AiUsageMeta }> {
  const key = params.apiKey.trim();
  if (!key) {
    const label =
      params.provider === 'claude'
        ? 'Claude'
        : params.provider === 'openai'
          ? 'OpenAI'
          : 'Gemini';
    throw new Error(`請先填入你的 ${label} API Key`);
  }

  if (params.provider === 'claude') {
    return callClaudeJson<T>(
      key,
      params.systemPrompt,
      params.userPrompt,
      params.model,
      params.temperature
    );
  }
  if (params.provider === 'openai') {
    return callOpenAiJson<T>(
      key,
      params.systemPrompt,
      params.userPrompt,
      params.model,
      params.temperature
    );
  }
  return callGeminiJson<T>(
    key,
    params.systemPrompt,
    params.userPrompt,
    params.model,
    params.temperature
  );
}

/**
 * Provider-aware pure natural-language web search research step (used by soramimi song identification).
 */
async function runProviderWebResearch(
  provider: AiProvider,
  apiKey: string,
  preferredModel: string,
  queryPrompt: string
): Promise<{
  text: string;
  searchQueries: string[];
  sourceTitles: string[];
  usedWebSearch: boolean;
  fallbackReason?: string;
  tokens: { prompt: number; output: number; total: number };
}> {
  const key = apiKey.trim();
  const empty = (reason?: string) => ({
    text: '',
    searchQueries: [] as string[],
    sourceTitles: [] as string[],
    usedWebSearch: false,
    fallbackReason: reason,
    tokens: { prompt: 0, output: 0, total: 0 },
  });

  try {
    if (provider === 'gemini') {
      const model =
        preferredModel && preferredModel !== 'auto'
          ? preferredModel
          : DEFAULT_MODELS_BY_PROVIDER.gemini[0];
      const res = await fetch(
        `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: queryPrompt }] }],
            tools: [{ google_search: {} }],
            generationConfig: { temperature: 0.2 },
          }),
        }
      );
      if (!res.ok) return empty(`Google 搜尋端點回傳 HTTP ${res.status}`);
      const payload = await res.json().catch(() => ({}));
      const parts: { text?: string }[] = payload?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('\n').trim();
      const groundingMeta = payload?.candidates?.[0]?.groundingMetadata;
      const searchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
        ? groundingMeta.webSearchQueries.filter((q: unknown): q is string => typeof q === 'string')
        : [];
      const sourceTitles: string[] = Array.isArray(groundingMeta?.groundingChunks)
        ? groundingMeta.groundingChunks
            .map((c: { web?: { title?: string } }) => c?.web?.title)
            .filter((t: unknown): t is string => typeof t === 'string' && t.trim().length > 0)
            .slice(0, 6)
        : [];
      return {
        text,
        searchQueries,
        sourceTitles,
        usedWebSearch: searchQueries.length > 0 || sourceTitles.length > 0,
        tokens: {
          prompt: Number(payload?.usageMetadata?.promptTokenCount || 0),
          output: Number(payload?.usageMetadata?.candidatesTokenCount || 0),
          total: Number(payload?.usageMetadata?.totalTokenCount || 0),
        },
      };
    }

    if (provider === 'claude') {
      const model =
        preferredModel && preferredModel !== 'auto'
          ? preferredModel
          : DEFAULT_MODELS_BY_PROVIDER.claude[0];
      const res = await fetch(`${CLAUDE_API_BASE}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model,
          max_tokens: 1024,
          temperature: 0.2,
          tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
          messages: [{ role: 'user', content: queryPrompt }],
        }),
      });
      if (!res.ok) return empty(`Claude 連網搜尋回傳 HTTP ${res.status}`);
      const payload = await res.json().catch(() => ({}));
      const blocks: { type?: string; text?: string; input?: { query?: string } }[] =
        Array.isArray(payload?.content) ? payload.content : [];
      const text = blocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
      const searchQueries = blocks
        .filter((b) => b.type === 'server_tool_use' && typeof b.input?.query === 'string')
        .map((b) => b.input!.query!);
      const usedWebSearch =
        searchQueries.length > 0 || blocks.some((b) => b.type === 'web_search_tool_result');
      const promptTokens = Number(payload?.usage?.input_tokens || 0);
      const outputTokens = Number(payload?.usage?.output_tokens || 0);
      return {
        text,
        searchQueries,
        sourceTitles: [],
        usedWebSearch,
        tokens: { prompt: promptTokens, output: outputTokens, total: promptTokens + outputTokens },
      };
    }

    // OpenAI Responses API with web_search_preview
    const model =
      preferredModel && preferredModel !== 'auto'
        ? preferredModel
        : DEFAULT_MODELS_BY_PROVIDER.openai[0];
    const res = await fetch(`${OPENAI_API_BASE}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        tools: [{ type: 'web_search_preview' }],
        input: queryPrompt,
      }),
    });
    if (!res.ok) return empty(`OpenAI 連網搜尋回傳 HTTP ${res.status}`);
    const payload = await res.json().catch(() => ({}));
    const outputs: {
      type?: string;
      content?: { type?: string; text?: string }[];
    }[] = Array.isArray(payload?.output) ? payload.output : [];
    const usedWebSearch = outputs.some((o) => o.type === 'web_search_call');
    const text =
      typeof payload?.output_text === 'string'
        ? payload.output_text.trim()
        : outputs
            .flatMap((o) => o.content || [])
            .filter((c) => typeof c.text === 'string')
            .map((c) => c.text)
            .join('\n')
            .trim();
    const promptTokens = Number(payload?.usage?.input_tokens || 0);
    const outputTokens = Number(payload?.usage?.output_tokens || 0);
    return {
      text,
      searchQueries: [],
      sourceTitles: [],
      usedWebSearch,
      tokens: {
        prompt: promptTokens,
        output: outputTokens,
        total: Number(payload?.usage?.total_tokens || promptTokens + outputTokens),
      },
    };
  } catch {
    return empty('連網搜尋請求失敗');
  }
}

/**
 * Curates an ordered playlist strictly from the user's local library tracks.
 */
export async function generateLibraryPlaylistWithAI(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  prompt: string;
  selectedCultures: CultureCategory[];
  selectedMoods: MoodCategory[];
  selectedTags: string[];
  candidateTracks: TrackMaster[];
  count: number;
}): Promise<AiLibraryRecommendation> {
  if (params.candidateTracks.length === 0) {
    throw new Error('目前來源池沒有可供推薦的曲目');
  }

  const cultureSet = new Set(params.selectedCultures);
  const moodSet = new Set(params.selectedMoods);
  const tagSet = new Set(params.selectedTags.map((t) => t.toLowerCase()));

  const scored = params.candidateTracks
    .map((t) => {
      let score = 0;
      if (cultureSet.size > 0 && cultureSet.has(t.normalizedCulture)) score += 3;
      if (moodSet.size > 0 && moodSet.has(t.moodCategory)) score += 3;
      if (tagSet.size > 0) {
        const trackTags = [
          ...(t.rawGenres || []).map((g) => g.toLowerCase()),
          ...(t.customTags || []).map((c) => `#${c.toLowerCase()}`),
        ];
        for (const tg of trackTags) {
          if (tagSet.has(tg)) score += 4;
        }
      }
      return { track: t, score };
    })
    .sort((a, b) => b.score - a.score || b.track.popularity - a.track.popularity)
    .slice(0, 120)
    .map((x) => x.track);

  const compactCatalog = scored
    .map((t) => {
      const bpm = t.audio ? Math.round(t.audio.tempo) : '?';
      const energy = t.audio ? t.audio.energy.toFixed(2) : '?';
      const tags = [...(t.rawGenres || []).slice(0, 4), ...(t.customTags || []).map((c) => `#${c}`)].join(',');
      return `${t.id} | ${t.name} | ${t.artists.join('/')} | ${t.normalizedCulture} | ${t.moodCategory} | BPM:${bpm} | E:${energy} | ${tags}`;
    })
    .join('\n');

  const systemPrompt = `你是專業的音樂 DJ 與歌單策展人，請使用繁體中文回覆，並嚴格只輸出 JSON 格式：
{
  "playlistName": "簡短有氛圍的歌單名稱（15字內）",
  "summary": "1~2句說明整體選曲與排序邏輯",
  "picks": [
    { "id": "曲目ID（必須完全來自提供的候選清單）", "reason": "15~25字繁中推薦理由" }
  ]
}
規則：
1. picks 數量約 ${params.count} 首（若候選不足則盡量挑選最適合的）。
2. id 必須逐字相符於清單第一欄，不可捏造不存在的 id，不可重複。
3. 依據氛圍、BPM 與能量做順暢的播放排序。`;

  const userPrompt = `使用者需求：${params.prompt.trim() || '請依我選擇的標籤幫我策展一份順耳的歌單'}
偏好文化圈：${params.selectedCultures.length ? params.selectedCultures.join('、') : '不限'}
偏好能量情境：${params.selectedMoods.length ? params.selectedMoods.join('、') : '不限'}
指定搭配本地標籤：${params.selectedTags.length ? params.selectedTags.join('、') : '不限'}

候選曲庫（格式：ID | 歌名 | 歌手 | 文化圈 | 能量 | BPM | 能量值 | 標籤）：
${compactCatalog}`;

  const { data: result, usage } = await callAiJson<Omit<AiLibraryRecommendation, 'usage'>>({
    provider: params.provider,
    apiKey: params.apiKey,
    model: params.model,
    systemPrompt,
    userPrompt,
    temperature: 0.7,
  });

  const validIds = new Set(scored.map((t) => t.id));
  const seen = new Set<string>();
  const cleanPicks = (Array.isArray(result.picks) ? result.picks : []).filter((p) => {
    if (!p || typeof p.id !== 'string' || !validIds.has(p.id) || seen.has(p.id)) return false;
    seen.add(p.id);
    return true;
  });

  return {
    playlistName: result.playlistName || 'AI 策展歌單',
    summary: result.summary || '依據你的條件與本地標籤精選排序。',
    picks: cleanPicks,
    usage,
  };
}

/**
 * Recommends NEW songs outside the user's current library based on prompt + selected local tags.
 */
export async function discoverNewTracksWithAI(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  prompt: string;
  selectedCultures: CultureCategory[];
  selectedMoods: MoodCategory[];
  selectedTags: string[];
  existingTracks: TrackMaster[];
  count: number;
}): Promise<AiDiscoveryRecommendation> {
  const sampleTracks = params.existingTracks
    .slice(0, 35)
    .map((t) => `${t.name} - ${t.artists[0] || ''}`)
    .join('；');

  const systemPrompt = `你是精通華語、日系、韓系、歐美與獨立音樂的專業音樂策展人。請用繁體中文回覆，並嚴格只輸出 JSON 格式：
{
  "playlistName": "簡短有氛圍的主題名稱（15字內）",
  "summary": "1~2句說明這次的推薦方向",
  "picks": [
    { "name": "真實存在的歌曲原名", "artist": "歌手名稱", "reason": "15~25字繁中推薦理由" }
  ]
}
規則：
1. 推薦 ${params.count} 首真實存在於 Spotify 的歌曲，盡量避開使用者曲庫範例中已有的歌曲。
2. 歌名與歌手請使用常見標準名稱以利 Spotify 精準搜尋。`;

  const userPrompt = `使用者需求：${params.prompt.trim() || '請依我選擇的標籤推薦相似風格的新歌'}
偏好文化圈：${params.selectedCultures.length ? params.selectedCultures.join('、') : '不限'}
偏好能量情境：${params.selectedMoods.length ? params.selectedMoods.join('、') : '不限'}
想搭配的本地標籤：${params.selectedTags.length ? params.selectedTags.join('、') : '不限'}
使用者目前曲庫風格參考（請避開重複）：${sampleTracks || '無'}`;

  const { data: result, usage } = await callAiJson<Omit<AiDiscoveryRecommendation, 'usage'>>({
    provider: params.provider,
    apiKey: params.apiKey,
    model: params.model,
    systemPrompt,
    userPrompt,
    temperature: 0.7,
  });

  return {
    playlistName: result.playlistName || 'AI 新歌探索推薦',
    summary: result.summary || '依據你的口味與指定標籤探索的新曲目。',
    picks: Array.isArray(result.picks)
      ? result.picks.filter((p) => p && typeof p.name === 'string' && typeof p.artist === 'string')
      : [],
    usage,
  };
}

/**
 * Identifies a specific song from soramimi (misheard lyrics), partial lyrics, or vague clues.
 * Uses a 2-step flow: (1) provider web search research -> (2) structured JSON extraction.
 */
export async function identifySongWithAI(params: {
  provider: AiProvider;
  apiKey: string;
  model?: string;
  clue: string;
}): Promise<AiIdentifyResult> {
  const clue = params.clue.trim();
  if (!clue) {
    throw new Error('請輸入空耳歌詞、片段文字或歌曲線索');
  }

  const research = await runProviderWebResearch(
    params.provider,
    params.apiKey,
    params.model || 'auto',
    `網路空耳歌詞或歌曲線索「${clue}」對應的是哪一首歌？請搜尋「"${clue}" 空耳 歌」與「"${clue}" 迷因 歌詞」，找出最熱門的真實原曲名稱、歌手名稱與對應的原詞。`
  );

  const systemPrompt = `你是音樂資訊整理專家。請依據提供的查證資料（若有）整理出最符合的歌曲，並嚴格只輸出 JSON：
{
  "summary": "1句繁體中文總結（若下方沒有連網查證資料，請誠實註明為純語音推論，不可假稱經過搜尋）",
  "candidates": [
    {
      "name": "歌曲在 Spotify 上的正式原名（勿加括號註解）",
      "artist": "歌手正式名稱",
      "confidence": "高 / 中 / 低",
      "matchedLyric": "對應到的真實原文歌詞片段",
      "reason": "簡短說明對應原因"
    }
  ]
}
規則：
1. 若查證資料已明確指出原曲與歌手，必須優先採用查證結果作為第 1 名，切勿擅自改成不相干的歌。
2. 最多回傳 3 筆，若第 1 筆已非常明確可只回傳 1 筆。`;

  const userPrompt = research.usedWebSearch
    ? `使用者輸入的空耳／線索：${clue}

【連網查證結果】：
${research.text}

【搜尋到的網頁標題參考】：
${research.sourceTitles.join(' | ') || '無'}

請根據上述真實查證結果抽出最準確的歌曲 JSON。`
    : `使用者輸入的空耳／線索：${clue}
（注意：本次未能取得連網搜尋結果，請僅依語音與音樂知識審慎推論，並如實說明為推論結果。）`;

  const { data: result, usage } = await callAiJson<Omit<AiIdentifyResult, 'usage'>>({
    provider: params.provider,
    apiKey: params.apiKey,
    model: params.model,
    systemPrompt,
    userPrompt,
    temperature: 0.15,
  });

  const combinedUsage: AiUsageMeta = {
    provider: usage.provider,
    model: usage.model,
    promptTokens: usage.promptTokens + research.tokens.prompt,
    outputTokens: usage.outputTokens + research.tokens.output,
    totalTokens: usage.totalTokens + research.tokens.total,
    searchQueries: research.searchQueries,
    usedWebSearch: research.usedWebSearch,
    searchFallbackReason: research.fallbackReason,
  };

  return {
    summary: result.summary || '依空耳發音與歌曲線索整理出最可能的曲目：',
    candidates: (Array.isArray(result.candidates) ? result.candidates : [])
      .filter((c) => c && typeof c.name === 'string' && typeof c.artist === 'string')
      .slice(0, 3),
    usage: combinedUsage,
  };
}
