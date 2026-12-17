import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  addScanToQueue,
  getQueuedScans,
  syncOfflineQueue,
  QueuedScan,
} from "../../src/api/offlineQueue";
import { isPermanentRejection } from "../../src/api/idempotency";

/** Minimal in-memory IndexedDB: one object store, async request callbacks. */
function installFakeIndexedDb() {
  const rows = new Map<number, QueuedScan>();
  let nextId = 1;
  const later = (fn: () => void) => setTimeout(fn, 0);
  const request = (run: () => unknown) => {
    const req: any = { onsuccess: null, onerror: null, result: undefined };
    later(() => {
      req.result = run();
      req.onsuccess?.();
    });
    return req;
  };
  const store = {
    add: (row: QueuedScan) =>
      request(() => {
        const id = nextId++;
        rows.set(id, structuredClone({ ...row, id }));
        return id;
      }),
    put: (row: QueuedScan) =>
      request(() => {
        rows.set(row.id!, structuredClone(row));
        return row.id;
      }),
    // Deliberately unordered, so the client has to sort.
    getAll: () => request(() => [...rows.values()].reverse().map((r) => structuredClone(r))),
    delete: (id: number) => request(() => rows.delete(id)),
  };
  const db = {
    objectStoreNames: { contains: () => true },
    createObjectStore: vi.fn(),
    transaction: () => {
      const tx: any = { objectStore: () => store, oncomplete: null, onerror: null };
      later(() => later(() => tx.oncomplete?.()));
      return tx;
    },
  };
  global.indexedDB = {
    open: () => {
      const req: any = { result: db, onsuccess: null, onerror: null, onupgradeneeded: null };
      later(() => req.onsuccess?.());
      return req;
    },
  } as any;
  return {
    rows,
    seed(row: Omit<QueuedScan, "id">) {
      const id = nextId++;
      rows.set(id, { ...row, id });
      return id;
    },
  };
}

const scan = (value: string, extra: Partial<QueuedScan> = {}) => ({
  value,
  context: "receiving",
  amount: 1,
  actualQuantity: 1,
  tenantId: "t-1",
  locationId: "loc-1",
  actorId: "act-1",
  ...extra,
});

const httpError = (status: number, message = `HTTP ${status}`) =>
  Object.assign(new Error(message), { status });

describe("offline scan replay", () => {
  let db: ReturnType<typeof installFakeIndexedDb>;

  beforeEach(() => {
    db = installFakeIndexedDb();
  });

  it("fixes a key at enqueue time and replays oldest first, one at a time, under that key", async () => {
    await addScanToQueue(scan("A"));
    await addScanToQueue(scan("B"));
    await addScanToQueue(scan("C"));
    const queuedKeys = (await getQueuedScans())
      .sort((a, b) => a.id! - b.id!)
      .map((s) => s.mutationId);

    let active = 0;
    let maxActive = 0;
    const calls: [string, string][] = [];
    const client = {
      scanBarcode: vi.fn(async (value: string, ...rest: any[]) => {
        active++;
        maxActive = Math.max(maxActive, active);
        await new Promise((r) => setTimeout(r, 1));
        calls.push([value, rest[6]]);
        active--;
        return { replayed: false };
      }),
    } as any;

    const summary = await syncOfflineQueue(client);

    expect(summary).toEqual({ successCount: 3, failedCount: 0, rejectedCount: 0, halted: false, errors: [] });
    expect(calls.map((c) => c[0])).toEqual(["A", "B", "C"]);
    expect(calls.map((c) => c[1])).toEqual(queuedKeys);
    expect(new Set(queuedKeys).size).toBe(3);
    expect(maxActive).toBe(1);
    expect(db.rows.size).toBe(0);
  });

  it("stops at a transient failure and retries that scan with the same key next time", async () => {
    await addScanToQueue(scan("A"));
    await addScanToQueue(scan("B"));
    await addScanToQueue(scan("C"));

    const keysSent: Record<string, string[]> = {};
    let failB = true;
    const client = {
      scanBarcode: vi.fn(async (value: string, ...rest: any[]) => {
        (keysSent[value] ??= []).push(rest[6]);
        if (value === "B" && failB) throw new TypeError("Failed to fetch");
        return {};
      }),
    } as any;

    const first = await syncOfflineQueue(client);
    expect(first.successCount).toBe(1);
    expect(first.failedCount).toBe(1);
    expect(first.halted).toBe(true);
    expect(first.errors).toEqual(["Scan B failed: Failed to fetch"]);
    expect(keysSent.C).toBeUndefined();
    expect((await getQueuedScans()).map((s) => s.value).sort()).toEqual(["B", "C"]);

    failB = false;
    const second = await syncOfflineQueue(client);
    expect(second).toMatchObject({ successCount: 2, failedCount: 0, halted: false });
    expect(keysSent.B).toHaveLength(2);
    expect(keysSent.B[0]).toBe(keysSent.B[1]);
    expect(db.rows.size).toBe(0);
  });

  it.each([409, 429, 500, 503, 408])("treats HTTP %i as transient and keeps order", async (status) => {
    await addScanToQueue(scan("A"));
    await addScanToQueue(scan("B"));
    const client = {
      scanBarcode: vi.fn(async (value: string) => {
        if (value === "A") throw httpError(status);
        return {};
      }),
    } as any;

    const summary = await syncOfflineQueue(client);

    expect(summary).toMatchObject({ successCount: 0, failedCount: 1, rejectedCount: 0, halted: true });
    expect(client.scanBarcode).toHaveBeenCalledTimes(1);
    expect(db.rows.size).toBe(2);
  });

  it.each([400, 403, 404, 422])("sets aside a scan rejected with HTTP %i and keeps going", async (status) => {
    await addScanToQueue(scan("BAD"));
    await addScanToQueue(scan("GOOD"));
    const client = {
      scanBarcode: vi.fn(async (value: string) => {
        if (value === "BAD") throw httpError(status, "Unknown barcode");
        return {};
      }),
    } as any;

    const summary = await syncOfflineQueue(client);
    expect(summary).toMatchObject({ successCount: 1, failedCount: 1, rejectedCount: 1, halted: false });
    expect(summary.errors).toEqual(["Scan BAD failed: Unknown barcode"]);

    const [left] = await getQueuedScans();
    expect(left.value).toBe("BAD");
    expect(left.rejected).toMatchObject({ status, message: "Unknown barcode" });

    // A rejected scan is not resent on later syncs.
    client.scanBarcode.mockClear();
    const again = await syncOfflineQueue(client);
    expect(again).toMatchObject({ successCount: 0, failedCount: 0 });
    expect(client.scanBarcode).not.toHaveBeenCalled();
  });

  it("gives a keyless row from an older client a key and persists it before sending", async () => {
    db.seed({ ...scan("OLD"), timestamp: "2025-01-01" });
    const client = {
      scanBarcode: vi.fn(async () => {
        throw new TypeError("offline");
      }),
    } as any;

    await syncOfflineQueue(client);
    const [row] = await getQueuedScans();
    expect(row.mutationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(client.scanBarcode.mock.calls[0][7]).toBe(row.mutationId);
  });

  it("shares one run between concurrent sync calls", async () => {
    await addScanToQueue(scan("A"));
    const client = { scanBarcode: vi.fn(async () => ({})) } as any;

    const [one, two] = await Promise.all([syncOfflineQueue(client), syncOfflineQueue(client)]);

    expect(one).toBe(two);
    expect(client.scanBarcode).toHaveBeenCalledTimes(1);
  });

  it("returns an empty summary for an empty queue", async () => {
    const client = { scanBarcode: vi.fn() } as any;
    expect(await syncOfflineQueue(client)).toEqual({
      successCount: 0, failedCount: 0, rejectedCount: 0, halted: false, errors: [],
    });
    expect(client.scanBarcode).not.toHaveBeenCalled();
  });

  it("classifies only 400/403/404/422 as permanent", () => {
    expect([400, 403, 404, 422].every((s) => isPermanentRejection(httpError(s)))).toBe(true);
    expect([401, 408, 409, 429, 500].some((s) => isPermanentRejection(httpError(s)))).toBe(false);
    expect(isPermanentRejection(new TypeError("Failed to fetch"))).toBe(false);
    expect(isPermanentRejection(null)).toBe(false);
  });
});
