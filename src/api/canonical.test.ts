import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  CanonicalApiClient,
  CanonicalApiError,
  resolveCanonicalBaseUrl,
} from "./canonical";

describe("CanonicalApiClient", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    window.localStorage.clear();
    fetchMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves default base URLs for all 4 backends and respects localStorage override", () => {
    expect(resolveCanonicalBaseUrl("graphql")).toBe("http://localhost:4000");
    expect(resolveCanonicalBaseUrl("express")).toBe("http://localhost:5000");
    expect(resolveCanonicalBaseUrl("laravel")).toBe("http://localhost:8000");
    expect(resolveCanonicalBaseUrl("python")).toBe("http://localhost:8001");

    window.localStorage.setItem("canonical_api_url", "http://127.0.0.1:9999/");
    expect(resolveCanonicalBaseUrl("python")).toBe("http://127.0.0.1:9999");
  });

  it("sends Authorization and X-Tenant-Id headers and covers all canonical endpoints", async () => {
    window.localStorage.setItem("auth_token", "jwt-token-123");
    window.localStorage.setItem("auth_tenant", "tenant-alpha");

    fetchMock.mockImplementation(async () => ({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => JSON.stringify({ ok: true }),
    }));

    const client = new CanonicalApiClient("python", "http://127.0.0.1:8001/");
    expect(client.baseUrl).toBe("http://127.0.0.1:8001");

    await client.getStatus();
    await client.upsertTenant({ name: "Alpha", locationId: "loc-1", locationName: "Main" });
    await client.upsertVariant({
      productId: "p-1",
      productName: "Widget",
      variantId: "v-1",
      sku: "SKU-1",
      priceCents: 500,
    });
    await client.getStockBySku("SKU-1", "loc-1");
    await client.receiveStock({ variantId: "v-1", locationId: "loc-1", quantity: 10, mutationId: "m-1" });
    await client.dispatchStock({ variantId: "v-1", locationId: "loc-1", quantity: 3, mutationId: "m-2", expectedVersion: 1 });
    await client.postJournal({
      journalId: "j-1",
      entryDate: "2026-12-04",
      description: "Test",
      lines: [
        { accountCode: "1000", accountName: "Cash", accountCategory: "ASSET", side: "DEBIT", amountCents: 100 },
        { accountCode: "4000", accountName: "Rev", accountCategory: "REVENUE", side: "CREDIT", amountCents: 100 },
      ],
    });
    await client.getJournal("j-1");
    await client.appendOutbox({
      streamId: "s-1",
      aggregateType: "Stock",
      aggregateId: "v-1",
      eventType: "Received",
      payload: { qty: 10 },
    });
    await client.checkPermission("u-1", "inventory:write");

    // Migration 0004 endpoints
    await client.createPeriod({ id: "per-1", name: "Q4", startDate: "2026-10-01", endDate: "2026-12-31" });
    await client.closePeriod("per-1", "u-admin");
    await client.getPeriod("per-1");
    await client.addCostLayer({ id: "cl-1", variantId: "v-1", locationId: "loc-1", quantity: 5, unitCostCents: 100 });
    await client.consumeCostLayers({ variantId: "v-1", locationId: "loc-1", quantity: 2, method: "FIFO" });
    await client.upsertLot({ id: "lot-1", variantId: "v-1", locationId: "loc-1", lotNumber: "L-1", quantity: 5 });
    await client.registerSerial({ id: "sn-1", variantId: "v-1", serialNumber: "SN-1", locationId: "loc-1" });
    await client.getSerial("SN-1");
    await client.setKitComponent({ kitVariantId: "v-kit", componentVariantId: "v-1", quantity: 2 });
    await client.listKitComponents("v-kit");
    await client.upsertSupplier({ id: "sup-1", code: "ACME", name: "Acme" });
    await client.createPurchaseOrder({ id: "po-1", supplierId: "sup-1", locationId: "loc-1", poNumber: "PO-1", lines: [] });
    await client.receivePurchaseOrderLine("po-1", { variantId: "v-1", quantity: 5 });
    await client.getPurchaseOrder("po-1");
    await client.createTransfer({ id: "tr-1", fromLocationId: "loc-1", toLocationId: "loc-2", lines: [] });
    await client.receiveTransferLine("tr-1", { variantId: "v-1", quantity: 5 });
    await client.getTransfer("tr-1");

    expect(fetchMock).toHaveBeenCalledTimes(27);
    const [firstUrl, firstInit] = fetchMock.mock.calls[0];
    expect(firstUrl).toBe("http://127.0.0.1:8001/api/v1/canonical/status");
    expect(firstInit.headers.Authorization).toBe("Bearer jwt-token-123");
    expect(firstInit.headers["X-Tenant-Id"]).toBe("tenant-alpha");
  });

  it("throws CanonicalApiError on JSON, error-field, and non-JSON error responses", async () => {
    const client = new CanonicalApiClient("express", "http://localhost:5000");

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      text: async () => JSON.stringify({ detail: "Canonical storage disabled" }),
    });
    await expect(client.getStatus()).rejects.toThrow(CanonicalApiError);

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 409,
      statusText: "Conflict",
      text: async () => JSON.stringify({ error: "Insufficient cost layers" }),
    });
    await expect(
      client.consumeCostLayers({ variantId: "v-1", locationId: "loc-1", quantity: 99 }),
    ).rejects.toThrow("Canonical API 409: Insufficient cost layers");

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: async () => "plain error text",
    });
    await expect(client.getSerial("SN-X")).rejects.toThrow(
      "Canonical API 500: plain error text",
    );

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: "Not Found",
      text: async () => "",
    });
    await expect(client.getPeriod("missing")).rejects.toThrow(
      "Canonical API 404: Not Found",
    );
  });
});
