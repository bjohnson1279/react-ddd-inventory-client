import type { BackendType } from "./client";

export type StorageMode = "legacy" | "canonical";

export class CanonicalApiError extends Error {
  readonly status: number;
  readonly detail: string;

  constructor(status: number, detail: string) {
    super(`Canonical API ${status}: ${detail}`);
    this.name = "CanonicalApiError";
    this.status = status;
    this.detail = detail;
  }
}

export interface CanonicalStatus {
  storageMode: StorageMode;
  canonicalSchema: string;
}

export interface CanonicalStockBalance {
  tenantId?: string;
  tenant_id?: string;
  variantId?: string;
  variant_id?: string;
  locationId?: string;
  location_id?: string;
  sku?: string;
  quantity: string | number;
  version: number;
}

export interface CanonicalAccountingPeriod {
  tenantId?: string;
  tenant_id?: string;
  id: string;
  name: string;
  startDate?: string;
  start_date?: string;
  endDate?: string;
  end_date?: string;
  status: string;
  closedAt?: string | null;
  closed_at?: string | null;
  closedBy?: string | null;
  closed_by?: string | null;
}

export interface CanonicalCostLayer {
  id: string;
  variantId?: string;
  variant_id?: string;
  locationId?: string;
  location_id?: string;
  method: string;
  initialQuantity?: string | number;
  initial_quantity?: string | number;
  remainingQuantity?: string | number;
  remaining_quantity?: string | number;
  unitCostCents?: number;
  unit_cost_cents?: number;
  currency: string;
}

export interface CanonicalCostConsumption {
  consumedQuantity?: string | number;
  consumed_quantity?: string | number;
  totalCostCents?: number;
  total_cost_cents?: number;
  allocations: Array<Record<string, unknown>>;
}

export interface CanonicalSerial {
  id: string;
  variantId?: string;
  variant_id?: string;
  serialNumber?: string;
  serial_number?: string;
  locationId?: string | null;
  location_id?: string | null;
  lotId?: string | null;
  lot_id?: string | null;
  status: string;
}

export interface CanonicalPurchaseOrder {
  id: string;
  poNumber?: string;
  po_number?: string;
  supplierId?: string;
  supplier_id?: string;
  locationId?: string;
  location_id?: string;
  status: string;
  currency: string;
  lines: Array<Record<string, unknown>>;
}

export interface CanonicalTransfer {
  id: string;
  fromLocationId?: string;
  from_location_id?: string;
  toLocationId?: string;
  to_location_id?: string;
  status: string;
  lines: Array<Record<string, unknown>>;
}

export function resolveCanonicalBaseUrl(backendType: BackendType): string {
  const override =
    typeof window !== "undefined"
      ? window.localStorage.getItem("canonical_api_url")
      : null;
  if (override && override.trim()) {
    return override.trim().replace(/\/+$/, "");
  }

  switch (backendType) {
    case "express":
      return (
        import.meta.env.VITE_EXPRESS_API_URL || "http://localhost:5000"
      ).replace(/\/+$/, "");
    case "laravel":
      return (
        import.meta.env.VITE_LARAVEL_API_URL || "http://localhost:8000"
      ).replace(/\/+$/, "");
    case "python":
      return (
        import.meta.env.VITE_PYTHON_API_URL || "http://localhost:8001"
      ).replace(/\/+$/, "");
    case "graphql":
    default: {
      const gqlUrl =
        import.meta.env.VITE_GRAPHQL_HTTP_URL || "http://localhost:4000/graphql";
      return gqlUrl.replace(/\/graphql\/?$/, "").replace(/\/+$/, "");
    }
  }
}

export class CanonicalApiClient {
  private readonly backendType: BackendType;
  private readonly explicitBaseUrl?: string;

  constructor(backendType: BackendType, baseUrl?: string) {
    this.backendType = backendType;
    this.explicitBaseUrl = baseUrl ? baseUrl.replace(/\/+$/, "") : undefined;
  }

  get baseUrl(): string {
    return this.explicitBaseUrl ?? resolveCanonicalBaseUrl(this.backendType);
  }

  private getHeaders(tenantId?: string): Record<string, string> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    const token =
      typeof window !== "undefined"
        ? window.localStorage.getItem("auth_token")
        : null;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const activeTenant =
      tenantId ??
      (typeof window !== "undefined"
        ? window.localStorage.getItem("auth_tenant")
        : null);
    if (activeTenant) {
      headers["X-Tenant-Id"] = activeTenant;
    }
    return headers;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    body?: Record<string, unknown>,
    tenantId?: string,
  ): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api/v1/canonical${path}`, {
      method,
      headers: this.getHeaders(tenantId),
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { detail: text };
      }
    }
    if (!res.ok) {
      const obj = (parsed ?? {}) as Record<string, unknown>;
      const detail =
        (typeof obj.detail === "string" && obj.detail) ||
        (typeof obj.error === "string" && obj.error) ||
        res.statusText ||
        "Request failed";
      throw new CanonicalApiError(res.status, detail);
    }
    return parsed as T;
  }

  getStatus(tenantId?: string): Promise<CanonicalStatus> {
    return this.request<CanonicalStatus>("GET", "/status", undefined, tenantId);
  }

  upsertTenant(
    payload: { name: string; locationId?: string; locationName?: string },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/tenants", payload, tenantId);
  }

  upsertVariant(
    payload: {
      productId: string;
      productName: string;
      variantId: string;
      sku: string;
      priceCents: number;
      currency?: string;
      primaryBarcode?: string;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/catalog/variants", payload, tenantId);
  }

  getStockBySku(
    sku: string,
    locationId: string,
    tenantId?: string,
  ): Promise<CanonicalStockBalance> {
    return this.request<CanonicalStockBalance>(
      "GET",
      `/stock/sku/${encodeURIComponent(sku)}/${encodeURIComponent(locationId)}`,
      undefined,
      tenantId,
    );
  }

  receiveStock(
    payload: {
      variantId: string;
      locationId: string;
      quantity: number;
      mutationId: string;
    },
    tenantId?: string,
  ): Promise<CanonicalStockBalance> {
    return this.request<CanonicalStockBalance>(
      "POST",
      "/stock/receive",
      payload,
      tenantId,
    );
  }

  dispatchStock(
    payload: {
      variantId: string;
      locationId: string;
      quantity: number;
      mutationId: string;
      expectedVersion?: number;
    },
    tenantId?: string,
  ): Promise<CanonicalStockBalance> {
    return this.request<CanonicalStockBalance>(
      "POST",
      "/stock/dispatch",
      payload,
      tenantId,
    );
  }

  postJournal(
    payload: {
      journalId: string;
      entryDate: string;
      description: string;
      lines: Array<{
        accountCode: string;
        accountName: string;
        accountCategory: string;
        side: "DEBIT" | "CREDIT";
        amountCents: number;
      }>;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/journals", payload, tenantId);
  }

  getJournal(
    journalId: string,
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request(
      "GET",
      `/journals/${encodeURIComponent(journalId)}`,
      undefined,
      tenantId,
    );
  }

  appendOutbox(
    payload: {
      streamId: string;
      aggregateType: string;
      aggregateId: string;
      eventType: string;
      payload: Record<string, unknown>;
      eventId?: string;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/outbox", payload, tenantId);
  }

  checkPermission(
    userId: string,
    permissionId: string,
    tenantId?: string,
  ): Promise<{ allowed: boolean }> {
    return this.request(
      "GET",
      `/identity/users/${encodeURIComponent(userId)}/permissions/${encodeURIComponent(permissionId)}`,
      undefined,
      tenantId,
    );
  }

  // --- Migration 0004 Extended Feature Stores ---

  createPeriod(
    payload: { id: string; name: string; startDate: string; endDate: string },
    tenantId?: string,
  ): Promise<CanonicalAccountingPeriod> {
    return this.request("POST", "/periods", payload, tenantId);
  }

  closePeriod(
    periodId: string,
    closedBy: string,
    tenantId?: string,
  ): Promise<CanonicalAccountingPeriod> {
    return this.request(
      "POST",
      `/periods/${encodeURIComponent(periodId)}/close`,
      { closedBy },
      tenantId,
    );
  }

  getPeriod(
    periodId: string,
    tenantId?: string,
  ): Promise<CanonicalAccountingPeriod> {
    return this.request(
      "GET",
      `/periods/${encodeURIComponent(periodId)}`,
      undefined,
      tenantId,
    );
  }

  addCostLayer(
    payload: {
      id: string;
      variantId: string;
      locationId: string;
      quantity: number;
      unitCostCents: number;
      currency?: string;
      method?: string;
    },
    tenantId?: string,
  ): Promise<CanonicalCostLayer> {
    return this.request("POST", "/cost-layers", payload, tenantId);
  }

  consumeCostLayers(
    payload: {
      variantId: string;
      locationId: string;
      quantity: number;
      method?: string;
    },
    tenantId?: string,
  ): Promise<CanonicalCostConsumption> {
    return this.request("POST", "/cost-layers/consume", payload, tenantId);
  }

  upsertLot(
    payload: {
      id: string;
      variantId: string;
      locationId: string;
      lotNumber: string;
      quantity: number;
      status?: string;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/lots", payload, tenantId);
  }

  registerSerial(
    payload: {
      id: string;
      variantId: string;
      serialNumber: string;
      locationId?: string;
      lotId?: string;
      status?: string;
      unitCostCents?: number;
      currency?: string;
    },
    tenantId?: string,
  ): Promise<CanonicalSerial> {
    return this.request("POST", "/serials", payload, tenantId);
  }

  getSerial(
    serialNumber: string,
    tenantId?: string,
  ): Promise<CanonicalSerial> {
    return this.request(
      "GET",
      `/serials/${encodeURIComponent(serialNumber)}`,
      undefined,
      tenantId,
    );
  }

  setKitComponent(
    payload: {
      kitVariantId: string;
      componentVariantId: string;
      quantity: number;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/kits/components", payload, tenantId);
  }

  listKitComponents(
    kitVariantId: string,
    tenantId?: string,
  ): Promise<Array<Record<string, unknown>>> {
    return this.request(
      "GET",
      `/kits/${encodeURIComponent(kitVariantId)}/components`,
      undefined,
      tenantId,
    );
  }

  upsertSupplier(
    payload: {
      id: string;
      code: string;
      name: string;
      email?: string;
      currency?: string;
      active?: boolean;
    },
    tenantId?: string,
  ): Promise<Record<string, unknown>> {
    return this.request("POST", "/suppliers", payload, tenantId);
  }

  createPurchaseOrder(
    payload: {
      id: string;
      supplierId: string;
      locationId: string;
      poNumber: string;
      currency?: string;
      status?: string;
      lines: Array<Record<string, unknown>>;
    },
    tenantId?: string,
  ): Promise<CanonicalPurchaseOrder> {
    return this.request("POST", "/purchase-orders", payload, tenantId);
  }

  receivePurchaseOrderLine(
    poId: string,
    payload: { variantId: string; quantity: number },
    tenantId?: string,
  ): Promise<CanonicalPurchaseOrder> {
    return this.request(
      "POST",
      `/purchase-orders/${encodeURIComponent(poId)}/receive`,
      payload,
      tenantId,
    );
  }

  getPurchaseOrder(
    poId: string,
    tenantId?: string,
  ): Promise<CanonicalPurchaseOrder> {
    return this.request(
      "GET",
      `/purchase-orders/${encodeURIComponent(poId)}`,
      undefined,
      tenantId,
    );
  }

  createTransfer(
    payload: {
      id: string;
      fromLocationId: string;
      toLocationId: string;
      status?: string;
      lines: Array<Record<string, unknown>>;
    },
    tenantId?: string,
  ): Promise<CanonicalTransfer> {
    return this.request("POST", "/transfers", payload, tenantId);
  }

  receiveTransferLine(
    transferId: string,
    payload: { variantId: string; quantity: number },
    tenantId?: string,
  ): Promise<CanonicalTransfer> {
    return this.request(
      "POST",
      `/transfers/${encodeURIComponent(transferId)}/receive`,
      payload,
      tenantId,
    );
  }

  getTransfer(
    transferId: string,
    tenantId?: string,
  ): Promise<CanonicalTransfer> {
    return this.request(
      "GET",
      `/transfers/${encodeURIComponent(transferId)}`,
      undefined,
      tenantId,
    );
  }
}
