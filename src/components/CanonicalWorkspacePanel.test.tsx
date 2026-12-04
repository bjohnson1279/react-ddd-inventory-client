import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { InventoryClientContext, InventoryClient } from "../api/client";
import { CanonicalApiClient } from "../api/canonical";
import { CanonicalWorkspacePanel } from "./CanonicalWorkspacePanel";

describe("CanonicalWorkspacePanel", () => {
  let mockCanonical: Record<string, ReturnType<typeof vi.fn>>;
  let setStorageMode: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setStorageMode = vi.fn();
    mockCanonical = {
      getStatus: vi.fn().mockResolvedValue({
        storageMode: "canonical",
        canonicalSchema: "inventory",
      }),
      upsertTenant: vi.fn().mockResolvedValue({ id: "tenant-alpha" }),
      upsertVariant: vi.fn().mockResolvedValue({ variantId: "var-canon-1" }),
      receiveStock: vi.fn().mockResolvedValue({ quantity: "25.000000", version: 1 }),
      dispatchStock: vi.fn().mockResolvedValue({ quantity: "18.000000", version: 2 }),
      getStockBySku: vi.fn().mockResolvedValue({ quantity: "18.000000", version: 2 }),
      createPeriod: vi.fn().mockResolvedValue({ id: "per-2026-q4", status: "OPEN" }),
      closePeriod: vi.fn().mockResolvedValue({ id: "per-2026-q4", status: "CLOSED" }),
      registerSerial: vi.fn().mockResolvedValue({
        id: "sn-canon-1",
        serialNumber: "SN-CANON-001",
        status: "AVAILABLE",
      }),
      getSerial: vi.fn().mockResolvedValue({
        id: "sn-canon-1",
        serial_number: "SN-CANON-001",
        status: "AVAILABLE",
      }),
    };
  });

  const renderPanel = (storageMode: "legacy" | "canonical" = "canonical") =>
    render(
      <InventoryClientContext.Provider
        value={{
          client: {} as InventoryClient,
          backendType: "python",
          setBackendType: vi.fn(),
          storageMode,
          setStorageMode,
          canonicalClient: {
            baseUrl: "http://localhost:8001",
            ...mockCanonical,
          } as unknown as CanonicalApiClient,
        }}
      >
        <CanonicalWorkspacePanel tenantId="tenant-alpha" locationId="loc-1" />
      </InventoryClientContext.Provider>,
    );

  it("checks status, switches storage mode, and runs Slice 1 + 0004 workflows", async () => {
    renderPanel("legacy");

    await waitFor(() =>
      expect(screen.getByTestId("canonical-status-banner")).toHaveTextContent(
        "inventory",
      ),
    );

    fireEvent.change(screen.getByTestId("storage-mode-select"), {
      target: { value: "canonical" },
    });
    expect(setStorageMode).toHaveBeenCalledWith("canonical");

    // Edit inputs to exercise onChange handlers
    fireEvent.change(screen.getByLabelText("Canonical Product ID"), { target: { value: "p-9" } });
    fireEvent.change(screen.getByLabelText("Canonical Product Name"), { target: { value: "Prod 9" } });
    fireEvent.change(screen.getByLabelText("Canonical Variant ID"), { target: { value: "v-9" } });
    fireEvent.change(screen.getByLabelText("Canonical SKU"), { target: { value: "SKU-9" } });
    fireEvent.change(screen.getByLabelText("Canonical Price Cents"), { target: { value: "2500" } });
    fireEvent.change(screen.getByLabelText("Canonical Location ID"), { target: { value: "loc-9" } });
    fireEvent.change(screen.getByLabelText("Canonical Receive Quantity"), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText("Canonical Dispatch Quantity"), { target: { value: "7" } });
    fireEvent.change(screen.getByLabelText("Canonical Period ID"), { target: { value: "per-9" } });
    fireEvent.change(screen.getByLabelText("Canonical Period Name"), { target: { value: "2026 Q4" } });
    fireEvent.change(screen.getByLabelText("Canonical Period Start"), { target: { value: "2026-10-01" } });
    fireEvent.change(screen.getByLabelText("Canonical Period End"), { target: { value: "2026-12-31" } });
    fireEvent.change(screen.getByLabelText("Canonical Serial ID"), { target: { value: "sn-9" } });
    fireEvent.change(screen.getByLabelText("Canonical Serial Number"), { target: { value: "SN-9" } });

    fireEvent.click(screen.getByTestId("canonical-upsert-variant"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-feedback")).toHaveTextContent(
        "Upsert canonical variant succeeded.",
      ),
    );

    fireEvent.click(screen.getByTestId("canonical-receive-stock"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-stock-result")).toHaveTextContent(
        "25.000000",
      ),
    );

    fireEvent.click(screen.getByTestId("canonical-dispatch-stock"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-stock-result")).toHaveTextContent(
        "18.000000",
      ),
    );

    fireEvent.click(screen.getByTestId("canonical-read-stock"));
    await waitFor(() => expect(mockCanonical.getStockBySku).toHaveBeenCalledWith("SKU-9", "loc-9", "tenant-alpha"));

    fireEvent.click(screen.getByTestId("canonical-create-period"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-period-result")).toHaveTextContent("OPEN"),
    );

    fireEvent.click(screen.getByTestId("canonical-close-period"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-period-result")).toHaveTextContent("CLOSED"),
    );

    fireEvent.click(screen.getByTestId("canonical-register-serial"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-serial-result")).toHaveTextContent("SN-CANON-001"),
    );

    fireEvent.click(screen.getByTestId("canonical-lookup-serial"));
    await waitFor(() => expect(mockCanonical.getSerial).toHaveBeenCalledWith("SN-9", "tenant-alpha"));
  });

  it("displays status and action errors cleanly", async () => {
    mockCanonical.getStatus.mockRejectedValueOnce(new Error("Canonical API 503: Disabled"));
    mockCanonical.getStockBySku.mockRejectedValueOnce(new Error("Canonical API 404: Not found"));

    renderPanel("canonical");

    await waitFor(() =>
      expect(screen.getByTestId("canonical-status-error")).toHaveTextContent(
        "Canonical API 503: Disabled",
      ),
    );

    fireEvent.click(screen.getByTestId("canonical-refresh-status"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-status-banner")).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByTestId("canonical-read-stock"));
    await waitFor(() =>
      expect(screen.getByTestId("canonical-feedback")).toHaveTextContent(
        "Canonical API 404: Not found",
      ),
    );
  });
});
