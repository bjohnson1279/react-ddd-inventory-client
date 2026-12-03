import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { LaravelRESTAdapter } from '../../src/api/laravel';

const okJson = (data: any) =>
  Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
    text: () => Promise.resolve(JSON.stringify(data)),
  } as any);

const failJson = (status = 500, message = 'Server error') =>
  Promise.resolve({
    ok: false,
    status,
    json: () => Promise.resolve({ error: message }),
    text: () => Promise.resolve(JSON.stringify({ error: message })),
  } as any);

describe('LaravelRESTAdapter coverage', () => {
  let adapter: LaravelRESTAdapter;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('auth_token', 'tok-1');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    adapter = new LaravelRESTAdapter();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('covers connections, journals, onboardings, products, barcodes, and serials', async () => {
    fetchMock
      .mockImplementationOnce(() => okJson([{ id: 's1' }]))
      .mockImplementationOnce(() => okJson([{ id: 'c1' }]))
      .mockImplementationOnce(() =>
        okJson({
          entries: [
            {
              id: 'j1',
              date: '2026-01-01',
              description: 'desc',
              method: 'FIFO',
              reference_id: 'r1',
              lines: [{ account_code: '1000', amount_cents: 500, type: 'DEBIT', memo: 'm' }],
            },
          ],
        })
      )
      .mockImplementationOnce(() => okJson([{ id: 'ob-1' }]))
      .mockImplementationOnce(() => failJson(500))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({ ok: true }))
      .mockImplementationOnce(() =>
        okJson({
          id: 'ser-1',
          variant_id: 'v1',
          serial_number: 'SN-1',
          tenant_id: 't1',
          location_id: 'l1',
          status: 'IN_STOCK',
          history: [{ from_status: 'PENDING', to_status: 'IN_STOCK', reason: 'rcv', actor: 'a1', occurred_at: '2026-01-01' }],
        })
      )
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}));

    expect(await adapter.getShopifyConnections('t1')).toEqual([{ id: 's1' }]);
    expect(await adapter.getConnections('t1')).toEqual([{ id: 'c1' }]);
    const journals = await adapter.getJournalEntries('t1');
    expect(journals[0].lines[0].type).toBe('debit');
    expect(await adapter.getStockOnboardings('t1')).toEqual([{ id: 'ob-1' }]);
    expect(await adapter.getStockOnboardings('t1')).toEqual([]);

    await adapter.createProduct('p1', 'Widget');
    await adapter.addProductVariant('p1', 'SKU-1', 'quantity', [{ name: 'color', value: 'red' }]);
    expect(await adapter.scanBarcode('BC-1', 'pos', 1, 1, 't1', 'l1', 'a1')).toEqual({ ok: true });
    const serial = await adapter.traceSerialHistory('SN-1');
    expect(serial.serialNumber).toBe('SN-1');
    expect(serial.history).toHaveLength(1);

    await adapter.connectShopify('t1', 'shop.myshopify.com', 'tok');
    await adapter.connectAmazon('t1', 'seller-1', 'mws-tok', 'ATVPDKIKX0DER');
    await adapter.connectWooCommerce('t1', 'https://woo.test', 'ck', 'cs');
    await adapter.submitStockOnboarding('ob-1');
  });

  it('covers forecasting, routing, reorder policies, and webhooks', async () => {
    fetchMock
      .mockImplementationOnce(() =>
        okJson([
          { sku: 'SKU-1', currentStock: 10, salesVelocity7d: 1, salesVelocity30d: 2, salesVelocity90d: 3, forecastedDemand: 30, reorderPoint: 5, safetyStock: 2 },
        ])
      )
      .mockImplementationOnce(() => okJson({ allocations: [] }))
      .mockImplementationOnce(() =>
        okJson([{ sku: 'SKU-1', location_id: 'l1', reorder_point: 5, safety_stock: 2, economic_order_quantity: 20 }])
      )
      .mockImplementationOnce(() => failJson(500))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson([{ id: 'w1', tenant_id: 't1', url: 'https://hook', event_types: ['A'] }]))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() =>
        okJson([{ id: 'd1', subscription_id: 'w1', event_name: 'A', status: 'OK', status_code: 200, occurred_on: '2026-01-01' }])
      )
      .mockImplementationOnce(() => failJson(500));

    const forecast = await adapter.getForecastingReport('l1');
    expect(forecast[0].suggestedROP).toBe(5);
    expect(await adapter.routeOrder('SKU-1', 5, 'NY', 'MINIMIZE_COST')).toEqual({ allocations: [] });

    const policies = await adapter.getReorderPolicies('t1');
    expect(policies[0].economicOrderQuantity).toBe(20);
    expect(await adapter.getReorderPolicies('t1')).toEqual([]);
    await adapter.saveReorderPolicy('t1', { sku: 'SKU-1', locationId: 'l1', reorderPoint: 5, safetyStock: 2, economicOrderQuantity: 20 });
    await adapter.evaluateReorderPolicies('t1');

    const hooks = await adapter.getWebhooks('t1');
    expect(hooks[0].eventTypes).toEqual(['A']);
    await adapter.createWebhook('t1', 'https://hook', ['A']);
    await adapter.deleteWebhook('t1', 'w1');
    const delivs = await adapter.getWebhookDeliveries('t1');
    expect(delivs[0].statusCode).toBe(200);
    expect(await adapter.getWebhookDeliveries('t1')).toEqual([]);
  });

  it('covers warehouse locations, putaway, pick routes, POs, FEFO/recall, users, and RBAC', async () => {
    fetchMock
      .mockImplementationOnce(() =>
        okJson([{ id: 'loc-1', warehouse_id: 'wh-1', zone: 'A', max_weight_grams: 1000, max_volume_cubic_meters: 2 }])
      )
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson([{ location_id: 'loc-1', sku: 'SKU-1', suggested_quantity: 5 }]))
      .mockImplementationOnce(() => okJson(['loc-1', 'loc-2']))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson([{ lot: 'L1' }]))
      .mockImplementationOnce(() => okJson({ lot: 'L1', affected: [] }))
      .mockImplementationOnce(() => okJson({ users: [{ id: 'u1', email: 'a@b.c' }] }))
      .mockImplementationOnce(() => okJson({ user_id: 'u2', temporary_password: 'tmp' }))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson([{ id: 'r1', name: 'admin' }]))
      .mockImplementationOnce(() => okJson([{ id: 'perm-1', name: 'read' }]));

    const locs = await adapter.getWarehouseLocations('t1');
    expect(locs[0].warehouseId).toBe('wh-1');
    await adapter.saveWarehouseLocation('t1', { id: 'loc-1', warehouseId: 'wh-1', zone: 'A', maxWeightGrams: 1000, maxVolumeCubicMeters: 2 });
    await adapter.deleteWarehouseLocation('t1', 'loc-1');

    const putaway = await adapter.getPutawaySuggestions('t1', 'SKU-1', 5);
    expect(putaway[0].suggestedQuantity).toBe(5);
    expect(await adapter.getOptimizedPickRoute('t1', ['SKU-1'])).toEqual(['loc-1', 'loc-2']);

    await adapter.approvePurchaseOrder('t1', 'po-1');
    await adapter.sendPurchaseOrder('t1', 'po-1');
    await adapter.receivePurchaseOrder('t1', 'po-1', [{ sku: 'SKU-1', quantity: 5 }]);

    expect(await adapter.getFefoPickSuggestions('t1', 'SKU-1', 5)).toEqual([{ lot: 'L1' }]);
    expect(await adapter.traceRecall('t1', 'L1')).toEqual({ lot: 'L1', affected: [] });

    expect(await adapter.getUsers('t1')).toEqual([{ id: 'u1', email: 'a@b.c' }]);
    expect(await adapter.inviteUser('t1', 'b@c.d', 'admin')).toEqual({ userId: 'u2', temporaryPassword: 'tmp' });
    await adapter.updateUserRole('t1', 'u2', 'viewer');
    expect(await adapter.getRoles('t1')).toEqual([{ id: 'r1', name: 'admin' }]);
    expect(await adapter.getPermissions()).toEqual([{ id: 'perm-1', name: 'read' }]);
  });
});
