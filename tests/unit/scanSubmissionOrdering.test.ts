import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InventoryClient } from "../../src/api/client";
import { addScanToQueue, getQueuedScans, type QueuedScan } from "../../src/api/offlineQueue";
import { QueuedScanRejectedError, submitScan } from "../../src/api/scanSubmission";

// In-memory stand-in for the IndexedDB store; replay logic is the real one from offlineQueue.ts.
const store = { rows: new Map<number, unknown>(), nextId: 1 };

function installFakeIndexedDb() {
  const request = <T>(fn: () => T) => {
    const req: { result?: T; onsuccess?: () => void; onerror?: () => void; error?: unknown } = {};
    queueMicrotask(() => {
      req.result = fn();
      req.onsuccess?.();
    });
    return req;
  };
  const objectStore = {
    add: (row: Record<string, unknown>) =>
      request(() => {
        const id = store.nextId++;
        store.rows.set(id, { ...row, id });
        return id;
      }),
    put: (row: { id: number }) => request(() => store.rows.set(row.id, { ...row })),
    delete: (id: number) => request(() => store.rows.delete(id)),
    getAll: () => request(() => [...store.rows.values()].map((r) => ({ ...(r as object) }))),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    transaction: () => {
      const tx: { objectStore: () => typeof objectStore; oncomplete?: () => void; onerror?: () => void } = {
        objectStore: () => objectStore,
      };
      setTimeout(() => tx.oncomplete?.(), 0);
      return tx;
    },
  };
  // The shared setup defines window.indexedDB as writable but not configurable, so assign rather than stub.
  (window as unknown as { indexedDB: unknown }).indexedDB = {
    open: () => {
      const req: { result?: unknown; onsuccess?: () => void } = {};
      queueMicrotask(() => {
        req.result = db;
        req.onsuccess?.();
      });
      return req;
    },
  };
}


const scan = {
  value: "SKU-1",
  context: "RECEIVING",
  amount: 1,
  actualQuantity: 0,
  tenantId: "t1",
  locationId: "loc1",
  actorId: "a1",
};

function httpError(status: number, message = `HTTP ${status}`) {
  return Object.assign(new Error(message), { status });
}

function clientRecording(respond: (value: string, key: string) => unknown = () => ({ ok: true })) {
  const sent: string[] = [];
  const client = {
    scanBarcode: vi.fn(async (value: string, ...rest: unknown[]) => {
      sent.push(value);
      const result = respond(value, rest[rest.length - 1] as string);
      if (result instanceof Error) throw result;
      return result;
    }),
  } as unknown as InventoryClient;
  return { client, sent };
}

const originalIndexedDb = window.indexedDB;

afterEach(() => {
  (window as unknown as { indexedDB: unknown }).indexedDB = originalIndexedDb;
});

beforeEach(() => {
  store.rows.clear();
  store.nextId = 1;
  installFakeIndexedDb();
});

describe("submitScan ordering behind the offline queue", () => {
  it("sends directly when the queue is empty", async () => {
    const { client, sent } = clientRecording();
    const res = await submitScan(client, scan, true);
    expect(res).toMatchObject({ outcome: "sent", result: { ok: true } });
    expect(sent).toEqual(["SKU-1"]);
    expect(await getQueuedScans()).toHaveLength(0);
  });

  it("replays earlier queued scans before an online scan", async () => {
    await addScanToQueue({ ...scan, value: "OLD-1", mutationId: "k1" });
    await addScanToQueue({ ...scan, value: "OLD-2", mutationId: "k2" });
    const { client, sent } = clientRecording();

    const res = await submitScan(client, scan, true);

    expect(res).toMatchObject({ outcome: "sent", viaQueue: true });
    expect(sent).toEqual(["OLD-1", "OLD-2", "SKU-1"]);
    expect(await getQueuedScans()).toHaveLength(0);
  });

  it("keeps the online scan queued when replay halts on an earlier scan", async () => {
    await addScanToQueue({ ...scan, value: "OLD-1", mutationId: "k1" });
    const { client, sent } = clientRecording((value) => (value === "OLD-1" ? httpError(503) : { ok: true }));

    const res = await submitScan(client, scan, true);

    expect(res).toMatchObject({ outcome: "queued", reason: "behind-queue" });
    expect(sent).toEqual(["OLD-1"]);
    const queued = (await getQueuedScans()) as QueuedScan[];
    expect(queued.map((q) => q.value)).toEqual(["OLD-1", "SKU-1"]);
    expect(queued[1].mutationId).toBe(res.mutationId);
  });

  it("does not wait behind scans that were permanently rejected", async () => {
    await addScanToQueue({ ...scan, value: "BAD", mutationId: "k1" });
    const bad = store.rows.get(1) as QueuedScan;
    store.rows.set(1, { ...bad, rejected: { status: 422, message: "nope", at: "x" } });
    const { client, sent } = clientRecording();

    const res = await submitScan(client, scan, true);

    expect(res).toMatchObject({ outcome: "sent", result: { ok: true } });
    expect(sent).toEqual(["SKU-1"]);
  });

  it("raises a permanent rejection of the online scan during replay and drops its row", async () => {
    await addScanToQueue({ ...scan, value: "OLD-1", mutationId: "k1" });
    const { client, sent } = clientRecording((value) => (value === "SKU-1" ? httpError(422, "bad scan") : { ok: true }));

    const err = await submitScan(client, scan, true).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(QueuedScanRejectedError);
    expect(err).toMatchObject({ status: 422, message: "bad scan" });
    expect(sent).toEqual(["OLD-1", "SKU-1"]);
    expect(await getQueuedScans()).toHaveLength(0);
  });

  it("queues under the same key on a network error when the queue is empty", async () => {
    const { client } = clientRecording(() => new TypeError("Failed to fetch"));
    const res = await submitScan(client, scan, true);
    expect(res).toMatchObject({ outcome: "queued", reason: "network-error" });
    const queued = (await getQueuedScans()) as QueuedScan[];
    expect(queued[0].mutationId).toBe(res.mutationId);
  });
});
