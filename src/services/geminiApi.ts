import type { CultureCategory, MoodCategory, TrackMaster } from '../types/music';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const MODEL_STORAGE_KEY = 'crateflow_gemini_model';

export const DEFAULT_GEMINI_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
];

export function getSelectedGeminiModel(): string {
  return localStorage.getItem(MODEL_STORAGE_KEY)?.trim() || 'auto';
}

export function setSelectedGeminiModel(model: string): void {
  localStorage.setItem(MODEL_STORAGE_KEY, model.trim() || 'auto');
}

/**
 * Fetches available Gemini models supporting generateContent for the user's API key.
 */
export async function listAvailableGeminiModels(apiKey: string): Promise<string[]> {
  const key = apiKey.trim();
  if (!key) return DEFAULT_GEMINI_MODELS;

  const res = await fetch(`${GEMINI_API_BASE}?key=${encodeURIComponent(key)}`, {
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`無法取得模型清單 (${res.status})`);
  }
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

  return models.length > 0 ? Array.from(new Set(models)) : DEFAULT_GEMINI_MODELS;
}

export interface AiUsageMeta {
  model: string;
  promptTokens: number;
  outputTokens: number;
  totalTokens: number;
  searchQueries?: string[];
  usedGoogleSearch?: boolean;
  searchFallbackReason?: string;
}

export interface DailyGeminiUsage {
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

export function getDailyGeminiUsage(): DailyGeminiUsage {
  const today = getTodayStr();
  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DailyGeminiUsage>;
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

function recordGeminiUsage(meta: AiUsageMeta): DailyGeminiUsage {
  const cur = getDailyGeminiUsage();
  const next: DailyGeminiUsage = {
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
  return fenced ? fenced[1].trim() : trimmed;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiJson<T>(
  apiKey: string,
  systemPrompt: string,
  userPrompt: string,
  preferredModel = 'auto',
  options: { temperature?: number; useGoogleSearch?: boolean; preferReasoningOrder?: boolean } = {}
): Promise<{ data: T; usage: AiUsageMeta }> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('請先填入你的免費 Gemini API Key');
  }

  const baseOrder = options.preferReasoningOrder
    ? ['gemini-3.5-flash', 'gemini-3.5-flash-lite']
    : DEFAULT_GEMINI_MODELS;

  // Respect explicit user model choice (retry same model once on 503); only fallback across models in 'auto' mode
  const modelsToTry =
    preferredModel && preferredModel !== 'auto'
      ? [preferredModel, preferredModel]
      : baseOrder;

  const buildBody = (enableSearch: boolean) =>
    JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      ...(enableSearch ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: {
        temperature: options.temperature ?? 0.7,
        ...(enableSearch ? {} : { responseMimeType: 'application/json' }),
      },
    });

  let lastError = 'Gemini API 暫時無法回應，請稍後再試';

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    let res = await fetch(
      `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: buildBody(Boolean(options.useGoogleSearch)),
      }
    );

    // If a model rejects google_search tool (400) or lacks free-tier Search Grounding quota (429),
    // immediately retry the same model without google_search using standard text quota.
    if ((res.status === 400 || res.status === 429) && options.useGoogleSearch) {
      res = await fetch(
        `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: buildBody(false),
        }
      );
    }

    const payload = await res.json().catch(() => ({}));
    if (res.ok) {
      const parts: { text?: string }[] = payload?.candidates?.[0]?.content?.parts || [];
      const text = parts.map((p) => p.text || '').join('\n').trim();
      if (!text) {
        throw new Error('AI 未回傳有效結果，請稍後再試');
      }
      const groundingMeta = payload?.candidates?.[0]?.groundingMetadata;
      const searchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
        ? groundingMeta.webSearchQueries.filter((q: unknown): q is string => typeof q === 'string')
        : [];
      const groundingChunks = Array.isArray(groundingMeta?.groundingChunks)
        ? groundingMeta.groundingChunks
        : [];
      const usedGoogleSearch = searchQueries.length > 0 || groundingChunks.length > 0;

      const usage: AiUsageMeta = {
        model,
        promptTokens: Number(payload?.usageMetadata?.promptTokenCount || 0),
        outputTokens: Number(payload?.usageMetadata?.candidatesTokenCount || 0),
        totalTokens: Number(payload?.usageMetadata?.totalTokenCount || 0),
        searchQueries,
        usedGoogleSearch,
      };
      recordGeminiUsage(usage);
      try {
        const cleaned = extractJsonText(text);
        const jsonSliceMatch = cleaned.match(/\{[\s\S]*\}/);
        return { data: JSON.parse(jsonSliceMatch ? jsonSliceMatch[0] : cleaned) as T, usage };
      } catch {
        throw new Error('AI 回傳格式解析失敗，請再試一次');
      }
    }

    const rawMsg: string = payload?.error?.message || `Gemini API 錯誤 (${res.status})`;
    lastError = `[${model}] ${rawMsg}`;

    // Never retry the exact same model on 429 quota exceeded; only move on if there's a different fallback model
    const nextModel = modelsToTry[i + 1];
    if (res.status === 429) {
      if (nextModel && nextModel !== model) {
        await sleep(600);
        continue;
      }
      throw new Error(
        `模型「${model}」額度不足 (429)：可能是該模型不提供免費額度（如 Pro/預覽版），或已達每分鐘/每日上限，請改選 gemini-3.5-flash-lite 或切換為「自動」再試。`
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

  if (/high demand|overloaded|unavailable|503/i.test(lastError)) {
    throw new Error(
      'Gemini 伺服器目前處於尖峰負載（已自動嘗試備援模型仍繁忙），請過幾秒後再點一次「生成 AI 推薦」。'
    );
  }
  throw new Error(lastError);
}

/**
 * Curates an ordered playlist strictly from the user's local library tracks.
 */
export async function generateLibraryPlaylistWithAI(params: {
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

  // Prioritize tracks matching selected local facets, capped at 120 concise rows for fast, accurate curation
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

  const systemPrompt = `你是專業的音樂 DJ 與歌單策展人，請使用繁體中文回覆，並嚴格輸出 JSON 格式：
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

  const { data: result, usage } = await callGeminiJson<Omit<AiLibraryRecommendation, 'usage'>>(
    params.apiKey,
    systemPrompt,
    userPrompt,
    params.model
  );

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

  const systemPrompt = `你是精通華語、日系、韓系、歐美與獨立音樂的專業音樂策展人。請用繁體中文回覆，並嚴格輸出 JSON 格式：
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

  const { data: result, usage } = await callGeminiJson<Omit<AiDiscoveryRecommendation, 'usage'>>(
    params.apiKey,
    systemPrompt,
    userPrompt,
    params.model
  );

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
 * Runs a pure natural-language Google Search grounded query (without JSON constraints that suppress tool use).
 */
async function runGroundedWebResearch(
  apiKey: string,
  preferredModel: string,
  queryPrompt: string
): Promise<{
  text: string;
  modelUsed: string;
  searchQueries: string[];
  sourceTitles: string[];
  usedGoogleSearch: boolean;
  fallbackReason?: string;
  tokens: { prompt: number; output: number; total: number };
}> {
  const key = apiKey.trim();
  const model =
    preferredModel && preferredModel !== 'auto' ? preferredModel : 'gemini-3.5-flash-lite';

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

  if (!res.ok) {
    return {
      text: '',
      modelUsed: model,
      searchQueries: [],
      sourceTitles: [],
      usedGoogleSearch: false,
      fallbackReason: `Google 搜尋端點回傳 HTTP ${res.status}`,
      tokens: { prompt: 0, output: 0, total: 0 },
    };
  }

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
    modelUsed: model,
    searchQueries,
    sourceTitles,
    usedGoogleSearch: searchQueries.length > 0 || sourceTitles.length > 0,
    tokens: {
      prompt: Number(payload?.usageMetadata?.promptTokenCount || 0),
      output: Number(payload?.usageMetadata?.candidatesTokenCount || 0),
      total: Number(payload?.usageMetadata?.totalTokenCount || 0),
    },
  };
}

/**
 * Identifies a specific song from soramimi (misheard lyrics), partial lyrics, or vague clues.
 * Uses a 2-step flow: (1) pure natural-language Google Search grounding -> (2) structured JSON extraction.
 */
export async function identifySongWithAI(params: {
  apiKey: string;
  model?: string;
  clue: string;
}): Promise<AiIdentifyResult> {
  const clue = params.clue.trim();
  if (!clue) {
    throw new Error('請輸入空耳歌詞、片段文字或歌曲線索');
  }

  // Step 1: Pure natural-language Google Search (no JSON restriction so Gemini reliably triggers Search!)
  const research = await runGroundedWebResearch(
    params.apiKey,
    params.model || 'auto',
    `網路空耳歌詞或歌曲線索「${clue}」對應的是哪一首歌？請使用 Google 搜尋「"${clue}" 空耳 歌」與「"${clue}" 迷因 歌詞」，找出最熱門的真實原曲名稱、歌手名稱與對應的原詞。`
  );

  // Step 2: Extract clean structured JSON strictly from the grounded research (or fallback reasoning)
  const systemPrompt = `你是音樂資訊整理專家。請依據提供的查證資料（若有）整理出最符合的歌曲，並嚴格輸出 JSON：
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

  const userPrompt = research.usedGoogleSearch
    ? `使用者輸入的空耳／線索：${clue}

【Google 連網查證結果】：
${research.text}

【搜尋到的網頁標題參考】：
${research.sourceTitles.join(' | ') || '無'}

請根據上述真實查證結果抽出最準確的歌曲 JSON。`
    : `使用者輸入的空耳／線索：${clue}
（注意：本次未能取得 Google 連網搜尋結果，請僅依語音與音樂知識審慎推論，並如實說明為推論結果。）`;

  const { data: result, usage } = await callGeminiJson<Omit<AiIdentifyResult, 'usage'>>(
    params.apiKey,
    systemPrompt,
    userPrompt,
    params.model,
    { temperature: 0.15, useGoogleSearch: false }
  );

  const combinedUsage: AiUsageMeta = {
    model: usage.model,
    promptTokens: usage.promptTokens + research.tokens.prompt,
    outputTokens: usage.outputTokens + research.tokens.output,
    totalTokens: usage.totalTokens + research.tokens.total,
    searchQueries: research.searchQueries,
    usedGoogleSearch: research.usedGoogleSearch,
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
