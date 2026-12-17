import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitScan } from "../../src/api/scanSubmission";
import { addScanToQueue } from "../../src/api/offlineQueue";
import { isNetworkError } from "../../src/api/idempotency";

// An empty queue: these cases cover the direct-send path. Ordering behind queued scans is in scanSubmissionOrdering.test.ts.
vi.mock("../../src/api/offlineQueue", () => ({
  addScanToQueue: vi.fn(),
  getQueuedScans: vi.fn().mockResolvedValue([]),
  deleteScan: vi.fn(),
  drainOfflineQueue: vi.fn(),
}));

const scan = {
  value: "SKU-1",
  context: "receiving",
  amount: 2,
  actualQuantity: 0,
  tenantId: "t-1",
  locationId: "loc-1",
  actorId: "act-1",
};
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const keySent = (client: { scanBarcode: ReturnType<typeof vi.fn> }) => client.scanBarcode.mock.calls[0][7];

describe("submitScan", () => {
  beforeEach(() => {
    vi.mocked(addScanToQueue).mockReset().mockResolvedValue(1);
  });

  it("sends online scans under a fresh key and does not queue them", async () => {
    const client = { scanBarcode: vi.fn().mockResolvedValue({ quantity: 5 }) };
    const res = await submitScan(client as any, scan, true);

    expect(res).toMatchObject({ outcome: "sent", result: { quantity: 5 } });
    expect(client.scanBarcode).toHaveBeenCalledWith("SKU-1", "receiving", 2, 0, "t-1", "loc-1", "act-1", res.mutationId);
    expect(res.mutationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(addScanToQueue).not.toHaveBeenCalled();
  });

  it("queues offline scans without calling the server", async () => {
    const client = { scanBarcode: vi.fn() };
    const res = await submitScan(client as any, scan, false);

    expect(res).toMatchObject({ outcome: "queued", reason: "offline" });
    expect(client.scanBarcode).not.toHaveBeenCalled();
    expect(addScanToQueue).toHaveBeenCalledWith({ ...scan, mutationId: res.mutationId });
  });

  it.each([
    ["a failed fetch", new TypeError("Failed to fetch")],
    ["an abort", Object.assign(new Error("aborted"), { name: "AbortError" })],
    ["a timeout", Object.assign(new Error("timed out"), { name: "TimeoutError" })],
  ])("queues the scan under the key it was sent with after %s", async (_label, error) => {
    const client = { scanBarcode: vi.fn().mockRejectedValue(error) };
    const res = await submitScan(client as any, scan, true);

    expect(res).toMatchObject({ outcome: "queued", reason: "network-error", error });
    expect(addScanToQueue).toHaveBeenCalledTimes(1);
    expect(addScanToQueue).toHaveBeenCalledWith({ ...scan, mutationId: keySent(client) });
    expect(res.mutationId).toBe(keySent(client));
  });

  it.each([400, 409, 422, 500, 503])("rethrows an HTTP %i without queueing", async (status) => {
    const err = httpError(status);
    const client = { scanBarcode: vi.fn().mockRejectedValue(err) };

    await expect(submitScan(client as any, scan, true)).rejects.toBe(err);
    expect(addScanToQueue).not.toHaveBeenCalled();
  });

  it("rethrows a GraphQL error that carries no HTTP status", async () => {
    const err = new Error("Insufficient stock");
    const client = { scanBarcode: vi.fn().mockRejectedValue(err) };

    await expect(submitScan(client as any, scan, true)).rejects.toBe(err);
    expect(addScanToQueue).not.toHaveBeenCalled();
  });

  it("propagates a queue write failure after a network error instead of dropping it silently", async () => {
    vi.mocked(addScanToQueue).mockRejectedValue(new Error("QuotaExceededError"));
    const client = { scanBarcode: vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) };

    await expect(submitScan(client as any, scan, true)).rejects.toThrow("QuotaExceededError");
  });

  it("uses a new key for each separate scan", async () => {
    const client = { scanBarcode: vi.fn().mockResolvedValue({}) };
    const a = await submitScan(client as any, scan, true);
    const b = await submitScan(client as any, scan, true);
    expect(a.mutationId).not.toBe(b.mutationId);
  });
});

describe("isNetworkError", () => {
  it("is true only for errors without an HTTP answer", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isNetworkError(Object.assign(new TypeError("x"), { status: 502 }))).toBe(false);
    expect(isNetworkError(httpError(503))).toBe(false);
    expect(isNetworkError(new Error("Insufficient stock"))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
    expect(isNetworkError(undefined)).toBe(false);
  });
});
