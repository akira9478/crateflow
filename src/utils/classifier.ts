import type { AudioFeatures, CultureCategory, MoodCategory } from '../types/music';

const NOISY_LASTFM_TAGS = new Set([
  'seen live',
  'favorites',
  'favourite',
  'favourites',
  'favorite',
  'my top songs',
  'awesome',
  'love',
  'loved',
  'good',
  'beautiful',
  'amazing',
  'best',
  'spotify',
  'under 2000 listeners',
  'my favorites',
  'great',
  'cool',
  '2010s',
  '2020s',
  '2000s',
  '90s',
  '80s',
]);

export function filterValidLastFmTags(tags: string[]): string[] {
  return tags
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2 && t.length <= 32 && !NOISY_LASTFM_TAGS.has(t));
}

const INSTRUMENTAL_TITLE_RE =
  /\b(instrumental|off vocal|ost|bgm|soundtrack|score|karaoke|ver\.?\s*inst)\b|純音樂|演奏版|配樂/i;

const CALM_TITLE_RE = /\b(acoustic|piano|unplugged|lullaby|ambient|ballad)\b|鋼琴|木吉他|不插電/i;

/**
 * Section 5: Track-level auto-classification for Mood / Energy.
 */
export function classifyMood(
  audio: AudioFeatures | null,
  trackName: string,
  albumName: string
): MoodCategory {
  const titleAndAlbum = `${trackName} ${albumName}`;

  if (
    (audio && audio.instrumentalness > 0.5) ||
    INSTRUMENTAL_TITLE_RE.test(titleAndAlbum)
  ) {
    return '專注 / 純音樂';
  }

  if (audio) {
    if (audio.energy > 0.78) {
      return '高燃 / 運動';
    }
    if (audio.energy < 0.42 || audio.acousticness > 0.65 || CALM_TITLE_RE.test(trackName)) {
      return '深夜 / 舒緩';
    }
    if (audio.energy >= 0.55 && audio.energy <= 0.78 && audio.danceability > 0.6) {
      return '輕快 / 律動';
    }
    // Clean tie-breaker for tracks in the narrow boundary zone (0.42..0.78)
    if (audio.energy >= 0.62 || audio.tempo >= 122) {
      return '輕快 / 律動';
    }
    return '深夜 / 舒緩';
  }

  if (CALM_TITLE_RE.test(trackName)) {
    return '深夜 / 舒緩';
  }

  return '輕快 / 律動';
}

const KANA_RE = /[\u3040-\u309F\u30A0-\u30FF]/;
const HANGUL_RE = /[\uAC00-\uD7AF\u1100-\u11FF]/;
const CJK_RE = /[\u4E00-\u9FFF]/;

const JAPANESE_KEYWORDS = [
  'j-pop',
  'j-rock',
  'japanese',
  'anime',
  'vocaloid',
  'shibuya',
  'city pop',
  'visual kei',
  'j-rap',
  'j-indie',
  'utaite',
  'kayokyoku',
  'otacore',
  'anisong',
];

const KOREAN_KEYWORDS = [
  'k-pop',
  'k-rock',
  'k-indie',
  'k-rap',
  'korean',
  'k-r&b',
  'krnb',
  'trot',
  'kpop',
];

const MANDOPOP_KEYWORDS = [
  'mandopop',
  'cantopop',
  'c-pop',
  'taiwan',
  'chinese',
  'hong kong',
  'zhongguo',
  'taiwanese',
  'mainland chinese',
  'cpop',
  'hokkien',
];

const INSTRUMENTAL_KEYWORDS = [
  'soundtrack',
  'orchestral',
  'classical',
  'piano',
  'instrumental',
  'lo-fi',
  'lofi',
  'ambient',
  'post-rock',
  'video game music',
  'movie tunes',
  'score',
  'jazz instrumental',
  'neoclassical',
  'study beats',
];

const WESTERN_EXPLICIT_KEYWORDS = [
  'western',
  'american',
  'british',
  'uk pop',
  'uk rock',
  'uk hip hop',
  'canadian',
  'australian',
  'european',
  'french',
  'german',
  'swedish',
  'latin',
  'britpop',
];

const WESTERN_GENRE_KEYWORDS = [
  'pop',
  'rock',
  'hip hop',
  'rap',
  'r&b',
  'soul',
  'country',
  'folk',
  'metal',
  'punk',
  'indie',
  'alternative',
  'electronic',
  'edm',
  'house',
  'techno',
  'synthwave',
  'jazz',
  'blues',
  'disco',
  'funk',
  'reggae',
  'grunge',
  'shoegaze',
  'singer-songwriter',
];

/**
 * Section 5: Normalize genres, tags, audio & script cues into cultures.
 * Never forces a guess when only ambiguous Spotify metadata (e.g. Hanzi/Kanji without tags) is present.
 */
export function classifyCulture(
  rawGenres: string[],
  artists: string[],
  trackName: string,
  albumName: string,
  audio: AudioFeatures | null
): CultureCategory {
  const joinedTags = rawGenres.map((g) => g.toLowerCase()).join(' | ');
  const textSample = `${artists.join(' ')} ${trackName} ${albumName}`;

  // Strong instrumental / pure score check
  if (
    (audio && audio.instrumentalness > 0.65) ||
    INSTRUMENTAL_KEYWORDS.some((kw) => joinedTags.includes(kw)) ||
    INSTRUMENTAL_TITLE_RE.test(`${trackName} ${albumName}`)
  ) {
    // Allow anime vocal songs to remain 日系 unless instrumentalness is genuinely high
    const isAnimeVocal =
      (joinedTags.includes('j-pop') || joinedTags.includes('j-rock')) &&
      (!audio || audio.instrumentalness < 0.45);
    if (!isAnimeVocal) {
      return '純器樂';
    }
  }

  // Unambiguous Japanese tags or Kana script
  if (JAPANESE_KEYWORDS.some((kw) => joinedTags.includes(kw)) || KANA_RE.test(textSample)) {
    return '日系';
  }

  // Unambiguous Korean tags or Hangul script
  if (KOREAN_KEYWORDS.some((kw) => joinedTags.includes(kw)) || HANGUL_RE.test(textSample)) {
    return '韓系';
  }

  // Explicit Mandopop / Cantopop / C-pop tags (never guess from bare Hanzi/Kanji alone)
  if (MANDOPOP_KEYWORDS.some((kw) => joinedTags.includes(kw))) {
    return '華語';
  }

  // Explicit Western origin tags, or Western genres on non-CJK text
  if (WESTERN_EXPLICIT_KEYWORDS.some((kw) => joinedTags.includes(kw))) {
    return '歐美';
  }
  if (
    rawGenres.length > 0 &&
    !CJK_RE.test(textSample) &&
    WESTERN_GENRE_KEYWORDS.some((kw) => joinedTags.includes(kw))
  ) {
    return '歐美';
  }

  return '未分類';
}
