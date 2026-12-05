import React, { useEffect, useMemo, useState } from "react";
import { useInventory } from "../api/client";
import {
  CanonicalAccountingPeriod,
  CanonicalApiClient,
  CanonicalSerial,
  CanonicalStatus,
  CanonicalStockBalance,
} from "../api/canonical";

interface CanonicalWorkspacePanelProps {
  tenantId: string;
  locationId?: string;
}

export const CanonicalWorkspacePanel: React.FC<CanonicalWorkspacePanelProps> = ({
  tenantId,
  locationId = "loc-1",
}) => {
  const {
    backendType,
    storageMode = "canonical",
    setStorageMode,
    canonicalClient,
  } = useInventory();

  const api = useMemo(
    () => canonicalClient ?? new CanonicalApiClient(backendType),
    [canonicalClient, backendType],
  );

  const [status, setStatus] = useState<CanonicalStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Catalog & Stock form state
  const [productId, setProductId] = useState("prod-canon-1");
  const [productName, setProductName] = useState("Canonical Widget");
  const [variantId, setVariantId] = useState("var-canon-1");
  const [sku, setSku] = useState("SKU-CANON-1");
  const [priceCents, setPriceCents] = useState("1500");
  const [locId, setLocId] = useState(locationId);
  const [receiveQty, setReceiveQty] = useState("25");
  const [dispatchQty, setDispatchQty] = useState("7");
  const [stockBalance, setStockBalance] = useState<CanonicalStockBalance | null>(
    null,
  );

  // Migration 0004 — Accounting Period & Serial state
  const [periodId, setPeriodId] = useState("per-2026-q4");
  const [periodName, setPeriodName] = useState("2026 Q4");
  const [periodStart, setPeriodStart] = useState("2026-10-01");
  const [periodEnd, setPeriodEnd] = useState("2026-12-31");
  const [periodResult, setPeriodResult] =
    useState<CanonicalAccountingPeriod | null>(null);

  const [serialId, setSerialId] = useState("sn-canon-1");
  const [serialNumber, setSerialNumber] = useState("SN-CANON-001");
  const [serialResult, setSerialResult] = useState<CanonicalSerial | null>(null);

  const refreshStatus = async () => {
    setStatusError(null);
    try {
      const s = await api.getStatus(tenantId);
      setStatus(s);
    } catch (err) {
      setStatus(null);
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    void refreshStatus();
  }, [api, tenantId]);

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: "success", text: `${label} succeeded.` });
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleUpsertVariant = () =>
    runAction("Upsert canonical variant", async () => {
      await api.upsertTenant(
        { name: tenantId, locationId: locId, locationName: locId },
        tenantId,
      );
      await api.upsertVariant(
        {
          productId,
          productName,
          variantId,
          sku,
          priceCents: Number(priceCents) || 0,
          currency: "USD",
        },
        tenantId,
      );
    });

  const handleReceive = () =>
    runAction("Receive canonical stock", async () => {
      const bal = await api.receiveStock(
        {
          variantId,
          locationId: locId,
          quantity: Number(receiveQty),
          mutationId: `ui-recv-${Date.now()}`,
        },
        tenantId,
      );
      setStockBalance(bal);
    });

  const handleDispatch = () =>
    runAction("Dispatch canonical stock", async () => {
      const bal = await api.dispatchStock(
        {
          variantId,
          locationId: locId,
          quantity: Number(dispatchQty),
          mutationId: `ui-disp-${Date.now()}`,
          expectedVersion: stockBalance?.version,
        },
        tenantId,
      );
      setStockBalance(bal);
    });

  const handleReadStock = () =>
    runAction("Read canonical stock", async () => {
      const bal = await api.getStockBySku(sku, locId, tenantId);
      setStockBalance(bal);
    });

  const handleCreatePeriod = () =>
    runAction("Create accounting period", async () => {
      const p = await api.createPeriod(
        {
          id: periodId,
          name: periodName,
          startDate: periodStart,
          endDate: periodEnd,
        },
        tenantId,
      );
      setPeriodResult(p);
    });

  const handleClosePeriod = () =>
    runAction("Close accounting period", async () => {
      const p = await api.closePeriod(periodId, "ui-admin", tenantId);
      setPeriodResult(p);
    });

  const handleRegisterSerial = () =>
    runAction("Register serial number", async () => {
      const s = await api.registerSerial(
        {
          id: serialId,
          variantId,
          serialNumber,
          locationId: locId,
        },
        tenantId,
      );
      setSerialResult(s);
    });

  const handleLookupSerial = () =>
    runAction("Lookup serial number", async () => {
      const s = await api.getSerial(serialNumber, tenantId);
      setSerialResult(s);
    });

  return (
    <section
      className="card"
      data-testid="canonical-workspace-panel"
      aria-label="Canonical PostgreSQL Workspace"
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
          marginBottom: "16px",
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>Canonical PostgreSQL Workspace</h2>
          <p style={{ margin: "4px 0 0", opacity: 0.8 }}>
            Target: <code>{api.baseUrl}/api/v1/canonical</code> ({backendType})
          </p>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <label htmlFor="canonical-storage-mode-select">Storage Mode:</label>
          <select
            id="canonical-storage-mode-select"
            data-testid="storage-mode-select"
            value={storageMode}
            onChange={(e) =>
              setStorageMode?.(e.target.value as "legacy" | "canonical")
            }
          >
            <option value="legacy">Legacy</option>
            <option value="canonical">Canonical (PG16)</option>
          </select>
          <button
            type="button"
            data-testid="canonical-refresh-status"
            onClick={() => void refreshStatus()}
          >
            Check Status
          </button>
        </div>
      </div>

      {status && (
        <div
          role="status"
          data-testid="canonical-status-banner"
          className="alert-box"
          style={{ marginBottom: "12px" }}
        >
          Canonical API Online — mode: <strong>{status.storageMode}</strong>,
          schema: <strong>{status.canonicalSchema}</strong>
        </div>
      )}

      {statusError && (
        <div
          role="alert"
          data-testid="canonical-status-error"
          className="alert-box error"
          style={{ marginBottom: "12px" }}
        >
          Canonical API Status Error: {statusError}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          data-testid="canonical-feedback"
          className={`alert-box ${feedback.type === "error" ? "error" : ""}`}
          style={{ marginBottom: "12px" }}
        >
          {feedback.text}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "16px",
        }}
      >
        <div className="card">
          <h3>Catalog & Stock (Slice 1)</h3>
          <div style={{ display: "grid", gap: "8px" }}>
            <label>
              Product ID
              <input
                aria-label="Canonical Product ID"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
              />
            </label>
            <label>
              Product Name
              <input
                aria-label="Canonical Product Name"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
              />
            </label>
            <label>
              Variant ID
              <input
                aria-label="Canonical Variant ID"
                value={variantId}
                onChange={(e) => setVariantId(e.target.value)}
              />
            </label>
            <label>
              SKU
              <input
                aria-label="Canonical SKU"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
              />
            </label>
            <label>
              Price (cents)
              <input
                aria-label="Canonical Price Cents"
                type="number"
                value={priceCents}
                onChange={(e) => setPriceCents(e.target.value)}
              />
            </label>
            <label>
              Location ID
              <input
                aria-label="Canonical Location ID"
                value={locId}
                onChange={(e) => setLocId(e.target.value)}
              />
            </label>
            <button
              type="button"
              data-testid="canonical-upsert-variant"
              onClick={() => void handleUpsertVariant()}
            >
              Upsert Variant
            </button>

            <div style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}>
              <label style={{ flex: 1 }}>
                Receive Qty
                <input
                  aria-label="Canonical Receive Quantity"
                  type="number"
                  value={receiveQty}
                  onChange={(e) => setReceiveQty(e.target.value)}
                />
              </label>
              <button
                type="button"
                data-testid="canonical-receive-stock"
                onClick={() => void handleReceive()}
              >
                Receive Stock
              </button>
            </div>

            <div style={{ display: "flex", gap: "8px", alignItems: "flex-end" }}>
              <label style={{ flex: 1 }}>
                Dispatch Qty
                <input
                  aria-label="Canonical Dispatch Quantity"
                  type="number"
                  value={dispatchQty}
                  onChange={(e) => setDispatchQty(e.target.value)}
                />
              </label>
              <button
                type="button"
                data-testid="canonical-dispatch-stock"
                onClick={() => void handleDispatch()}
              >
                Dispatch Stock
              </button>
            </div>

            <button
              type="button"
              data-testid="canonical-read-stock"
              onClick={() => void handleReadStock()}
            >
              Read Live Balance
            </button>

            {stockBalance && (
              <div data-testid="canonical-stock-result">
                Balance: <strong>{String(stockBalance.quantity)}</strong> (v
                {stockBalance.version})
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <h3>Extended Features (Migration 0004)</h3>
          <div style={{ display: "grid", gap: "8px" }}>
            <label>
              Period ID
              <input
                aria-label="Canonical Period ID"
                value={periodId}
                onChange={(e) => setPeriodId(e.target.value)}
              />
            </label>
            <label>
              Period Name
              <input
                aria-label="Canonical Period Name"
                value={periodName}
                onChange={(e) => setPeriodName(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", gap: "8px" }}>
              <label style={{ flex: 1 }}>
                Start Date
                <input
                  aria-label="Canonical Period Start"
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                />
              </label>
              <label style={{ flex: 1 }}>
                End Date
                <input
                  aria-label="Canonical Period End"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                />
              </label>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                data-testid="canonical-create-period"
                onClick={() => void handleCreatePeriod()}
              >
                Create Period
              </button>
              <button
                type="button"
                data-testid="canonical-close-period"
                onClick={() => void handleClosePeriod()}
              >
                Close Period
              </button>
            </div>
            {periodResult && (
              <div data-testid="canonical-period-result">
                Period {periodResult.id}: <strong>{periodResult.status}</strong>
              </div>
            )}

            <hr />

            <label>
              Serial ID
              <input
                aria-label="Canonical Serial ID"
                value={serialId}
                onChange={(e) => setSerialId(e.target.value)}
              />
            </label>
            <label>
              Serial Number
              <input
                aria-label="Canonical Serial Number"
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
              />
            </label>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                type="button"
                data-testid="canonical-register-serial"
                onClick={() => void handleRegisterSerial()}
              >
                Register Serial
              </button>
              <button
                type="button"
                data-testid="canonical-lookup-serial"
                onClick={() => void handleLookupSerial()}
              >
                Lookup Serial
              </button>
            </div>
            {serialResult && (
              <div data-testid="canonical-serial-result">
                Serial{" "}
                <strong>
                  {serialResult.serialNumber ?? serialResult.serial_number}
                </strong>{" "}
                — {serialResult.status}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
