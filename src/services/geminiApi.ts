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
 * Identifies a specific song from soramimi (misheard lyrics), partial lyrics, or vague clues.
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

  const systemPrompt = `你是專精華語網路迷因、TikTok/YouTube/巴哈姆特/PTT/Dcard「空耳歌詞」的音樂查證專家。
重要工作順序（務必嚴格遵守）：
1. **第一步必須先呼叫 Google Search 工具**，直接搜尋「${clue} 空耳 歌」、「${clue} 迷因 歌曲」或「${clue} 歌詞」，確認這個詞在網路社群是不是某首特定歌曲的知名空耳梗或流行迷因。
2. **禁止在還沒搜尋前就只靠發音拆解隨便猜一首含常見字（例如呼んでる、愛してる）的歌**！如果有查到網路社群熱議的特定歌曲，必須優先把該首熱門原曲排在第一名。
3. 只有在 Google 搜尋確實查無該空耳迷因時，才退回語音拆解推論。

請嚴格只輸出一個合法 JSON 物件（不要多餘前言或結語）：
{
  "summary": "1句總結查證結果（有查到迷因請直接點出社群熱梗與原曲）",
  "candidates": [
    {
      "name": "歌曲在 Spotify 上的正式原名（勿加括號註解）",
      "artist": "歌手正式名稱",
      "confidence": "高 / 中 / 低",
      "matchedLyric": "對應到的真實原文歌詞片段（可附羅馬拼音）",
      "reason": "簡短說明查證到的空耳迷因出處或發音對應"
    }
  ]
}
規則：
- 第一筆必須是最有把握的唯一最佳答案；若網路查證非常明確只回傳 1 首，有歧義最多 3 首。`;

  const userPrompt = `請先使用 Google 搜尋「${clue} 空耳 歌」與「${clue} 歌詞 迷因」查證這個詞在網路上對應的是哪一首歌，不要只憑發音猜測。
使用者提供的空耳／線索：${clue}`;

  const { data: result, usage } = await callGeminiJson<Omit<AiIdentifyResult, 'usage'>>(
    params.apiKey,
    systemPrompt,
    userPrompt,
    params.model,
    { temperature: 0.2, useGoogleSearch: true, preferReasoningOrder: true }
  );

  return {
    summary: result.summary || '依空耳發音與歌曲線索推論出最可能的曲目：',
    candidates: (Array.isArray(result.candidates) ? result.candidates : [])
      .filter((c) => c && typeof c.name === 'string' && typeof c.artist === 'string')
      .slice(0, 3),
    usage,
  };
}
