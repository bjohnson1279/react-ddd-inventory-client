import { InventoryClient } from "./client";
import { isNetworkError, newMutationId } from "./idempotency";
import { addScanToQueue, QueuedScan } from "./offlineQueue";

export type ScanInput = Omit<QueuedScan, "id" | "timestamp" | "rejected" | "mutationId">;

export type ScanSubmission =
  | { outcome: "sent"; mutationId: string; result: unknown }
  | { outcome: "queued"; mutationId: string; reason: "offline" | "network-error"; error?: unknown };

/**
 * Submits one scan under a single idempotency key.
 *
 * - Offline: the scan goes straight to the offline queue.
 * - Online: the scan is sent. If the request fails without an HTTP answer (network error, abort, timeout),
 *   it is queued under the same key. If the first attempt did reach the server, the later replay is
 *   answered from the recorded outcome instead of being applied twice.
 * - Any HTTP error (4xx/5xx) is rethrown: the server answered, so the caller shows it.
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
