import demoTracksRaw from '../data/demo-tracks.json';
import type {
  BackupPayload,
  CustomQueue,
  SavedView,
  SourceIndex,
  TrackMaster,
} from '../types/music';

export const DB_NAME = 'crateflow_spotify_db';
export const DB_VERSION = 1;

export const STORES = {
  TRACKS_MASTER: 'tracks_master',
  SOURCES_INDEX: 'sources_index',
  SAVED_VIEWS: 'saved_views',
  CUSTOM_QUEUES: 'custom_queues',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.TRACKS_MASTER)) {
        const store = db.createObjectStore(STORES.TRACKS_MASTER, { keyPath: 'id' });
        store.createIndex('enrichStatus', 'enrichStatus', { unique: false });
        store.createIndex('normalizedCulture', 'normalizedCulture', { unique: false });
        store.createIndex('moodCategory', 'moodCategory', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.SOURCES_INDEX)) {
        db.createObjectStore(STORES.SOURCES_INDEX, { keyPath: 'sourceId' });
      }
      if (!db.objectStoreNames.contains(STORES.SAVED_VIEWS)) {
        db.createObjectStore(STORES.SAVED_VIEWS, { keyPath: 'viewId' });
      }
      if (!db.objectStoreNames.contains(STORES.CUSTOM_QUEUES)) {
        db.createObjectStore(STORES.CUSTOM_QUEUES, { keyPath: 'queueId' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function txPromise<T>(
  db: IDBDatabase,
  storeNames: string | string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T> | void
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(storeNames, mode);
    let resultValue: T;

    tx.oncomplete = () => resolve(resultValue);
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));

    try {
      const maybePromise = work(tx);
      if (maybePromise && typeof (maybePromise as Promise<T>).then === 'function') {
        (maybePromise as Promise<T>)
          .then((val) => {
            resultValue = val;
          })
          .catch((err) => {
            reject(err);
            try {
              tx.abort();
            } catch {
              // ignore abort error
            }
          });
      }
    } catch (err) {
      reject(err);
    }
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDBRequest failed'));
  });
}

// --- Read Helpers ---

export async function getAllTracks(): Promise<TrackMaster[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.TRACKS_MASTER, 'readonly');
  return reqToPromise(tx.objectStore(STORES.TRACKS_MASTER).getAll());
}

export async function getAllSources(): Promise<SourceIndex[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SOURCES_INDEX, 'readonly');
  return reqToPromise(tx.objectStore(STORES.SOURCES_INDEX).getAll());
}

export async function getAllSavedViews(): Promise<SavedView[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SAVED_VIEWS, 'readonly');
  return reqToPromise(tx.objectStore(STORES.SAVED_VIEWS).getAll());
}

export async function getQueue(queueId = 'active_queue'): Promise<CustomQueue | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.CUSTOM_QUEUES, 'readonly');
  const res = await reqToPromise(tx.objectStore(STORES.CUSTOM_QUEUES).get(queueId));
  return res ?? null;
}

export async function getAllQueues(): Promise<CustomQueue[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.CUSTOM_QUEUES, 'readonly');
  return reqToPromise(tx.objectStore(STORES.CUSTOM_QUEUES).getAll());
}

// --- Write Helpers ---

export async function upsertTracks(tracks: TrackMaster[]): Promise<void> {
  if (tracks.length === 0) return;
  const db = await openDatabase();
  await txPromise<void>(db, STORES.TRACKS_MASTER, 'readwrite', (tx) => {
    const store = tx.objectStore(STORES.TRACKS_MASTER);
    for (const track of tracks) {
      store.put(track);
    }
  });
}

export async function upsertTrack(track: TrackMaster): Promise<void> {
  return upsertTracks([track]);
}

export async function upsertSource(source: SourceIndex): Promise<void> {
  const db = await openDatabase();
  await txPromise<void>(db, STORES.SOURCES_INDEX, 'readwrite', (tx) => {
    tx.objectStore(STORES.SOURCES_INDEX).put(source);
  });
}

export async function deleteSource(sourceId: string): Promise<void> {
  const db = await openDatabase();
  await txPromise<void>(db, STORES.SOURCES_INDEX, 'readwrite', (tx) => {
    tx.objectStore(STORES.SOURCES_INDEX).delete(sourceId);
  });
}

export async function upsertSavedView(view: SavedView): Promise<void> {
  const db = await openDatabase();
  await txPromise<void>(db, STORES.SAVED_VIEWS, 'readwrite', (tx) => {
    tx.objectStore(STORES.SAVED_VIEWS).put(view);
  });
}

export async function deleteSavedView(viewId: string): Promise<void> {
  const db = await openDatabase();
  await txPromise<void>(db, STORES.SAVED_VIEWS, 'readwrite', (tx) => {
    tx.objectStore(STORES.SAVED_VIEWS).delete(viewId);
  });
}

export async function saveQueue(queue: CustomQueue): Promise<void> {
  const db = await openDatabase();
  await txPromise<void>(db, STORES.CUSTOM_QUEUES, 'readwrite', (tx) => {
    tx.objectStore(STORES.CUSTOM_QUEUES).put({
      ...queue,
      updatedAt: Date.now(),
    });
  });
}

// --- Local-First Demo Seeding ---

export async function initializeLocalFirstStore(): Promise<{
  tracks: TrackMaster[];
  sources: SourceIndex[];
  savedViews: SavedView[];
  activeQueue: CustomQueue;
  seededDemo: boolean;
}> {
  let tracks = await getAllTracks();
  let sources = await getAllSources();
  let savedViews = await getAllSavedViews();
  let activeQueue = await getQueue('active_queue');
  let seededDemo = false;

  const demoDismissed =
    typeof localStorage !== 'undefined' && localStorage.getItem('crateflow_demo_dismissed') === '1';

  if (tracks.length === 0 && sources.length === 0 && !demoDismissed) {
    seededDemo = true;
    const now = Date.now();
    const demoTracks = (demoTracksRaw as TrackMaster[]).map((t, idx) => ({
      ...t,
      updatedAt: now - idx * 60_000,
    }));

    // Assign realistic staggered addedDates across recent 6 months for date filtering demo
    const demoAddedDates: Record<string, string> = {};
    demoTracks.forEach((t, idx) => {
      const daysAgo = idx * 8 + 2;
      const d = new Date(now - daysAgo * 86_400_000);
      demoAddedDates[t.id] = d.toISOString();
    });

    const demoPoolSource: SourceIndex = {
      sourceId: 'demo_pool',
      name: '跨文化示範曲庫 (Demo)',
      type: 'demo',
      trackIds: demoTracks.map((t) => t.id),
      addedDates: demoAddedDates,
      lastSyncedAt: now,
    };

    // Secondary curated demo playlist to immediately demonstrate multi-source & cross-playlist overlap
    const workoutOverlapIds = [
      '3dPtXHP0oXQ4HCWHsOA9js',
      '7ovUcF5uHTBRzUpB6ZOmvt',
      '3khEEPRyBeOUabbmOPJzAG',
      '0a4MMyCrzT0En247IhqZbD',
      '0VjIjW4GlUZAMYd2vXMi3b',
      '3n3Ppam7vgaVa1iaRUc9Lp',
    ];
    const demoWorkoutSource: SourceIndex = {
      sourceId: 'demo_workout_mix',
      name: '高燃運動混搭示範單',
      type: 'playlist',
      trackIds: workoutOverlapIds,
      addedDates: Object.fromEntries(
        workoutOverlapIds.map((id, i) => [
          id,
          new Date(now - (i * 5 + 1) * 86_400_000).toISOString(),
        ])
      ),
      lastSyncedAt: now,
    };

    const defaultViews: SavedView[] = [
      {
        viewId: 'preset_workout_jp',
        name: '高燃日系衝刺',
        rules: {
          sourceIds: ['demo_pool'],
          cultures: ['日系'],
          moods: ['高燃 / 運動'],
          artists: [],
          tags: [],
          bpmRange: [100, 210],
          dateRange: { from: '', to: '' },
          excludeLiked: false,
          searchQuery: '',
        },
        createdAt: now,
      },
      {
        viewId: 'preset_deep_focus',
        name: '專注純音樂工作流',
        rules: {
          sourceIds: ['demo_pool'],
          cultures: ['純器樂'],
          moods: ['專注 / 純音樂'],
          artists: [],
          tags: [],
          bpmRange: [50, 210],
          dateRange: { from: '', to: '' },
          excludeLiked: false,
          searchQuery: '',
        },
        createdAt: now - 1000,
      },
      {
        viewId: 'preset_groove_asia',
        name: '日韓華語輕快律動',
        rules: {
          sourceIds: ['demo_pool'],
          cultures: ['日系', '華語', '韓系'],
          moods: ['輕快 / 律動'],
          artists: [],
          tags: [],
          bpmRange: [50, 210],
          dateRange: { from: '', to: '' },
          excludeLiked: false,
          searchQuery: '',
        },
        createdAt: now - 2000,
      },
      {
        viewId: 'preset_midnight',
        name: '深夜舒緩歌單',
        rules: {
          sourceIds: ['demo_pool'],
          cultures: [],
          moods: ['深夜 / 舒緩'],
          artists: [],
          tags: [],
          bpmRange: [50, 120],
          dateRange: { from: '', to: '' },
          excludeLiked: false,
          searchQuery: '',
        },
        createdAt: now - 3000,
      },
    ];

    const initialQueue: CustomQueue = {
      queueId: 'active_queue',
      name: '當前播放佇列',
      trackIds: [
        '3dPtXHP0oXQ4HCWHsOA9js',
        '3r8RuvgbX9s7ammBn07D3W',
        '0rIAC4PXANcKmitJfoqmVm',
        '0VjIjW4GlUZAMYd2vXMi3b',
        '5UWwZ5allwc4ekdvRCzK53',
      ],
      currentIndex: 0,
      updatedAt: now,
    };

    const db = await openDatabase();
    await txPromise<void>(
      db,
      [
        STORES.TRACKS_MASTER,
        STORES.SOURCES_INDEX,
        STORES.SAVED_VIEWS,
        STORES.CUSTOM_QUEUES,
      ],
      'readwrite',
      (tx) => {
        const trackStore = tx.objectStore(STORES.TRACKS_MASTER);
        demoTracks.forEach((t) => trackStore.put(t));

        const srcStore = tx.objectStore(STORES.SOURCES_INDEX);
        srcStore.put(demoPoolSource);
        srcStore.put(demoWorkoutSource);

        const viewStore = tx.objectStore(STORES.SAVED_VIEWS);
        defaultViews.forEach((v) => viewStore.put(v));

        tx.objectStore(STORES.CUSTOM_QUEUES).put(initialQueue);
      }
    );

    tracks = demoTracks;
    sources = [demoPoolSource, demoWorkoutSource];
    savedViews = defaultViews;
    activeQueue = initialQueue;
  }

  if (!activeQueue) {
    activeQueue = {
      queueId: 'active_queue',
      name: '當前播放佇列',
      trackIds: [],
      currentIndex: 0,
      updatedAt: Date.now(),
    };
    await saveQueue(activeQueue);
  }

  return { tracks, sources, savedViews, activeQueue, seededDemo };
}

// --- Full JSON Backup Export / Import ---

export async function exportFullBackup(): Promise<BackupPayload> {
  const [tracks_master, sources_index, saved_views, custom_queues] = await Promise.all([
    getAllTracks(),
    getAllSources(),
    getAllSavedViews(),
    getAllQueues(),
  ]);

  return {
    version: 1,
    exportedAt: Date.now(),
    tracks_master,
    sources_index,
    saved_views,
    custom_queues,
  };
}

export async function importFullBackup(payload: unknown): Promise<{
  trackCount: number;
  sourceCount: number;
}> {
  if (!payload || typeof payload !== 'object') {
    throw new Error('無效的 JSON 備份格式');
  }
  const data = payload as Partial<BackupPayload>;
  if (!Array.isArray(data.tracks_master) || !Array.isArray(data.sources_index)) {
    throw new Error('備份檔缺少必要的 tracks_master 或 sources_index 資料表');
  }

  const db = await openDatabase();
  await txPromise<void>(
    db,
    [
      STORES.TRACKS_MASTER,
      STORES.SOURCES_INDEX,
      STORES.SAVED_VIEWS,
      STORES.CUSTOM_QUEUES,
    ],
    'readwrite',
    (tx) => {
      const tStore = tx.objectStore(STORES.TRACKS_MASTER);
      tStore.clear();
      for (const item of data.tracks_master ?? []) {
        if (item && typeof item.id === 'string') {
          tStore.put(item);
        }
      }

      const sStore = tx.objectStore(STORES.SOURCES_INDEX);
      sStore.clear();
      for (const item of data.sources_index ?? []) {
        if (item && typeof item.sourceId === 'string') {
          sStore.put(item);
        }
      }

      const vStore = tx.objectStore(STORES.SAVED_VIEWS);
      vStore.clear();
      for (const item of data.saved_views ?? []) {
        if (item && typeof item.viewId === 'string') {
          vStore.put(item);
        }
      }

      const qStore = tx.objectStore(STORES.CUSTOM_QUEUES);
      qStore.clear();
      for (const item of data.custom_queues ?? []) {
        if (item && typeof item.queueId === 'string') {
          qStore.put(item);
        }
      }
    }
  );

  return {
    trackCount: data.tracks_master.length,
    sourceCount: data.sources_index.length,
  };
}
