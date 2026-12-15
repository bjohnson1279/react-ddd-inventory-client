import { createContext, useContext } from "react";
import type { CanonicalApiClient, StorageMode } from "./canonical";

// --- Core Interface Definitions ---
export interface Item {
  variantId: string;
  quantity: number;
  unitCostCents: number;
}

export interface StockOnboarding {
  id: string;
  tenantId: string;
  locationId: string;
  status: "draft" | "submitted";
  asOfDate: string;
  items: Item[];
}

export interface Barcode {
  value: string;
  symbology: string;
}

export interface BarcodeAssignment {
  id: string;
  sku: string;
  barcode: Barcode;
  source: string;
  isPrimary: boolean;
  assignedAt: string;
}

export interface ProductVariant {
  id: string;
  sku: string;
  trackingMode: "quantity" | "serial" | "lot";
  attributes: { name: string; value: string }[];
  barcodes?: BarcodeAssignment[];
  weightGrams?: number;
  volumeCubicMeters?: number;
}

export interface Product {
  id: string;
  name: string;
  variants: ProductVariant[];
}

export interface JournalLine {
  accountCode: string;
  amountCents: number;
  type: "debit" | "credit";
  memo?: string;
}

export interface JournalEntry {
  id: string;
  tenantId: string;
  date: string;
  description: string;
  method: "cash" | "accrual";
  referenceId?: string;
  lines: JournalLine[];
}

export interface StatusTransition {
  from: string;
  to: string;
  reason: string;
  actor: string;
  occurredAt: string;
  referenceId?: string;
}

export interface SerializedItem {
  version?: number;
  sku?: string;
  destinationId?: string | null;
  reservation?: string | null;
  costCents?: number | null;
  id: string;
  variantId: string;
  serialNumber: string;
  tenantId: string;
  locationId: string;
  status: string;
  history: StatusTransition[];
}

export interface ShopifyConnection {
  id: string;
  tenantId: string;
  platform: string;
  storeDomain: string;
  isActive: boolean;
}

export interface InventoryItem {
  baseUnit?: string;
  id: string;
  sku: string;
  locationId: string;
  quantity: number;
  version: number;
}

export interface ForecastingReportItem {
  sku: string;
  name: string;
  currentStock: number;
  salesVelocity7d: number;
  salesVelocity30d: number;
  salesVelocity90d: number;
  forecastedDemand: number;
  suggestedROP: number;
  safetyStock: number;
}

// --- New Features Interfaces ---

export interface FulfillmentAllocation {
  locationId: string;
  quantity: number;
}

export interface FulfillmentPlan {
  allocations: FulfillmentAllocation[];
  totalCost: number;
  totalDistance: number;
  splitCount: number;
}

export interface ReorderPolicy {
  sku: string;
  locationId: string;
  reorderPoint: number;
  safetyStock: number;
  economicOrderQuantity: number;
  supplierId?: string;
  targetStock?: number;
  leadTimeDays?: number;
  casePack?: number;
  minimumOrderQuantity?: number;
  unitCostCents?: number;
  version?: number;
}

export interface WebhookSubscription {
  id: string;
  tenantId: string;
  url: string;
  eventTypes: string[];
}

export interface WebhookDeliveryLog {
  id: string;
  subscriptionId: string;
  eventName: string;
  status: string;
  statusCode?: number;
  occurredOn: string;
}

export interface WarehouseLocation {
  id: string;
  warehouseId: string;
  zone: string;
  maxWeightGrams: number;
  maxVolumeCubicMeters: number;
}

export interface PutawaySuggestion {
  locationId: string;
  sku: string;
  suggestedQuantity: number;
}

export interface SlottingSuggestion {
  sku: string;
  currentLocationId: string;
  currentDistance?: number;
  currentVelocity?: number;
  recommendedLocationId?: string;
  recommendedDistance?: number;
  potentialSwapSku?: string;
  estimatedSavings?: number;
}

export interface PurchaseOrderItem {
  sku: string;
  quantity: number;
  unitCostCents: number;
  receivedQuantity?: number;
}

export interface PurchaseOrder {
  id: string;
  tenantId: string;
  supplier: string;
  status:
    | "draft"
    | "approved"
    | "sent"
    | "acknowledged"
    | "shipped"
    | "partially_received"
    | "received"
    | "cancelled";
  items: PurchaseOrderItem[];
  createdAt: string;
}

// --- Admin Portal Feature Interfaces ---
export interface Permission {
  id: string;
  resource: string;
  action: string;
  description?: string;
}

export interface Role {
  id: string;
  name: string;
  description?: string;
  isCustom: boolean;
  tenantId?: string;
  permissions: Permission[];
}

export interface User {
  id: string;
  email: string;
  name?: string;
  role: string;
}

export interface AuditDiscrepancy {
  id: string;
  sku: string;
  locationId: string;
  expectedQuantity: number;
  actualQuantity: number;
  discrepancyCount: number;
  status: "PENDING" | "RESOLVED" | "pending" | "resolved";
  detectedAt: string;
  resolvedAt?: string;
}

export interface OutboxStats {
  pendingCount: number;
  publishedCount: number;
  failedCount: number;
}

export interface OutboxEvent {
  sequence?: number;
  version?: number;
  attempts?: number;
  id: string;
  eventType: string;
  payload: string;
  error?: string;
  status: string;
  occurredAt: string;
}

export interface TenantAccountingConfig {
  tenantId: string;
  accountingMethod: "CASH" | "ACCRUAL" | "cash" | "accrual";
  costingMethod:
    | "FIFO"
    | "LIFO"
    | "WAC"
    | "FEFO"
    | "fifo"
    | "lifo"
    | "wac"
    | "fefo";
  currencyCode: string;
  fiscalYearStart: string;
}

export interface QuarantinedItem {
  id: string;
  sku: string;
  locationId: string;
  quantity: number;
  reason: string;
  status: string;
  createdAt: string;
  version?: number;
  returnId?: string;
}

export interface ValuationItem {
  variantId: string;
  sku: string;
  name: string;
  costingMethod: string;
  totalQuantity: number;
  unitCostCents: number;
  totalValueCents: number;
}

// --- Reporting & Analytics ---
export interface ReportDefinition {
  id: string;
  name: string;
  description?: string;
  type: string;
  filters: any;
  grouping: any;
}

export interface ReportSchedule {
  id: string;
  reportDefinitionId: string;
  cronExpression: string;
  deliveryMethod: string;
  nextRunAt: string;
}

export interface ReportExecution {
  id: string;
  reportDefinitionId: string;
  status: string;
  format: string;
  fileUrl?: string;
}

export interface DashboardWidget {
  id: string;
  type: string;
  config: any;
  layoutX: number;
  layoutY: number;
  width: number;
  height: number;
}

export interface RfidTag {
  epc: string;
  sku: string;
  serialNumber: string;
  status: string;
  lastSeenAt?: string;
  lastLocation?: string;
}

export interface RfidScanUpdate {
  id: string;
  tenantId: string;
  locationId: string;
  totalCount: number;
  matchedCount: number;
  unmatchedCount: number;
  unmatchedEpcs: string[];
}

export interface ApiUsageMetric {
  date: string;
  endpoint: string;
  calls: number;
  errors: number;
  averageLatencyMs: number;
}

export interface LegalEntity {
  id: string;
  tenantId: string;
  name: string;
  baseCurrency: string;
  taxIdentifier?: string;
  createdAt?: string;
}

export interface IntercompanyTransfer {
  id: string;
  tenantId: string;
  fromEntityId: string;
  toEntityId: string;
  sku: string;
  quantity: number;
  createdAt?: string;
  status?: string;
}

export type BackendType = "graphql" | "express" | "laravel" | "python";
export type Tab =
  | "dashboard"
  | "onboarding"
  | "products"
  | "scanning"
  | "ledger"
  | "serials"
  | "shopify"
  | "forecasting"
  | "routing"
  | "procurement"
  | "warehouse"
  | "webhooks"
  | "admin"
  | "compliance"
  | "rfid"
  | "autonomous"
  | "conformance"
  | "api-specs"
  | "anomaly-detection"
  | "rebalancing"
  | "logistics-erp"
  | "approvals"
  | "intercompany"
  | "api-usage"
  | "canonical";

// --- Abstract Client Interface ---
export interface InventoryClient {
  login(
    tenantId: string,
    actorId: string,
    role?: string,
    password?: string,
  ): Promise<string>;
  getInventoryItems(): Promise<InventoryItem[]>;
  getProducts(): Promise<Product[]>;
  getShopifyConnections(tenantId: string): Promise<ShopifyConnection[]>;
  getConnections(tenantId: string): Promise<any>;
  getJournalEntries(tenantId: string): Promise<JournalEntry[]>;
  getStockOnboardings(tenantId: string): Promise<StockOnboarding[]>;
  createProduct(id: string, name: string): Promise<void>;
  addProductVariant(
    productId: string,
    sku: string,
    trackingMode: string,
    attributes: { name: string; value: string }[],
  ): Promise<void>;
  assignBarcode(
    sku: string,
    value: string,
    symbology: string,
    source: string,
    makePrimary: boolean,
  ): Promise<void>;
  generateInternalBarcode(sku: string, tenantId: string): Promise<string>;
  scanBarcode(
    value: string,
    context: string,
    amount: number,
    actualQuantity: number,
    tenantId: string,
    locationId: string,
    actorId: string,
    /** Idempotency key; a retry must reuse it. Adapters generate one when omitted. */
    mutationId?: string,
  ): Promise<any>;
  traceSerialHistory(serialNumber: string): Promise<SerializedItem>;
  connectShopify(
    tenantId: string,
    storeDomain: string,
    accessToken: string,
  ): Promise<void>;
  connectAmazon(
    tenantId: string,
    sellerId: string,
    mwsAuthToken: string,
    marketplaceId: string,
  ): Promise<void>;
  connectWooCommerce(
    tenantId: string,
    storeUrl: string,
    consumerKey: string,
    consumerSecret: string,
  ): Promise<void>;
  createJournalEntry(
    tenantId: string,
    description: string,
    method: string,
    lines: JournalLine[],
  ): Promise<void>;
  createStockOnboarding(
    tenantId: string,
    locationId: string,
    asOfDate: string,
    items: Item[],
  ): Promise<void>;
  submitStockOnboarding(onboardingId: string): Promise<void>;

  // Dynamic Forecasting Feature
  getForecastingReport(locationId: string): Promise<ForecastingReportItem[]>;

  // Real-time Barcode Scanning
  subscribeBarcodeScans(
    tenantId: string,
    onScan: (scan: any) => void,
  ): () => void;

  // --- Advanced Admin Operations ---

  // Order Routing
  routeOrder(
    sku: string,
    quantity: number,
    destinationAddress: string,
    strategyName: string,
  ): Promise<FulfillmentPlan>;

  // Reorder Policies
  getReorderPolicies(tenantId: string): Promise<ReorderPolicy[]>;
  saveReorderPolicy(tenantId: string, policy: ReorderPolicy): Promise<void>;
  evaluateReorderPolicies(tenantId: string): Promise<void>;

  // Webhooks
  getWebhooks(tenantId: string): Promise<WebhookSubscription[]>;
  createWebhook(
    tenantId: string,
    url: string,
    eventTypes: string[],
  ): Promise<void>;
  deleteWebhook(tenantId: string, id: string): Promise<void>;
  getWebhookDeliveries(tenantId: string): Promise<WebhookDeliveryLog[]>;

  // WMS Layout
  getWarehouseLocations(tenantId: string): Promise<WarehouseLocation[]>;
  saveWarehouseLocation(
    tenantId: string,
    location: WarehouseLocation,
  ): Promise<void>;
  deleteWarehouseLocation(tenantId: string, id: string): Promise<void>;
  getPutawaySuggestions(
    tenantId: string,
    sku: string,
    quantity: number,
  ): Promise<PutawaySuggestion[]>;
  getOptimizedPickRoute(tenantId: string, skus: string[]): Promise<string[]>;
  getSlottingSuggestions(tenantId: string): Promise<SlottingSuggestion[]>;
  getComplianceLedger(tenantId: string): Promise<any[]>;
  verifyComplianceLedger(
    tenantId: string,
  ): Promise<{
    isValid: boolean;
    failedSequenceNumber?: number;
    reason?: string;
  }>;
  reconstructState(tenantId: string, timestamp?: string): Promise<any>;
  replayAudit(tenantId: string, upToTimestamp?: string): Promise<any[]>;
  getCacheStats(): Promise<{
    hits: number;
    misses: number;
    hitRatio: number;
    invalidations: number;
    activeKeysCount: number;
  }>;
  clearCache(
    tenantId?: string,
  ): Promise<{ success: boolean; clearedKeysCount: number }>;

  // Procurement (PO)
  getPurchaseOrders(tenantId: string): Promise<PurchaseOrder[]>;
  createPurchaseOrder(
    tenantId: string,
    supplier: string,
    items: PurchaseOrderItem[],
  ): Promise<void>;
  approvePurchaseOrder(tenantId: string, id: string): Promise<void>;
  sendPurchaseOrder(tenantId: string, id: string): Promise<void>;
  receivePurchaseOrder(
    tenantId: string,
    id: string,
    items: { sku: string; quantity: number }[],
  ): Promise<void>;

  // FEFO & Recall
  getFefoPickSuggestions(
    tenantId: string,
    sku: string,
    quantity: number,
  ): Promise<any[]>;
  traceRecall(tenantId: string, lotNumber: string): Promise<any>;

  // --- Unified Admin Portal Operations ---
  getUsers(tenantId: string): Promise<User[]>;
  inviteUser(
    tenantId: string,
    email: string,
    role: string,
  ): Promise<{ userId: string; temporaryPassword?: string }>;
  updateUserRole(tenantId: string, userId: string, role: string): Promise<void>;

  // RBAC
  getRoles(tenantId: string): Promise<Role[]>;
  getPermissions(): Promise<Permission[]>;
  createRole(
    tenantId: string,
    name: string,
    description: string,
    permissionIds: string[],
  ): Promise<Role>;
  updateRolePermissions(roleId: string, permissionIds: string[]): Promise<void>;
  deleteRole(roleId: string): Promise<void>;

  // Approvals
  getApprovalWorkflows(): Promise<any[]>;
  toggleApprovalWorkflow(id: string): Promise<any>;
  getPendingApprovals(): Promise<any[]>;
  submitApprovalDecision(
    id: string,
    decision: "APPROVED" | "REJECTED" | "REQUEST_MORE_INFO",
    notes?: string,
  ): Promise<any>;
  getApprovalHistory(requestId: string): Promise<any[]>;

  runAudit(tenantId: string): Promise<any>;
  getDiscrepancies(tenantId: string): Promise<AuditDiscrepancy[]>;
  resolveDiscrepancy(
    tenantId: string,
    id: string,
    notes: string,
  ): Promise<void>;

  getOutboxStats(): Promise<OutboxStats>;
  getDeadLetterEvents(limit?: number): Promise<OutboxEvent[]>;
  retryOutboxEvent(id: string): Promise<void>;

  getTenantConfig(tenantId: string): Promise<TenantAccountingConfig>;
  saveTenantConfig(
    tenantId: string,
    config: { accountingMethod: string; costingMethod: string },
  ): Promise<void>;

  assembleKit(
    tenantId: string,
    locationId: string,
    kitSku: string,
    quantity: number,
    actorId: string,
    referenceId: string,
  ): Promise<void>;
  disassembleKit(
    tenantId: string,
    locationId: string,
    kitSku: string,
    quantity: number,
    actorId: string,
    referenceId: string,
  ): Promise<void>;

  getQuarantinedItems(tenantId: string): Promise<QuarantinedItem[]>;
  resolveQuarantine(
    tenantId: string,
    id: string,
    resolution: string,
  ): Promise<void>;

  getValuationReport(
    tenantId: string,
    locationId?: string,
    method?: string,
  ): Promise<ValuationItem[]>;

  // RFID Ingestion
  getRfidTags(tenantId: string): Promise<RfidTag[]>;
  assignRfidTag(
    tenantId: string,
    epc: string,
    sku: string,
    serialNumber: string,
  ): Promise<void>;
  simulateRfidScan(
    tenantId: string,
    locationId: string,
    tags: string[],
  ): Promise<void>;
  subscribeRfidScans(
    tenantId: string,
    onScan: (event: RfidScanUpdate) => void,
  ): () => void;

  analyzeInventoryAnomalies(
    tenantId: string,
    startDate?: string,
    endDate?: string,
  ): Promise<any>;
  getRebalanceMatrix(tenantId: string): Promise<any>;

  // Reporting & Analytics
  getReportDefinitions(tenantId: string): Promise<ReportDefinition[]>;
  createReportDefinition(
    tenantId: string,
    payload: Partial<ReportDefinition>,
  ): Promise<{ id: string }>;
  scheduleReport(
    tenantId: string,
    reportId: string,
    cronExpression: string,
    deliveryMethod: string,
  ): Promise<{ scheduleId: string }>;
  executeReport(
    tenantId: string,
    reportId: string,
    format: string,
  ): Promise<{ executionId: string }>;
  getDashboardWidgets(tenantId: string): Promise<DashboardWidget[]>;
  saveDashboardWidget(
    tenantId: string,
    widget: Partial<DashboardWidget>,
  ): Promise<{ id: string }>;

  // --- Item 15: Operational Depth ---
  // Intercompany
  createLegalEntity(
    tenantId: string,
    name: string,
    baseCurrency: string,
    taxIdentifier?: string,
  ): Promise<any>;
  getLegalEntities(tenantId: string): Promise<any[]>;
  executeIntercompanyTransfer(dto: {
    tenantId: string;
    fromEntityId: string;
    toEntityId: string;
    sku: string;
    quantity: number;
    unitCostCents: number;
    markupPercentage: number;
    dutyCents?: number;
  }): Promise<any>;
  getIntercompanyTransfers(tenantId: string): Promise<any[]>;
  getLegalEntities(tenantId: string): Promise<LegalEntity[]>;
  getIntercompanyTransfers(tenantId: string): Promise<IntercompanyTransfer[]>;

  // API Usage
  getApiUsageMetrics(tenantId: string): Promise<ApiUsageMetric[]>;

  startCycleCount(
    tenantId: string,
    name: string,
    isBlindCount: boolean,
    abcClass?: string,
    zone?: string,
  ): Promise<any>;
  submitCycleCount(id: string, countedLines: any): Promise<void>;
  getCycleCounts(tenantId: string): Promise<any[]>;

  submitASN(
    tenantId: string,
    poId: string,
    supplierId: string,
    expectedArrivalDate: string,
    lines: any[],
  ): Promise<any>;
  getASNs(tenantId: string, supplierId: string): Promise<any[]>;

  getNotifications(tenantId: string, userId: string): Promise<any[]>;
  markNotificationRead(id: string): Promise<void>;

  generateAgingReport(tenantId: string): Promise<any>;
}

// --- React Context Infrastructure ---
export interface ClientContextType {
  client: InventoryClient;
  backendType: BackendType;
  setBackendType: (type: BackendType) => void;
  storageMode?: StorageMode;
  setStorageMode?: (mode: StorageMode) => void;
  canonicalClient?: CanonicalApiClient;
}

export const InventoryClientContext = createContext<ClientContextType | null>(
  null,
);

export const useInventory = () => {
  const context = useContext(InventoryClientContext);
  if (!context) {
    throw new Error(
      "useInventory must be used within an InventoryClientProvider",
    );
  }
  return context;
};
