import type { CultureCategory, MoodCategory, TrackMaster } from '../types/music';

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';

export interface AiLibraryPick {
  id: string;
  reason: string;
}

export interface AiLibraryRecommendation {
  playlistName: string;
  summary: string;
  picks: AiLibraryPick[];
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
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function callGeminiJson<T>(apiKey: string, systemPrompt: string, userPrompt: string): Promise<T> {
  const key = apiKey.trim();
  if (!key) {
    throw new Error('請先填入你的免費 Gemini API Key');
  }

  const res = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.7,
        responseMimeType: 'application/json',
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Gemini API 錯誤 (${res.status})`;
    throw new Error(errMsg);
  }

  const text: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('AI 未回傳有效結果，請稍後再試');
  }

  try {
    return JSON.parse(extractJsonText(text)) as T;
  } catch {
    throw new Error('AI 回傳格式解析失敗，請再試一次');
  }
}

/**
 * Curates an ordered playlist strictly from the user's local library tracks.
 */
export async function generateLibraryPlaylistWithAI(params: {
  apiKey: string;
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

  const result = await callGeminiJson<AiLibraryRecommendation>(
    params.apiKey,
    systemPrompt,
    userPrompt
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
  };
}

/**
 * Recommends NEW songs outside the user's current library based on prompt + selected local tags.
 */
export async function discoverNewTracksWithAI(params: {
  apiKey: string;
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

  const result = await callGeminiJson<AiDiscoveryRecommendation>(
    params.apiKey,
    systemPrompt,
    userPrompt
  );

  return {
    playlistName: result.playlistName || 'AI 新歌探索推薦',
    summary: result.summary || '依據你的口味與指定標籤探索的新曲目。',
    picks: Array.isArray(result.picks)
      ? result.picks.filter((p) => p && typeof p.name === 'string' && typeof p.artist === 'string')
      : [],
  };
}
