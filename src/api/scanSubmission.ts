import { InventoryClient } from "./client";
import { isNetworkError, newMutationId } from "./idempotency";
import { addScanToQueue, deleteScan, drainOfflineQueue, getQueuedScans, QueuedScan } from "./offlineQueue";

export type ScanInput = Omit<QueuedScan, "id" | "timestamp" | "rejected" | "mutationId">;

export type ScanSubmission =
  | { outcome: "sent"; mutationId: string; result: unknown; viaQueue?: false }
  /** Sent through the offline queue, after the scans queued before it; the queue replay keeps no response body. */
  | { outcome: "sent"; mutationId: string; result: undefined; viaQueue: true }
  | {
      outcome: "queued";
      mutationId: string;
      reason: "offline" | "network-error" | "behind-queue";
      error?: unknown;
    };

/** A scan the server rejected while it was replayed from the queue, raised like a direct HTTP error. */
export class QueuedScanRejectedError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "QueuedScanRejectedError";
  }
}

/** How many times one submission re-drains when a concurrent sync read the queue before this scan was added. */
const MAX_DRAIN_PASSES = 3;

async function hasPendingQueuedScans(): Promise<boolean> {
  return (await getQueuedScans()).some((scan) => !scan.rejected);
}

/**
 * Submits one scan under a single idempotency key.
 *
 * - Offline: the scan goes straight to the offline queue.
 * - Online with scans still waiting in the queue (not counting permanently rejected ones): the scan joins the
 *   back of the queue and the queue is replayed oldest first, so it can never be applied ahead of scans made
 *   earlier on this device. If replay halts before reaching it, it stays queued ("behind-queue").
 * - Online with an empty queue: the scan is sent. If the request fails without an HTTP answer (network error,
 *   abort, timeout), it is queued under the same key. If the first attempt did reach the server, the later
 *   replay is answered from the recorded outcome instead of being applied twice.
 * - Any HTTP error (4xx/5xx) on a direct send is rethrown: the server answered, so the caller shows it.
 *   A permanent rejection during queue replay is raised as QueuedScanRejectedError and the row is removed.
 */
export async function submitScan(
  client: InventoryClient,
  scan: ScanInput,
  online: boolean,
): Promise<ScanSubmission> {
  const mutationId = newMutationId();
  if (!online) {
    await addScanToQueue({ ...scan, mutationId });
    return { outcome: "queued", mutationId, reason: "offline" };
  }
  if (await hasPendingQueuedScans()) {
    return submitBehindQueue(client, scan, mutationId);
  }
  try {
    const result = await client.scanBarcode(
      scan.value,
      scan.context,
      scan.amount,
      scan.actualQuantity,
      scan.tenantId,
      scan.locationId,
      scan.actorId,
      mutationId,
    );
    return { outcome: "sent", mutationId, result };
  } catch (err) {
    if (!isNetworkError(err)) throw err;
    await addScanToQueue({ ...scan, mutationId });
    return { outcome: "queued", mutationId, reason: "network-error", error: err };
  }
}

async function submitBehindQueue(
  client: InventoryClient,
  scan: ScanInput,
  mutationId: string,
): Promise<ScanSubmission> {
  const id = await addScanToQueue({ ...scan, mutationId });
  for (let pass = 0; pass < MAX_DRAIN_PASSES; pass++) {
    let halted: boolean;
    try {
      halted = (await drainOfflineQueue(client)).halted;
    } catch (err) {
      // The scan is safely queued; the next sync replays it in order.
      return { outcome: "queued", mutationId, reason: "behind-queue", error: err };
    }
    const row = (await getQueuedScans()).find((queued) => queued.id === id);
    if (!row) {
      return { outcome: "sent", mutationId, result: undefined, viaQueue: true };
    }
    if (row.rejected) {
      // The caller shows this error now, as it would for a direct send, so the row is not kept for review.
      await deleteScan(id);
      throw new QueuedScanRejectedError(row.rejected.message, row.rejected.status);
    }
    // A halted replay stopped at an earlier scan; draining again now would only fail the same way.
    if (halted) break;
  }
  return { outcome: "queued", mutationId, reason: "behind-queue" };
}
