import { InventoryClient } from './client';
import { isPermanentRejection, newMutationId } from './idempotency';

export interface QueuedScan {
  id?: number;
  value: string;
  context: string;
  amount: number;
  actualQuantity: number;
  tenantId: string;
  locationId: string;
  actorId: string;
  timestamp: string;
  /** Idempotency key fixed at enqueue time, so every replay of this scan is the same mutation. */
  mutationId?: string;
  /** Set when the backend rejected the scan permanently (400/403/404/422); it is skipped on later syncs. */
  rejected?: { status: number; message: string; at: string };
}

export interface SyncSummary {
  successCount: number;
  /** Scans that did not sync in this run: permanent rejections plus the transient failure that halted it. */
  failedCount: number;
  rejectedCount: number;
  /** True when a transient failure (network, 5xx, 408, 409, 429) stopped replay to keep the queue's order. */
  halted: boolean;
  errors: string[];
}

const DB_NAME = 'inventory-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'scans';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteScans(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);

    ids.forEach(id => {
      store.delete(id);
    });
  });
}

export async function addScanToQueue(scan: Omit<QueuedScan, 'timestamp' | 'rejected'>): Promise<number> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const queuedScan: QueuedScan = {
      ...scan,
      mutationId: scan.mutationId || newMutationId(),
      timestamp: new Date().toISOString()
    };
    const request = store.add(queuedScan);

    request.onsuccess = () => resolve(request.result as number);
    request.onerror = () => reject(request.error);
  });
}

export async function getQueuedScans(): Promise<QueuedScan[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

export async function deleteScan(id: number): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.delete(id);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function putScan(scan: QueuedScan): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const request = store.put(scan);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

let inFlightSync: Promise<SyncSummary> | null = null;

/**
 * Replays queued scans one at a time, oldest first, each under the idempotency key it was queued with.
 *
 * - Success (including a backend replay of an earlier attempt) deletes the scan.
 * - A permanent rejection (400/403/404/422) marks the scan rejected and replay moves on.
 * - Any other failure (network, 5xx, 408, 409, 429) stops replay so later scans never overtake it;
 *   the next sync retries it with the same key, so a request that reached the server is not applied twice.
 *
 * Concurrent calls share one run.
 */
export function syncOfflineQueue(client: InventoryClient): Promise<SyncSummary> {
  if (!inFlightSync) {
    inFlightSync = replayQueue(client).finally(() => {
      inFlightSync = null;
    });
  }
  return inFlightSync;
}

/**
 * Waits for any sync already running, then runs one more, so scans queued after that run read the queue
 * are replayed too. Errors from the earlier run belong to its caller and are not rethrown here.
 */
export async function drainOfflineQueue(client: InventoryClient): Promise<SyncSummary> {
  const running = inFlightSync;
  if (running) {
    await running.catch(() => undefined);
  }
  return syncOfflineQueue(client);
}

async function replayQueue(client: InventoryClient): Promise<SyncSummary> {
  const scans = (await getQueuedScans())
    .filter((scan): scan is QueuedScan & { id: number } => typeof scan.id === 'number' && !scan.rejected)
    .sort((a, b) => a.id - b.id);
  const summary: SyncSummary = { successCount: 0, failedCount: 0, rejectedCount: 0, halted: false, errors: [] };

  for (const scan of scans) {
    if (!scan.mutationId) {
      // Rows queued before keys existed get one now, persisted before the first send.
      scan.mutationId = newMutationId();
      await putScan(scan);
    }
    try {
      await client.scanBarcode(
        scan.value,
        scan.context,
        scan.amount,
        scan.actualQuantity,
        scan.tenantId,
        scan.locationId,
        scan.actorId,
        scan.mutationId
      );
    } catch (err: any) {
      summary.failedCount++;
      summary.errors.push(`Scan ${scan.value} failed: ${err?.message}`);
      if (isPermanentRejection(err)) {
        summary.rejectedCount++;
        await putScan({
          ...scan,
          rejected: { status: err.status, message: String(err?.message ?? ''), at: new Date().toISOString() },
        });
        continue;
      }
      summary.halted = true;
      break;
    }
    await deleteScan(scan.id);
    summary.successCount++;
  }

  return summary;
}
