import { supabase } from '../integrations/supabase/client';

export interface SyncItem {
  id: string;
  type: string;
  value: any;
  /** When the event actually happened (client timestamp, preserved across offline) */
  logged_at: string;
  /** When the item was created/enqueued (always set) */
  created_at: string;
  user_id: string;
}

const QUEUE_KEY = 'arogya_sync_queue';
const LOCAL_HISTORY_KEY = 'arogya_local_history';
const MAX_HISTORY_ITEMS = 500;
const MAX_QUEUE_ITEMS = 500;
const SYNC_BATCH_SIZE = 50; // Chunked upserts protect Supabase during 1,000-user reconnect spikes

// --- Backoff state ---
let currentBackoffMs = 0;
const BACKOFF_BASE = 1000;     // 1 second
const BACKOFF_MAX = 60_000;    // 60 seconds cap
let backoffTimer: ReturnType<typeof setTimeout> | null = null;
let syncInProgress = false;

function safeSetItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.error(`Error saving ${key} to localStorage`, e);
  }
}

// Get items currently in sync queue
export function getSyncQueue(): SyncItem[] {
  try {
    const queue = localStorage.getItem(QUEUE_KEY);
    return queue ? JSON.parse(queue) : [];
  } catch (e) {
    console.error('Error reading sync queue', e);
    return [];
  }
}

// Get local history logs
export function getLocalHistory(): SyncItem[] {
  try {
    const history = localStorage.getItem(LOCAL_HISTORY_KEY);
    return history ? JSON.parse(history) : [];
  } catch (e) {
    console.error('Error reading local history', e);
    return [];
  }
}

// Save local history logs
export function saveLocalHistory(history: SyncItem[]) {
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(history));
  } catch (e) {
    console.error('Error saving local history', e);
  }
}

// Add item to queue and history
export function enqueueLog(type: string, value: any, userId: string) {
  const now = new Date().toISOString();
  const item: SyncItem = {
    id: crypto.randomUUID(),
    type,
    value,
    logged_at: now,      // when the event actually happened
    created_at: now,     // backward compat for local history consumers
    user_id: userId
  };

  // 1. Save to local history (capped at MAX_HISTORY_ITEMS to prevent localStorage overflow)
  const history = getLocalHistory();
  history.unshift(item); // Newest first
  if (history.length > MAX_HISTORY_ITEMS) history.length = MAX_HISTORY_ITEMS;
  saveLocalHistory(history);

  // 2. Add to sync queue (capped at MAX_QUEUE_ITEMS) if it's not a temporary/bypass user
  if (userId !== '00000000-0000-0000-0000-000000000000') {
    const queue = getSyncQueue();
    queue.push(item);
    if (queue.length > MAX_QUEUE_ITEMS) {
      queue.splice(0, queue.length - MAX_QUEUE_ITEMS);
    }
    safeSetItem(QUEUE_KEY, JSON.stringify(queue));
    
    // 3. Attempt sync immediately
    triggerSync();
  }
  
  // Dispatch custom event to notify components
  window.dispatchEvent(new Event('arogya_local_update'));
}

// Reset backoff on success
function resetBackoff() {
  currentBackoffMs = 0;
  if (backoffTimer) {
    clearTimeout(backoffTimer);
    backoffTimer = null;
  }
}

// Increase backoff on failure with random jitter (prevents thundering herd under 1,000+ users)
function increaseBackoff() {
  if (currentBackoffMs === 0) {
    currentBackoffMs = BACKOFF_BASE;
  } else {
    currentBackoffMs = Math.min(currentBackoffMs * 2, BACKOFF_MAX);
  }
  const jitter = 0.5 + Math.random(); // 0.5x to 1.5x spread
  const delayMs = Math.round(currentBackoffMs * jitter);
  console.log(`Sync backoff: retrying in ${(delayMs / 1000).toFixed(1)}s`);
  
  // Schedule retry
  if (backoffTimer) clearTimeout(backoffTimer);
  backoffTimer = setTimeout(() => {
    triggerSync();
  }, delayMs);
}

// Process the sync queue in chunks with idempotency + per-item isolation
export async function triggerSync(): Promise<boolean> {
  if (!navigator.onLine) {
    console.log('App is offline. Sync deferred.');
    return false;
  }

  // Prevent concurrent sync
  if (syncInProgress) return false;
  syncInProgress = true;

  const queue = getSyncQueue();
  if (queue.length === 0) {
    syncInProgress = false;
    return true;
  }

  console.log(`Attempting to sync ${queue.length} logs to Supabase in batches of ${SYNC_BATCH_SIZE}...`);

  const remaining: SyncItem[] = [];
  let hadTransientError = false;

  try {
    for (let i = 0; i < queue.length; i += SYNC_BATCH_SIZE) {
      const batch = queue.slice(i, i + SYNC_BATCH_SIZE);

      // 🔒 IDEMPOTENT: Use upsert with client-generated UUID as conflict key
      const { error } = await supabase
        .from('health_logs')
        .upsert(
          batch.map(item => ({
            id: item.id,
            user_id: item.user_id,
            type: item.type,
            value: item.value,
            logged_at: item.logged_at || item.created_at
          })),
          { onConflict: 'id', ignoreDuplicates: true }
        );

      if (error) {
        if (error.code === '42P01') {
          console.warn('health_logs table does not exist in Supabase database. Please create it.');
          safeSetItem(QUEUE_KEY, JSON.stringify([]));
          window.dispatchEvent(new Event('arogya_sync_status'));
          syncInProgress = false;
          return true;
        }

        if (error.code === '23514') {
          console.warn('Some items failed CHECK constraint. Attempting per-item sync...');
          const failedBatch = await syncPerItem(batch);
          remaining.push(...failedBatch);
          continue;
        }

        console.warn('Supabase sync error:', error.message);
        remaining.push(...queue.slice(i));
        hadTransientError = true;
        break;
      }
    }

    safeSetItem(QUEUE_KEY, JSON.stringify(remaining));
    window.dispatchEvent(new Event('arogya_sync_status'));

    if (hadTransientError) {
      increaseBackoff();
      syncInProgress = false;
      return false;
    }

    resetBackoff();
    console.log('Sync completed successfully.');
    syncInProgress = false;
    return true;
  } catch (err) {
    console.error('Failed to run database sync', err);
    increaseBackoff();
    syncInProgress = false;
    return false;
  }
}

// Per-item sync fallback — one bad item shouldn't block the whole batch
async function syncPerItem(batch: SyncItem[]): Promise<SyncItem[]> {
  const failedItems: SyncItem[] = [];

  for (const item of batch) {
    try {
      const { error } = await supabase
        .from('health_logs')
        .upsert(
          {
            id: item.id,
            user_id: item.user_id,
            type: item.type,
            value: item.value,
            logged_at: item.logged_at || item.created_at
          },
          { onConflict: 'id', ignoreDuplicates: true }
        );

      if (error) {
        console.warn(`Failed to sync item ${item.id} (type: ${item.type}):`, error.message);
        failedItems.push(item);
      }
    } catch (err) {
      console.error(`Error syncing item ${item.id}:`, err);
      failedItems.push(item);
    }
  }

  const synced = batch.length - failedItems.length;
  if (synced > 0) {
    console.log(`Per-item sync: ${synced}/${batch.length} synced, ${failedItems.length} failed.`);
  }

  return failedItems;
}

// Register global event listeners
if (typeof window !== 'undefined') {
  // Retry sync when coming back online
  window.addEventListener('online', () => {
    resetBackoff();
    triggerSync();
  });

  // Retry sync when tab becomes visible (handles WiFi-without-internet cases)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const queue = getSyncQueue();
      if (queue.length > 0) {
        triggerSync();
      }
    }
  });

  // Periodic retry every 5 minutes if queue is non-empty
  setInterval(() => {
    const queue = getSyncQueue();
    if (queue.length > 0 && navigator.onLine) {
      triggerSync();
    }
  }, 5 * 60 * 1000);
}
