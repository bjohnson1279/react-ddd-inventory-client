import { test, expect } from "@playwright/test";

const MOCK_JWT =
  "mockHeader.eyJ0ZW5hbnRJZCI6InRlbmFudC1hbHBoYSIsImFjdG9ySWQiOiJhZG1pbi11c2VyIiwicm9sZSI6ImFkbWluIn0=.mockSignature";

test.describe("Canonical PostgreSQL Mode Workspace (Mocked)", () => {
  test.use({
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://127.0.0.1:5173",
          localStorage: [
            { name: "auth_token", value: MOCK_JWT },
            { name: "auth_tenant", value: "tenant-alpha" },
            { name: "backend_type", value: "python" },
            { name: "storage_mode", value: "canonical" },
          ],
        },
      ],
    },
  });

  test("executes Slice 1 stock + Migration 0004 period & serial flows via /api/v1/canonical/*", async ({
    page,
  }) => {
    let stockQty = 0;
    let stockVersion = 0;
    let periodStatus = "OPEN";

    await page.route(/localhost:8001/, async (route) => {
      const url = route.request().url();
      const method = route.request().method();

      if (url.includes("/api/v1/canonical/status")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            storageMode: "canonical",
            canonicalSchema: "inventory",
          }),
        });
      }
      if (url.includes("/api/v1/canonical/tenants")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "tenant-alpha", name: "tenant-alpha" }),
        });
      }
      if (url.includes("/api/v1/canonical/catalog/variants")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ variantId: "var-canon-1", sku: "SKU-CANON-1" }),
        });
      }
      if (url.includes("/api/v1/canonical/stock/receive")) {
        const body = route.request().postDataJSON();
        stockQty += Number(body.quantity);
        stockVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            quantity: stockQty.toFixed(6),
            version: stockVersion,
          }),
        });
      }
      if (url.includes("/api/v1/canonical/stock/dispatch")) {
        const body = route.request().postDataJSON();
        stockQty -= Number(body.quantity);
        stockVersion += 1;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            quantity: stockQty.toFixed(6),
            version: stockVersion,
          }),
        });
      }
      if (url.includes("/api/v1/canonical/stock/sku/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            quantity: stockQty.toFixed(6),
            version: stockVersion,
          }),
        });
      }
      if (url.match(/\/api\/v1\/canonical\/periods\/[^/]+\/close$/)) {
        periodStatus = "CLOSED";
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "per-2026-q4", status: periodStatus }),
        });
      }
      if (url.endsWith("/api/v1/canonical/periods") && method === "POST") {
        periodStatus = "OPEN";
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ id: "per-2026-q4", status: periodStatus }),
        });
      }
      if (url.endsWith("/api/v1/canonical/serials") && method === "POST") {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "sn-canon-1",
            serial_number: "SN-CANON-001",
            status: "AVAILABLE",
          }),
        });
      }
      if (url.includes("/api/v1/canonical/serials/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: "sn-canon-1",
            serial_number: "SN-CANON-001",
            status: "AVAILABLE",
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([]),
      });
    });

    await page.goto("/");
    await page.click("text=Canonical PG16");

    await expect(page.getByTestId("canonical-status-banner")).toContainText(
      "inventory",
    );

    await page.getByTestId("canonical-upsert-variant").click();
    await expect(page.getByTestId("canonical-feedback")).toContainText(
      "Upsert canonical variant succeeded.",
    );

    await page.getByTestId("canonical-receive-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText(
      "25.000000",
    );
    await expect(page.getByTestId("canonical-stock-result")).toContainText("v1");

    await page.getByTestId("canonical-dispatch-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText(
      "18.000000",
    );
    await expect(page.getByTestId("canonical-stock-result")).toContainText("v2");

    await page.getByTestId("canonical-read-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText(
      "18.000000",
    );

    await page.getByTestId("canonical-create-period").click();
    await expect(page.getByTestId("canonical-period-result")).toContainText(
      "OPEN",
    );

    await page.getByTestId("canonical-close-period").click();
    await expect(page.getByTestId("canonical-period-result")).toContainText(
      "CLOSED",
    );

    await page.getByTestId("canonical-register-serial").click();
    await expect(page.getByTestId("canonical-serial-result")).toContainText(
      "SN-CANON-001",
    );

    await page.getByTestId("canonical-lookup-serial").click();
    await expect(page.getByTestId("canonical-serial-result")).toContainText(
      "AVAILABLE",
    );
  });
});

test.describe("Canonical PostgreSQL Mode Workspace (Live Backend E2E)", () => {
  test.skip(
    !process.env.LIVE_CANONICAL_API_URL || !process.env.LIVE_CANONICAL_JWT,
    "Set LIVE_CANONICAL_API_URL and LIVE_CANONICAL_JWT to run live PG16 browser E2E",
  );

  test("persists variant, stock receive/dispatch, period close, and serial lookup against live PG16", async ({
    page,
  }) => {
    const liveUrl = process.env.LIVE_CANONICAL_API_URL!;
    const liveJwt = process.env.LIVE_CANONICAL_JWT!;
    const liveTenant = process.env.LIVE_CANONICAL_TENANT || "tenant-alpha";

    await page.addInitScript(
      ({ url, token, tenant }) => {
        window.localStorage.setItem("auth_token", token);
        window.localStorage.setItem("auth_tenant", tenant);
        window.localStorage.setItem("backend_type", "python");
        window.localStorage.setItem("storage_mode", "canonical");
        window.localStorage.setItem("canonical_api_url", url);
      },
      { url: liveUrl, token: liveJwt, tenant: liveTenant },
    );

    await page.goto("/");
    await page.click("text=Canonical PG16");

    await expect(page.getByTestId("canonical-status-banner")).toContainText(
      "Canonical API Online",
    );

    await page.getByTestId("canonical-upsert-variant").click();
    await expect(page.getByTestId("canonical-feedback")).toContainText(
      "Upsert canonical variant succeeded.",
    );

    await page.getByTestId("canonical-receive-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText("25");
    await expect(page.getByTestId("canonical-stock-result")).toContainText("v1");

    await page.getByTestId("canonical-dispatch-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText("18");
    await expect(page.getByTestId("canonical-stock-result")).toContainText("v2");

    await page.getByTestId("canonical-read-stock").click();
    await expect(page.getByTestId("canonical-stock-result")).toContainText("18");

    await page.getByTestId("canonical-create-period").click();
    await expect(page.getByTestId("canonical-period-result")).toContainText(
      "OPEN",
    );

    await page.getByTestId("canonical-close-period").click();
    await expect(page.getByTestId("canonical-period-result")).toContainText(
      "CLOSED",
    );

    await page.getByTestId("canonical-register-serial").click();
    await expect(page.getByTestId("canonical-serial-result")).toContainText(
      "SN-CANON-001",
    );

    await page.getByTestId("canonical-lookup-serial").click();
    await expect(page.getByTestId("canonical-serial-result")).toContainText(
      "AVAILABLE",
    );
  });
});
