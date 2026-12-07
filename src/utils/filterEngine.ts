import {
  CULTURE_CATEGORIES,
  MOOD_CATEGORIES,
  type CultureCategory,
  type FacetItem,
  type FilterRules,
  type MoodCategory,
  type SourceIndex,
  type TrackMaster,
} from '../types/music';

export const DEFAULT_BPM_MIN = 50;
export const DEFAULT_BPM_MAX = 210;

export function createDefaultFilterRules(sourceIds: string[]): FilterRules {
  return {
    sourceIds,
    cultures: [],
    moods: [],
    artists: [],
    tags: [],
    bpmRange: [DEFAULT_BPM_MIN, DEFAULT_BPM_MAX],
    dateRange: { from: '', to: '' },
    excludeLiked: false,
    searchQuery: '',
  };
}

export interface PoolTrackEntry {
  track: TrackMaster;
  addedAt: string; // ISO string (latest across selected sources)
  addedTimestamp: number;
  sourceCount: number; // total sources containing this track across entire DB
  sourceNames: string[];
}

export interface FilterComputationResult {
  poolEntries: PoolTrackEntry[];
  filteredEntries: PoolTrackEntry[];
  cultureFacets: FacetItem<CultureCategory>[];
  moodFacets: FacetItem<MoodCategory>[];
  artistFacets: FacetItem<string>[];
  tagFacets: FacetItem<string>[];
}

function matchesSearch(track: TrackMaster, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  if (track.name.toLowerCase().includes(q)) return true;
  if (track.albumName.toLowerCase().includes(q)) return true;
  if (track.artists.some((a) => a.toLowerCase().includes(q))) return true;
  if (track.customTags.some((t) => t.toLowerCase().includes(q))) return true;
  if (track.rawGenres.some((g) => g.toLowerCase().includes(q))) return true;
  return false;
}

function matchesBpm(track: TrackMaster, range: [number, number]): boolean {
  const [minBpm, maxBpm] = range;
  const isDefaultRange = minBpm <= DEFAULT_BPM_MIN && maxBpm >= DEFAULT_BPM_MAX;
  if (isDefaultRange) return true;
  if (!track.audio || !track.audio.tempo) return false;
  return track.audio.tempo >= minBpm && track.audio.tempo <= maxBpm;
}

function matchesDateRange(addedTimestamp: number, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!addedTimestamp) return false;
  if (from) {
    const fromTs = new Date(`${from}T00:00:00`).getTime();
    if (addedTimestamp < fromTs) return false;
  }
  if (to) {
    const toTs = new Date(`${to}T23:59:59.999`).getTime();
    if (addedTimestamp > toTs) return false;
  }
  return true;
}

export function computeFilteredLibrary(
  trackMap: Map<string, TrackMaster>,
  allSources: SourceIndex[],
  rules: FilterRules
): FilterComputationResult {
  // Precompute cross-source membership map across ALL sources for overlap insights
  const trackSourceNamesMap = new Map<string, string[]>();
  for (const src of allSources) {
    for (const id of src.trackIds) {
      const list = trackSourceNamesMap.get(id);
      if (list) {
        list.push(src.name);
      } else {
        trackSourceNamesMap.set(id, [src.name]);
      }
    }
  }

  const likedSource = allSources.find((s) => s.sourceId === 'liked_songs');
  const likedSet = new Set(likedSource?.trackIds ?? []);

  const selectedSourceSet = new Set(rules.sourceIds);
  const selectedSources = allSources.filter((s) => selectedSourceSet.has(s.sourceId));

  // Build deduplicated pool entries from selected sources
  const poolMap = new Map<string, PoolTrackEntry>();
  for (const src of selectedSources) {
    for (const id of src.trackIds) {
      if (rules.excludeLiked && likedSet.has(id)) continue;
      const track = trackMap.get(id);
      if (!track) continue;

      const addedIso = src.addedDates?.[id] || '';
      const addedTs = addedIso ? Date.parse(addedIso) || 0 : 0;
      const existing = poolMap.get(id);
      if (!existing) {
        const names = trackSourceNamesMap.get(id) ?? [src.name];
        poolMap.set(id, {
          track,
          addedAt: addedIso,
          addedTimestamp: addedTs,
          sourceCount: names.length,
          sourceNames: names,
        });
      } else if (addedTs > existing.addedTimestamp) {
        existing.addedAt = addedIso;
        existing.addedTimestamp = addedTs;
      }
    }
  }

  const poolEntries = Array.from(poolMap.values());
  const trimmedQuery = rules.searchQuery.trim();

  // Base filter (BPM + Date + Search) applies to all facet calculations
  const baseEntries = poolEntries.filter(
    (e) =>
      matchesBpm(e.track, rules.bpmRange) &&
      matchesDateRange(e.addedTimestamp, rules.dateRange.from, rules.dateRange.to) &&
      matchesSearch(e.track, trimmedQuery)
  );

  const selectedCultures = new Set(rules.cultures);
  const selectedMoods = new Set(rules.moods);
  const selectedArtists = new Set(rules.artists);
  const selectedTags = new Set(rules.tags ?? []);

  const getTrackTags = (t: TrackMaster): string[] => {
    const unique = new Set<string>();
    for (const g of t.rawGenres || []) {
      const clean = g.trim().toLowerCase();
      if (clean) unique.add(clean);
    }
    for (const ct of t.customTags || []) {
      const clean = ct.trim();
      if (clean) unique.add(`#${clean}`);
    }
    return Array.from(unique);
  };

  const matchCulture = (t: TrackMaster) =>
    selectedCultures.size === 0 || selectedCultures.has(t.normalizedCulture);
  const matchMood = (t: TrackMaster) =>
    selectedMoods.size === 0 || selectedMoods.has(t.moodCategory);
  const matchArtist = (t: TrackMaster) =>
    selectedArtists.size === 0 || t.artists.some((a) => selectedArtists.has(a));
  const matchTag = (tags: string[]) =>
    selectedTags.size === 0 || tags.some((tag) => selectedTags.has(tag));

  // Pool totals (for stable sorting and threshold checking)
  const culturePoolTotals = new Map<CultureCategory, number>();
  const moodPoolTotals = new Map<MoodCategory, number>();
  const artistPoolTotals = new Map<string, number>();
  const tagPoolTotals = new Map<string, number>();

  for (const e of poolEntries) {
    culturePoolTotals.set(
      e.track.normalizedCulture,
      (culturePoolTotals.get(e.track.normalizedCulture) ?? 0) + 1
    );
    moodPoolTotals.set(
      e.track.moodCategory,
      (moodPoolTotals.get(e.track.moodCategory) ?? 0) + 1
    );
    for (const artist of e.track.artists) {
      artistPoolTotals.set(artist, (artistPoolTotals.get(artist) ?? 0) + 1);
    }
    for (const tag of getTrackTags(e.track)) {
      tagPoolTotals.set(tag, (tagPoolTotals.get(tag) ?? 0) + 1);
    }
  }

  // Intersection counts excluding own dimension
  const cultureCounts = new Map<CultureCategory, number>();
  const moodCounts = new Map<MoodCategory, number>();
  const artistCounts = new Map<string, number>();
  const tagCounts = new Map<string, number>();

  const filteredEntries: PoolTrackEntry[] = [];

  for (const entry of baseEntries) {
    const t = entry.track;
    const tTags = getTrackTags(t);
    const okC = matchCulture(t);
    const okM = matchMood(t);
    const okA = matchArtist(t);
    const okT = matchTag(tTags);

    if (okM && okA && okT) {
      cultureCounts.set(t.normalizedCulture, (cultureCounts.get(t.normalizedCulture) ?? 0) + 1);
    }
    if (okC && okA && okT) {
      moodCounts.set(t.moodCategory, (moodCounts.get(t.moodCategory) ?? 0) + 1);
    }
    if (okC && okM && okT) {
      for (const artist of t.artists) {
        artistCounts.set(artist, (artistCounts.get(artist) ?? 0) + 1);
      }
    }
    if (okC && okM && okA) {
      for (const tag of tTags) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
    if (okC && okM && okA && okT) {
      filteredEntries.push(entry);
    }
  }

  const cultureFacets: FacetItem<CultureCategory>[] = CULTURE_CATEGORIES.map((c) => {
    const count = cultureCounts.get(c) ?? 0;
    const totalInPool = culturePoolTotals.get(c) ?? 0;
    const selected = selectedCultures.has(c);
    return {
      value: c,
      count,
      totalInPool,
      selected,
      disabled: !selected && count === 0,
    };
  }).sort((a, b) => b.count - a.count || b.totalInPool - a.totalInPool);

  const moodFacets: FacetItem<MoodCategory>[] = MOOD_CATEGORIES.map((m) => {
    const count = moodCounts.get(m) ?? 0;
    const totalInPool = moodPoolTotals.get(m) ?? 0;
    const selected = selectedMoods.has(m);
    return {
      value: m,
      count,
      totalInPool,
      selected,
      disabled: !selected && count === 0,
    };
  }).sort((a, b) => b.count - a.count || b.totalInPool - a.totalInPool);

  const artistFacets: FacetItem<string>[] = Array.from(artistPoolTotals.entries())
    .map(([artist, totalInPool]) => {
      const count = artistCounts.get(artist) ?? 0;
      const selected = selectedArtists.has(artist);
      return {
        value: artist,
        count,
        totalInPool,
        selected,
        disabled: !selected && count === 0,
      };
    })
    .sort((a, b) => b.count - a.count || b.totalInPool - a.totalInPool || a.value.localeCompare(b.value));

  const tagFacets: FacetItem<string>[] = Array.from(tagPoolTotals.entries())
    .map(([tag, totalInPool]) => {
      const count = tagCounts.get(tag) ?? 0;
      const selected = selectedTags.has(tag);
      return {
        value: tag,
        count,
        totalInPool,
        selected,
        disabled: !selected && count === 0,
      };
    })
    .sort((a, b) => b.count - a.count || b.totalInPool - a.totalInPool || a.value.localeCompare(b.value));

  return {
    poolEntries,
    filteredEntries,
    cultureFacets,
    moodFacets,
    artistFacets,
    tagFacets,
  };
}

export function sampleRandomIds(ids: string[], count: number): string[] {
  const copy = [...ids];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, Math.min(count, copy.length));
}
