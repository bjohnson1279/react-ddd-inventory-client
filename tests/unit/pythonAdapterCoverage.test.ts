import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PythonRESTAdapter } from '../../src/api/python';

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

describe('PythonRESTAdapter coverage', () => {
  let adapter: PythonRESTAdapter;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('auth_token', 'tok-1');
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    adapter = new PythonRESTAdapter();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('covers integration connections, deliveries, orders, and financial accounting queries', async () => {
    fetchMock
      .mockImplementationOnce(() => okJson({ id: 'conn-1' }))
      .mockImplementationOnce(() => okJson({ id: 'conn-1', active: false }))
      .mockImplementationOnce(() => okJson([{ id: 'del-1' }]))
      .mockImplementationOnce(() => okJson({ dispatched: 1 }))
      .mockImplementationOnce(() => okJson([{ id: 'ord-1' }]))
      .mockImplementationOnce(() => okJson({ preview: true }))
      .mockImplementationOnce(() => okJson({ reconciled: true }))
      .mockImplementationOnce(() => okJson([{ id: 'src-1' }]))
      .mockImplementationOnce(() => okJson([{ id: 'src-2' }]))
      .mockImplementationOnce(() => okJson({ resolved: true }));

    expect(await adapter.createIntegrationConnection({ provider: 'SHOPIFY' })).toEqual({ id: 'conn-1' });
    expect(await adapter.setIntegrationConnectionActive('conn-1', { active: false })).toEqual({ id: 'conn-1', active: false });
    expect(await adapter.getIntegrationDeliveries('t1')).toEqual([{ id: 'del-1' }]);
    expect(await adapter.dispatchIntegrationConnection('conn-1')).toEqual({ dispatched: 1 });
    expect(await adapter.getIntegrationOrders('t1')).toEqual([{ id: 'ord-1' }]);

    expect(await adapter.getFinancialOpeningPreview('t1')).toEqual({ preview: true });
    expect(await adapter.getFinancialReconciliation('t1')).toEqual({ reconciled: true });
    expect(await adapter.getFinancialSources('t1')).toEqual([{ id: 'src-1' }]);
    expect(await adapter.getFinancialSources('t1', 'OPEN')).toEqual([{ id: 'src-2' }]);
    expect(
      await adapter.resolveFinancialSource('src-1', {
        expectedVersion: 1,
        date: '2026-01-01',
        referenceId: 'ref-1',
        lines: [],
        mutationId: 'm1',
        reason: 'fix',
      })
    ).toEqual({ resolved: true });
  });

  it('covers onboarding, forecasting, tenant config, returns, transfers, and UOM', async () => {
    fetchMock
      .mockImplementationOnce(() => okJson([{ id: 'ob-1' }]))
      .mockImplementationOnce(() => failJson(500))
      .mockImplementationOnce(() => okJson({ id: 'ob-2' }))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() =>
        okJson([{ sku: 'SKU-1', currentStock: 5, salesVelocity7d: 1, reorderPoint: 3, safetyStock: 1 }])
      )
      .mockImplementationOnce(() => okJson({ tenantId: 't1', accountingMethod: 'ACCRUAL', costingMethod: 'FIFO' }))
      .mockImplementationOnce(() => okJson({}))
      .mockImplementationOnce(() => okJson([{ id: 'rma-1' }]))
      .mockImplementationOnce(() => okJson({ id: 'rma-2' }))
      .mockImplementationOnce(() => okJson({ id: 'rma-2', status: 'AUTHORIZED' }))
      .mockImplementationOnce(() => okJson({ id: 'rma-2', status: 'SHIPPED' }))
      .mockImplementationOnce(() => okJson([{ id: 'tr-1' }]))
      .mockImplementationOnce(() => okJson({ id: 'tr-2' }))
      .mockImplementationOnce(() => okJson({ sku: 'SKU-1', baseUnit: 'EA' }));

    expect(await adapter.getStockOnboardings('t1')).toEqual([{ id: 'ob-1' }]);
    expect(await adapter.getStockOnboardings('t1')).toEqual([]);
    await adapter.createStockOnboarding('t1', 'loc-1', '2026-01-01', [
      { variantId: 'v1', quantity: 10, unitCostCents: 100 },
    ]);
    await adapter.submitStockOnboarding('ob-2');

    const fc = await adapter.getForecastingReport('loc-1');
    expect(fc[0].suggestedROP).toBe(3);

    expect(await adapter.getTenantConfig('t1')).toMatchObject({ costingMethod: 'FIFO' });
    await adapter.saveTenantConfig('t1', { accountingMethod: 'ACCRUAL', costingMethod: 'LIFO' });

    expect(await adapter.getReturns('t1')).toEqual([{ id: 'rma-1' }]);
    expect(
      await adapter.createReturn('t1', {
        sourceMovementId: 'mv-1',
        items: [{ layerId: 'l1', quantity: 1 }],
        reason: 'damaged',
        mutationId: 'm1',
      })
    ).toEqual({ id: 'rma-2' });
    expect(await adapter.reviewReturn('rma-2', 'authorize', 1, 'ok', 'm2')).toEqual({ id: 'rma-2', status: 'AUTHORIZED' });
    expect(await adapter.shipSupplierReturn('rma-2', 2, 'ship-1', [{ layerId: 'l1', quantity: 1 }])).toEqual({
      id: 'rma-2',
      status: 'SHIPPED',
    });

    expect(await adapter.getStockTransfers('t1')).toEqual([{ id: 'tr-1' }]);
    expect(
      await adapter.createStockTransfer({
        sourceLocationId: 'l1',
        destinationLocationId: 'l2',
        items: [{ sku: 'SKU-1', quantity: 2 }],
        mutationId: 'm3',
      })
    ).toEqual({ id: 'tr-2' });
    expect(await adapter.getUomConfiguration('SKU-1')).toEqual({ sku: 'SKU-1', baseUnit: 'EA' });
  });

  it('covers reports, widgets, alerts, aging, API usage, and workforce endpoints', async () => {
    fetchMock
      .mockImplementationOnce(() => okJson({ id: 'rep-1' }))
      .mockImplementationOnce(() => okJson({ id: 'sched-1' }))
      .mockImplementationOnce(() => okJson({ id: 'exec-1' }))
      .mockImplementationOnce(() => okJson([{ id: 'w1' }]))
      .mockImplementationOnce(() => okJson({ id: 'w2' }))
      .mockImplementationOnce(() => okJson([{ id: 'exec-1' }]))
      .mockImplementationOnce(() => okJson([{ id: 'sched-1' }]))
      .mockImplementationOnce(() => okJson({ status: 'DONE' }))
      .mockImplementationOnce(() => okJson([{ id: 'al-1' }]))
      .mockImplementationOnce(() => okJson({ lowStockThreshold: 5 }))
      .mockImplementationOnce(() => okJson({ buckets: [] }))
      .mockImplementationOnce(() => okJson([{ endpoint: '/inventory', count: 10 }]))
      .mockImplementationOnce(() => okJson({ operatorId: 'op-1' }))
      .mockImplementationOnce(() => okJson([{ id: 'op-1' }]))
      .mockImplementationOnce(() => okJson([{ id: 'sh-1' }]))
      .mockImplementationOnce(() => okJson([{ id: 'pl-1' }]))
      .mockImplementationOnce(() => okJson({ picksPerHour: 42 }));

    expect(await adapter.createReportDefinition('t1', { name: 'R1' })).toEqual({ id: 'rep-1' });
    expect(await adapter.scheduleReport('t1', 'rep-1', '0 0 * * *', 'email')).toEqual({ id: 'sched-1' });
    expect(await adapter.executeReport('t1', 'rep-1', 'csv')).toEqual({ id: 'exec-1' });
    expect(await adapter.getDashboardWidgets('t1')).toEqual([{ id: 'w1' }]);
    expect(await adapter.saveDashboardWidget('t1', { type: 'kpi' })).toEqual({ id: 'w2' });
    expect(await adapter.getReportExecutions('t1')).toEqual([{ id: 'exec-1' }]);
    expect(await adapter.getReportSchedules('t1')).toEqual([{ id: 'sched-1' }]);
    expect(await adapter.processReportExecution('exec-1')).toEqual({ status: 'DONE' });
    expect(await adapter.getRetailAlerts()).toEqual([{ id: 'al-1' }]);
    expect(await adapter.getRetailAlertConfig()).toEqual({ lowStockThreshold: 5 });
    expect(await adapter.generateAgingReport('t1')).toEqual({ buckets: [] });
    expect(await adapter.getApiUsageMetrics('t1')).toEqual([{ endpoint: '/inventory', count: 10 }]);
    expect(await adapter.getMyWorkforce('t1')).toEqual({ operatorId: 'op-1' });
    expect(await adapter.getWorkforceOperators('t1')).toEqual([{ id: 'op-1' }]);
    expect(await adapter.getWorkforceShifts('t1')).toEqual([{ id: 'sh-1' }]);
    expect(await adapter.getStaffingPlans('t1')).toEqual([{ id: 'pl-1' }]);
    expect(await adapter.getOperatorMetrics('t1', 'op-1')).toEqual({ picksPerHour: 42 });
  });
});
