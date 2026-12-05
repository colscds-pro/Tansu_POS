
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { 
  Product, Category, InventoryItem, Transaction, Outlet, 
  CartItem, PaymentMethod, OrderStatus, UserRole, StaffMember, Permissions,
  Customer, Expense, ExpenseType, DailyClosing, Purchase, StockTransfer, StockRequest,
  MembershipTier, BulkDiscountRule, ProductionRecord, Attendance, LeaveRequest,
  MenuSimulation, LoyaltyConfig, WIPRecipe, BrandConfig
} from './types';
import { PRODUCTS, INVENTORY_ITEMS, OUTLETS, INITIAL_STAFF } from './constants';

const STORAGE_USER_KEY = 'foodos_session_user';
const STORAGE_OUTLET_KEY = 'foodos_active_outlet';
const STORAGE_CLOUD_URL = 'foodos_supabase_url';
const STORAGE_CLOUD_KEY = 'foodos_supabase_key';
const STORAGE_SYNC_QUEUE = 'foodos_sync_queue';
const CACHE_KEY_PREFIX = 'foodos_cache_';

export const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

export interface SyncQueueItem {
  id: string;
  table: string;
  operation: 'insert' | 'update' | 'upsert' | 'delete';
  payload?: any;
  matchColumn?: string;
  matchValue?: any;
  timestamp: string;
  status: 'pending' | 'syncing' | 'failed';
  retryCount?: number;
  errorMessage?: string;
  httpStatus?: number;
  errorCode?: string;
  lastAttemptAt?: string;
  keepaliveSentAt?: string;
}

export const getPermissionsByRole = (role: UserRole): Permissions => {
  switch (role) {
    case UserRole.OWNER:
      return { canAccessReports: true, canManageStaff: true, canManageMenu: true, canManageInventory: true, canProcessSales: true, canVoidTransactions: true, canManageSettings: true };
    case UserRole.MANAGER:
      return { canAccessReports: true, canManageStaff: false, canManageMenu: true, canManageInventory: true, canProcessSales: true, canVoidTransactions: true, canManageSettings: true };
    case UserRole.CASHIER:
      return { canAccessReports: false, canManageStaff: false, canManageMenu: false, canManageInventory: true, canProcessSales: true, canVoidTransactions: false, canManageSettings: false };
    default:
      return { canAccessReports: false, canManageStaff: false, canManageMenu: false, canManageInventory: false, canProcessSales: false, canVoidTransactions: false, canManageSettings: false };
  }
};

export const getTodayDateString = () => new Date().toLocaleDateString('en-CA');

export const isOwnerOrAdminRole = (role?: string | UserRole): boolean => {
  if (!role) return false;
  const r = String(role).toUpperCase();
  return role === UserRole.OWNER || r === 'OWNER' || r === 'ADMIN' || r === 'PEMILIK';
};

export const isExecutiveRole = (role?: string | UserRole): boolean => {
  if (!role) return false;
  const r = String(role).toUpperCase();
  return isOwnerOrAdminRole(role) || role === UserRole.MANAGER || r === 'MANAGER' || r === 'MANAJER';
};

export const findUnclosedPreviousShift = (staffId: string, attendanceList: Attendance[] = []): Attendance | undefined => {
  const todayStr = getTodayDateString();
  return [...attendanceList]
    .filter(a => {
      if (a.staffId !== staffId || a.clockOut) return false;
      const clockInDate = new Date(a.clockIn).toLocaleDateString('en-CA');
      const recDate = typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : clockInDate;
      return clockInDate !== todayStr || recDate !== todayStr;
    })
    .sort((a, b) => new Date(b.clockIn).getTime() - new Date(a.clockIn).getTime())[0];
};

interface AppState {
  products: Product[]; categories: Category[]; inventory: InventoryItem[]; stockTransfers: StockTransfer[]; stockRequests: StockRequest[]; productionRecords: ProductionRecord[]; wipRecipes: WIPRecipe[]; transactions: Transaction[]; filteredTransactions: Transaction[]; outlets: Outlet[]; currentUser: StaffMember | null; isAuthenticated: boolean; loginTime: Date | null; cart: CartItem[]; staff: StaffMember[]; attendance: Attendance[]; leaveRequests: LeaveRequest[]; selectedOutletId: string; customers: Customer[]; selectedCustomerId: string | null; expenses: Expense[]; expenseTypes: ExpenseType[]; dailyClosings: DailyClosing[]; purchases: Purchase[]; connectedPrinter: any | null; membershipTiers: MembershipTier[]; bulkDiscounts: BulkDiscountRule[]; simulations: MenuSimulation[]; loyaltyConfig: LoyaltyConfig; brandConfig: BrandConfig; isSaving: boolean; isBackgroundSyncing: boolean; isCloudConnected: boolean; isInitialLoading: boolean; cloudError: string | null; cloudConfig: { url: string; key: string }; isOnline: boolean; pendingSyncCount: number; failedSyncCount: number; syncQueue: SyncQueueItem[]; lastSyncedAt: string | null;
}

interface CloneSetupResult {
  success: boolean;
  message: string;
  counts?: {
    inventory: number;
    products: number;
    categories: number;
    wipRecipes: number;
    expenseTypes: number;
  };
}

interface AppActions {
  login: (username: string, password?: string) => Promise<{ success: boolean; message?: string }>; logout: () => void; clearSession: () => void; switchOutlet: (id: string) => void; addToCart: (product: Product) => void; removeFromCart: (productId: string) => void; updateCartQuantity: (productId: string, delta: number) => void; clearCart: () => void; checkout: (paymentMethod: PaymentMethod, redeemPoints?: number, membershipDiscount?: number, bulkDiscount?: number) => Promise<void>; addStaff: (member: StaffMember) => Promise<void>; updateStaff: (member: StaffMember) => Promise<void>; deleteStaff: (id: string) => Promise<void>; clockIn: (lat?: number, lng?: number, notes?: string) => Promise<{ success: boolean; message?: string; code?: string; unclosedShift?: Attendance }>; clockOut: (closingInfo?: { actualCash?: number; notes?: string }) => Promise<void>; forceCloseShift: (attendanceId: string) => Promise<{ success: boolean; message: string }>; approveAndClosePreviousShift: (attendanceId: string, approvalSecret: string) => Promise<{ success: boolean; message: string; approverName?: string }>; getUnclosedPreviousShift: (staffId?: string) => Attendance | undefined; submitLeave: (leave: any) => Promise<void>; updateLeaveStatus: (id: string, status: 'APPROVED' | 'REJECTED') => Promise<void>; addProduct: (product: Product, options?: { syncMasterToAllBranches?: boolean }) => Promise<void>; updateProduct: (product: Product, options?: { syncMasterToAllBranches?: boolean; newlyEnabledOutletIds?: string[] }) => Promise<void>; deleteProduct: (id: string) => Promise<void>; addInventoryItem: (item: any, outletIds?: string[]) => Promise<void>; updateInventoryItem: (item: InventoryItem, options?: { additionalOutletIds?: string[]; syncToAllBranches?: boolean; originalName?: string }) => Promise<void>; deleteInventoryItem: (id: string) => Promise<void>; performClosing: (actualCash: number, notes: string, openingBalance: number, shiftName: string) => Promise<void>; addPurchase: (purchase: { inventoryItemId: string; quantity: number; unitPrice: number; requestId?: string }) => Promise<void>; selectCustomer: (id: string | null) => void; addCustomer: (customer: any) => Promise<void>; updateCustomer: (customer: Customer) => Promise<void>; deleteCustomer: (id: string) => Promise<void>; addOutlet: (outlet: Outlet) => Promise<void>; updateOutlet: (outlet: Outlet) => Promise<void>; deleteOutlet: (id: string) => Promise<void>; setConnectedPrinter: (device: any) => void; processProduction: (data: { resultItemId: string; resultQuantity: number; components: { inventoryItemId: string; quantity: number }[] }) => Promise<void>; addWIPRecipe: (recipe: Omit<WIPRecipe, 'id'>) => Promise<void>; updateWIPRecipe: (recipe: WIPRecipe) => Promise<void>; deleteWIPRecipe: (id: string) => Promise<void>; transferStock: (from: string, to: string, item: string, qty: number) => Promise<void>; respondToTransfer: (id: string, status: 'ACCEPTED' | 'REJECTED') => Promise<void>; addMembershipTier: (tier: any) => Promise<void>; updateMembershipTier: (tier: any) => Promise<void>; deleteMembershipTier: (id: string) => Promise<void>; addBulkDiscount: (rule: any) => Promise<void>; updateBulkDiscount: (rule: any) => Promise<void>; deleteBulkDiscount: (id: string) => Promise<void>; saveSimulation: (sim: MenuSimulation) => Promise<void>; deleteSimulation: (id: string) => Promise<void>; updateLoyaltyConfig: (config: LoyaltyConfig) => Promise<void>; updateBrandConfig: (config: BrandConfig) => Promise<void>; resetOutletData: (outletId: string) => Promise<void>; voidTransaction: (txId: string) => Promise<void>; fetchFromCloud: () => Promise<void>; cloneOutletSetup: (fromOutletId: string, toOutletId: string) => Promise<CloneSetupResult>; resetGlobalData: () => Promise<void>; resetAttendanceLogs: () => Promise<void>; syncToCloud: () => Promise<void>; retrySyncItem: (queueItemId: string) => void; retryAllFailedSyncItems: () => void; dismissSyncItem: (queueItemId: string) => void; exportTableToCSV: (table: string) => void; importCSVToTable: (table: string, csv: string) => Promise<boolean>; addExpense: (expense: any) => Promise<void>; updateExpense: (id: string, d: Partial<Expense>) => Promise<void>; deleteExpense: (id: string) => Promise<void>; addExpenseType: (name: string) => Promise<void>; updateExpenseType: (id: string, name: string) => Promise<void>; deleteExpenseType: (id: string) => Promise<void>; addCategory: (name: string) => Promise<void>; updateCategory: (id: string, name: string) => Promise<void>; deleteCategory: (id: string) => Promise<void>; reorderCategories: (newList: Category[]) => Promise<void>;
  saveCloudConfig: (url: string, key: string) => void;
}

const AppContext = createContext<(AppState & AppActions) | undefined>(undefined);

const hydrateDates = (obj: any): any => {
  if (!obj || typeof obj !== 'object') return obj;
  if (Array.isArray(obj)) return obj.map(hydrateDates);
  const newObj: any = {};
  for (const key in obj) {
    const val = obj[key];
    if (key === 'date') { newObj[key] = val; continue; }
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(val)) {
      const d = new Date(val);
      newObj[key] = isNaN(d.getTime()) ? val : d;
    } else if (val !== null && typeof val === 'object' && !(val instanceof Date)) {
      newObj[key] = hydrateDates(val);
    } else {
      newObj[key] = val;
    }
  }
  return newObj;
};

const serializePayload = (obj: any): any => {
  if (obj === undefined) return undefined;
  return JSON.parse(JSON.stringify(obj));
};

const loadFromCache = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(`${CACHE_KEY_PREFIX}${key}`);
    if (raw === null) return fallback;
    return hydrateDates(JSON.parse(raw)) as T;
  } catch (e) {
    return fallback;
  }
};

const saveToCache = <T,>(key: string, data: T): void => {
  try {
    localStorage.setItem(`${CACHE_KEY_PREFIX}${key}`, JSON.stringify(data));
  } catch (e) {
    console.warn(`Failed to persist local cache for ${key}:`, e);
  }
};

const loadSyncQueue = (): SyncQueueItem[] => {
  try {
    const raw = localStorage.getItem(STORAGE_SYNC_QUEUE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item: any) => ({
      ...item,
      id: item?.id || generateUUID(),
      status: item?.status === 'failed' ? 'failed' : 'pending',
      retryCount: typeof item?.retryCount === 'number' ? item.retryCount : 0,
    }));
  } catch (e) {
    return [];
  }
};

const saveSyncQueue = (queue: SyncQueueItem[]): void => {
  try {
    localStorage.setItem(STORAGE_SYNC_QUEUE, JSON.stringify(queue));
  } catch (e) {
    console.warn('Failed to persist sync queue:', e);
  }
};

const isSchemaOrValidationError = (err: any): boolean => {
  if (!err) return false;
  if (typeof err.status === 'number' && err.status >= 400 && err.status < 500) {
    return true;
  }
  const code = String(err.code || '').toUpperCase();
  if (/^(PGRST|22|23|42)/.test(code)) {
    return true;
  }
  return false;
};

const isNetworkFailure = (err: any): boolean => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  if (isSchemaOrValidationError(err)) return false;

  const msg = String(err.message || err.details || err).toLowerCase();
  const code = String(err.code || '').toUpperCase();
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('fetch') ||
    msg.includes('timeout') ||
    msg.includes('network')
  ) {
    return true;
  }
  if (err.name === 'TypeError' || err.status === 0 || (typeof err.status === 'number' && err.status >= 500)) {
    return true;
  }
  if (code === '' && msg.includes('error')) {
    return true;
  }
  return false;
};

const attachHttpStatus = (error: any, status?: number): never => {
  if (error && typeof error === 'object' && status !== undefined && error.status === undefined) {
    error.status = status;
  }
  throw error;
};

const executeSupabaseOperation = async (
  client: SupabaseClient,
  item: Pick<SyncQueueItem, 'table' | 'operation' | 'payload' | 'matchColumn' | 'matchValue'>
): Promise<void> => {
  const { table, operation, payload, matchColumn, matchValue } = item;
  if (operation === 'insert') {
    const { error, status } = await client.from(table).insert(payload);
    if (error) attachHttpStatus(error, status);
  } else if (operation === 'update') {
    let query = client.from(table).update(payload);
    if (matchColumn && matchValue !== undefined) {
      query = query.eq(matchColumn, matchValue);
    }
    const { error, status } = await query;
    if (error) attachHttpStatus(error, status);
  } else if (operation === 'upsert') {
    const { error, status } = await client.from(table).upsert(payload);
    if (error) attachHttpStatus(error, status);
  } else if (operation === 'delete') {
    if (payload?.operator === 'neq' && matchColumn && matchValue !== undefined) {
      const { error, status } = await client.from(table).delete().neq(matchColumn, matchValue);
      if (error) attachHttpStatus(error, status);
    } else if (matchColumn && matchValue !== undefined) {
      const { error, status } = await client.from(table).delete().eq(matchColumn, matchValue);
      if (error) attachHttpStatus(error, status);
    }
  }
};

const cleanCredential = (val?: string | null): string => {
  const trimmed = (val || '').trim();
  if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return '';
  return trimmed;
};

const normalizeSupabaseUrl = (rawUrl?: string | null): string => {
  const cleaned = cleanCredential(rawUrl);
  if (!cleaned) return '';
  try {
    const parsed = new URL(cleaned);
    if (parsed.hostname === 'supabase.com') {
      const match = parsed.pathname.match(/\/project\/([a-z0-9]+)/i);
      if (match) return `https://${match[1]}.supabase.co`;
    }
    if (parsed.hostname.endsWith('.supabase.co') || parsed.hostname.endsWith('.supabase.in')) {
      return parsed.origin;
    }
    const strippedPath = parsed.pathname
      .replace(/\/(rest|auth|storage|realtime|functions)\/v1.*$/i, '')
      .replace(/\/+$/, '');
    return `${parsed.origin}${strippedPath}`;
  } catch {
    return cleaned.replace(/\/+$/, '');
  }
};

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const envUrl = normalizeSupabaseUrl(import.meta.env.VITE_SUPABASE_URL);
  const envKey = cleanCredential(import.meta.env.VITE_SUPABASE_ANON_KEY);

  const [cloudConfig, setCloudConfig] = useState(() => ({
    url: envUrl || normalizeSupabaseUrl(typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_CLOUD_URL) : ''),
    key: envKey || cleanCredential(typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_CLOUD_KEY) : '')
  }));

  const [supabase, setSupabase] = useState<SupabaseClient | null>(null);
  const [isCloudConnected, setIsCloudConnected] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isSaving] = useState(false); // Always non-blocking (0ms Instant Local-First UI)
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() => typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [syncQueue, setSyncQueue] = useState<SyncQueueItem[]>(() => loadSyncQueue());

  const isFirstLoadRef = useRef(true);
  const isSyncingRef = useRef(false);
  const syncQueueRef = useRef<SyncQueueItem[]>(syncQueue);
  const supabaseRef = useRef<SupabaseClient | null>(supabase);
  const isCloudConnectedRef = useRef(isCloudConnected);
  const cloudConfigRef = useRef(cloudConfig);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastKeepaliveFlushRef = useRef(0);
  const processSyncQueueRef = useRef<((clientOverride?: SupabaseClient, showAlertsOnReject?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    syncQueueRef.current = syncQueue;
    saveSyncQueue(syncQueue);
  }, [syncQueue]);

  useEffect(() => {
    supabaseRef.current = supabase;
  }, [supabase]);

  useEffect(() => {
    isCloudConnectedRef.current = isCloudConnected;
  }, [isCloudConnected]);

  useEffect(() => {
    cloudConfigRef.current = cloudConfig;
  }, [cloudConfig]);

  // Persistent local cache initialization (loads immediately from localStorage before cloud fetch)
  const [products, setProducts] = useState<Product[]>(() => loadFromCache('products', PRODUCTS));
  const [categories, setCategories] = useState<Category[]>(() => loadFromCache('categories', []));
  const [inventory, setInventory] = useState<InventoryItem[]>(() => loadFromCache('inventory', INVENTORY_ITEMS));
  const [outlets, setOutlets] = useState<Outlet[]>(() => loadFromCache('outlets', OUTLETS));
  const [staff, setStaff] = useState<StaffMember[]>(() => loadFromCache('staff', INITIAL_STAFF));
  const [attendance, setAttendance] = useState<Attendance[]>(() => loadFromCache('attendance', []));
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>(() => loadFromCache('leave_requests', []));
  const [customers, setCustomers] = useState<Customer[]>(() => loadFromCache('customers', []));
  const [transactions, setTransactions] = useState<Transaction[]>(() => loadFromCache('transactions', []));
  const [expenses, setExpenses] = useState<Expense[]>(() => loadFromCache('expenses', []));
  const [expenseTypes, setExpenseTypes] = useState<ExpenseType[]>(() => loadFromCache('expense_types', []));
  const [dailyClosings, setDailyClosings] = useState<DailyClosing[]>(() => loadFromCache('daily_closings', []));
  const [stockTransfers, setStockTransfers] = useState<StockTransfer[]>(() => loadFromCache('stock_transfers', []));
  const [stockRequests, setStockRequests] = useState<StockRequest[]>(() => loadFromCache('stock_requests', []));
  const [productionRecords, setProductionRecords] = useState<ProductionRecord[]>(() => loadFromCache('production_records', []));
  const [wipRecipes, setWipRecipes] = useState<WIPRecipe[]>(() => loadFromCache('wip_recipes', []));
  const [purchases, setPurchases] = useState<Purchase[]>(() => loadFromCache('purchases', []));
  const [membershipTiers, setMembershipTiers] = useState<MembershipTier[]>(() => loadFromCache('membership_tiers', []));
  const [bulkDiscounts, setBulkDiscounts] = useState<BulkDiscountRule[]>(() => loadFromCache('bulk_discounts', []));
  const [simulations, setSimulations] = useState<MenuSimulation[]>(() => loadFromCache('simulations', []));
  const [loyaltyConfig, setLoyaltyConfig] = useState<LoyaltyConfig>(() =>
    loadFromCache('loyalty_config', { isEnabled: true, earningAmountPerPoint: 1000, redemptionValuePerPoint: 100, minRedeemPoints: 50 })
  );
  const [brandConfig, setBrandConfig] = useState<BrandConfig>(() =>
    loadFromCache('brand_config', { name: 'Food OS', tagline: 'Enterprise Cloud POS', logoUrl: '', primaryColor: '#6366f1' })
  );

  // Sync every state mutation to localStorage immediately
  useEffect(() => saveToCache('products', products), [products]);
  useEffect(() => saveToCache('categories', categories), [categories]);
  useEffect(() => saveToCache('inventory', inventory), [inventory]);
  useEffect(() => saveToCache('outlets', outlets), [outlets]);
  useEffect(() => saveToCache('staff', staff), [staff]);
  useEffect(() => saveToCache('attendance', attendance), [attendance]);
  useEffect(() => saveToCache('leave_requests', leaveRequests), [leaveRequests]);
  useEffect(() => saveToCache('customers', customers), [customers]);
  useEffect(() => saveToCache('transactions', transactions), [transactions]);
  useEffect(() => saveToCache('expenses', expenses), [expenses]);
  useEffect(() => saveToCache('expense_types', expenseTypes), [expenseTypes]);
  useEffect(() => saveToCache('daily_closings', dailyClosings), [dailyClosings]);
  useEffect(() => saveToCache('stock_transfers', stockTransfers), [stockTransfers]);
  useEffect(() => saveToCache('stock_requests', stockRequests), [stockRequests]);
  useEffect(() => saveToCache('production_records', productionRecords), [productionRecords]);
  useEffect(() => saveToCache('wip_recipes', wipRecipes), [wipRecipes]);
  useEffect(() => saveToCache('purchases', purchases), [purchases]);
  useEffect(() => saveToCache('membership_tiers', membershipTiers), [membershipTiers]);
  useEffect(() => saveToCache('bulk_discounts', bulkDiscounts), [bulkDiscounts]);
  useEffect(() => saveToCache('simulations', simulations), [simulations]);
  useEffect(() => saveToCache('loyalty_config', loyaltyConfig), [loyaltyConfig]);
  useEffect(() => saveToCache('brand_config', brandConfig), [brandConfig]);

  const [currentUser, setCurrentUser] = useState<StaffMember | null>(() => {
    try {
      const savedUser = localStorage.getItem(STORAGE_USER_KEY);
      return savedUser ? hydrateDates(JSON.parse(savedUser)) : null;
    } catch (e) { return null; }
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => localStorage.getItem(STORAGE_USER_KEY) !== null);
  const [selectedOutletId, setSelectedOutletId] = useState<string>(() => localStorage.getItem(STORAGE_OUTLET_KEY) || 'out1');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [cart, setOrderCart] = useState<CartItem[]>([]);
  const [connectedPrinter, setConnectedPrinter] = useState<any>(null);
  const [loginTime, setLoginTime] = useState<Date | null>(null);

  const scheduleDebouncedSync = useCallback((delayMs = 2500) => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      processSyncQueueRef.current?.(undefined, false);
    }, delayMs);
  }, []);

  const enqueueSyncOperation = useCallback((op: Omit<SyncQueueItem, 'id' | 'timestamp' | 'status'>) => {
    const item: SyncQueueItem = {
      ...op,
      id: generateUUID(),
      payload: serializePayload(op.payload),
      timestamp: new Date().toISOString(),
      status: 'pending',
      retryCount: 0,
    };
    const nextQueue = [...syncQueueRef.current, item];
    syncQueueRef.current = nextQueue;
    saveSyncQueue(nextQueue);
    setSyncQueue(nextQueue);
    scheduleDebouncedSync(2500);
  }, [scheduleDebouncedSync]);

  // Instant Local-First: NEVER block UI / await network before updating state & queue
  const executeOrQueue = useCallback((op: Omit<SyncQueueItem, 'id' | 'timestamp' | 'status'>) => {
    enqueueSyncOperation(op);
  }, [enqueueSyncOperation]);

  const verifyCloudConnection = useCallback(async (client: SupabaseClient): Promise<{ ok: boolean; errorMessage?: string }> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsCloudConnected(false);
      isCloudConnectedRef.current = false;
      return { ok: false, errorMessage: 'Perangkat sedang offline.' };
    }

    try {
      const { error } = await client.from('brand_config').select('id').limit(1);
      if (error) {
        console.error('[Supabase Connection Validation Failed]', error);
        const msg = error.code === 'PGRST125'
          ? `${error.message} — Pastikan Supabase URL hanya berupa https://<project-id>.supabase.co tanpa path tambahan.`
          : (error.message || 'Gagal memvalidasi koneksi Supabase.');
        setIsCloudConnected(false);
        isCloudConnectedRef.current = false;
        setCloudError(msg);
        return { ok: false, errorMessage: msg };
      }
      setIsCloudConnected(true);
      isCloudConnectedRef.current = true;
      setCloudError(null);
      return { ok: true };
    } catch (err: any) {
      console.error('[Supabase Connection Validation Exception]', err);
      const msg = err?.message || 'Tidak dapat menjangkau server Supabase.';
      setIsCloudConnected(false);
      isCloudConnectedRef.current = false;
      setCloudError(msg);
      return { ok: false, errorMessage: msg };
    }
  }, []);

  // Initialize Supabase Client (credentials only; isCloudConnected stays false until verified)
  useEffect(() => {
    const cleanUrl = normalizeSupabaseUrl(cloudConfig.url);
    const cleanKey = cleanCredential(cloudConfig.key);
    if (cleanUrl && cleanKey) {
      if (!/^https?:\/\/.+/i.test(cleanUrl)) {
        setSupabase(null);
        supabaseRef.current = null;
        setIsCloudConnected(false);
        isCloudConnectedRef.current = false;
        setCloudError("URL Supabase tidak valid (harus diawali https:// atau http://).");
        setIsInitialLoading(false);
        return;
      }
      try {
        const client = createClient(cleanUrl, cleanKey);
        setSupabase(client);
        supabaseRef.current = client;
        setIsCloudConnected(false);
        isCloudConnectedRef.current = false;
        setCloudError(null);
      } catch (e: any) {
        console.error('[Supabase Client Init Error]', e);
        setSupabase(null);
        supabaseRef.current = null;
        setIsCloudConnected(false);
        isCloudConnectedRef.current = false;
        setCloudError(e?.message || "Database Connection Failed.");
        setIsInitialLoading(false);
      }
    } else {
      setSupabase(null);
      supabaseRef.current = null;
      setIsCloudConnected(false);
      isCloudConnectedRef.current = false;
      setCloudError(null);
      setIsInitialLoading(false);
    }
  }, [cloudConfig]);

  const fetchFromCloud = useCallback(async () => {
    const client = supabaseRef.current;
    if (!client) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    // Anti-hilang data protection: NEVER overwrite localStorage / React state while unsynced queue items exist
    if (syncQueueRef.current.length > 0) {
      console.info(`[Sync Protection] Skipping fetchFromCloud() because ${syncQueueRef.current.length} queue item(s) remain unsynced.`);
      return;
    }

    setCloudError(null);

    const safeFetch = async (table: string, setter: (data: any) => void, fallback?: any) => {
      try {
        const { data, error } = await client.from(table).select('*');
        if (error) throw error;
        // Double-check queue did not gain items while awaiting cloud response
        if (syncQueueRef.current.length > 0) return;

        if (data && data.length > 0) {
           setter(hydrateDates(data));
        } else if (data && data.length === 0) {
           if (fallback && fallback.length > 0 && isFirstLoadRef.current) {
             // Keep fallback/cached data if cloud table is empty on initial setup
           } else if (!fallback) {
             setter([]);
           }
        }
      } catch (e: any) {
        // Keep localStorage cached state intact when fetch fails
        if (isNetworkFailure(e)) {
          throw e;
        }
      }
    };

    try {
      await Promise.all([
        safeFetch('products', setProducts, PRODUCTS),
        safeFetch('categories', (d) => setCategories(d.sort((a:any, b:any) => (a.sortOrder || 0) - (b.sortOrder || 0)))),
        safeFetch('outlets', setOutlets, OUTLETS),
        safeFetch('staff', (data) => {
           setStaff(data);
           const savedUser = localStorage.getItem(STORAGE_USER_KEY);
           if (savedUser) {
              const parsed = JSON.parse(savedUser);
              const freshUser = data.find((s: any) => s.id === parsed.id || s.username === parsed.username);
              if (freshUser) {
                  const hydratedUser = hydrateDates(freshUser);
                  setCurrentUser(hydratedUser);
                  localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(hydratedUser));
              }
           }
        }, INITIAL_STAFF),
        safeFetch('inventory', setInventory, INVENTORY_ITEMS),
        safeFetch('attendance', setAttendance),
        safeFetch('transactions', setTransactions),
        safeFetch('expenses', setExpenses),
        safeFetch('daily_closings', setDailyClosings),
        safeFetch('leave_requests', setLeaveRequests),
        safeFetch('customers', setCustomers),
        safeFetch('expense_types', setExpenseTypes),
        safeFetch('stock_transfers', setStockTransfers),
        safeFetch('production_records', setProductionRecords),
        safeFetch('purchases', setPurchases),
        safeFetch('membership_tiers', setMembershipTiers),
        safeFetch('bulk_discounts', setBulkDiscounts),
        safeFetch('simulations', setSimulations),
        safeFetch('wip_recipes', setWipRecipes),
      ]);

      if (syncQueueRef.current.length === 0) {
        const loyal = await client.from('loyalty_config').select('*').eq('id', 'global').maybeSingle();
        if (loyal.data && syncQueueRef.current.length === 0) setLoyaltyConfig(hydrateDates(loyal.data));

        const brand = await client.from('brand_config').select('*').eq('id', 'global').maybeSingle();
        if (brand.data && syncQueueRef.current.length === 0) setBrandConfig(hydrateDates(brand.data));
        setLastSyncedAt(new Date().toISOString());
      }
    } catch (e: any) {
      if (!isNetworkFailure(e)) {
        setCloudError("Database Sync Error.");
      }
    } finally {
      setIsInitialLoading(false);
      isFirstLoadRef.current = false;
    }
  }, []);

  const processSyncQueue = useCallback(async (clientOverride?: SupabaseClient, showAlertsOnReject = false) => {
    const client = clientOverride || supabaseRef.current;
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
    setIsOnline(online);

    if (!client) {
      if (showAlertsOnReject) {
        alert('Kredensial Supabase belum dikonfigurasi. Atur di menu Maintenance atau .env.');
      }
      return;
    }
    if (!online) {
      if (showAlertsOnReject) {
        alert('Perangkat sedang offline. Antrean akan disinkronkan saat koneksi kembali online.');
      }
      return;
    }
    if (isSyncingRef.current) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    isSyncingRef.current = true;
    setIsBackgroundSyncing(true);

    try {
      if (!isCloudConnectedRef.current) {
        const check = await verifyCloudConnection(client);
        if (!check.ok) {
          if (showAlertsOnReject && check.errorMessage) {
            alert(`Koneksi Supabase gagal: ${check.errorMessage}`);
          }
          return;
        }
      }

      let hitNetworkFailure = false;

      // Drain all currently pending items sequentially (including newly appended ones during sync)
      while (true) {
        const nextPending = syncQueueRef.current.find(q => q.status === 'pending' || q.status === 'syncing');
        if (!nextPending) break;

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setIsOnline(false);
          hitNetworkFailure = true;
          break;
        }

        // Mark item as syncing in state/ref
        const syncingQueue = syncQueueRef.current.map(q =>
          q.id === nextPending.id ? { ...q, status: 'syncing' as const, lastAttemptAt: new Date().toISOString() } : q
        );
        syncQueueRef.current = syncingQueue;
        saveSyncQueue(syncingQueue);
        setSyncQueue(syncingQueue);

        try {
          await executeSupabaseOperation(client, nextPending);
          const remaining = syncQueueRef.current.filter(q => q.id !== nextPending.id);
          syncQueueRef.current = remaining;
          saveSyncQueue(remaining);
          setSyncQueue(remaining);
          setLastSyncedAt(new Date().toISOString());
        } catch (err: any) {
          console.error(`[Supabase Sync Error] table=${nextPending.table} operation=${nextPending.operation}`, err);

          // Duplicate key ONLY after an interrupted keepalive flush means keepalive already persisted it
          if (String(err?.code) === '23505' && nextPending.keepaliveSentAt) {
            const remaining = syncQueueRef.current.filter(q => q.id !== nextPending.id);
            syncQueueRef.current = remaining;
            saveSyncQueue(remaining);
            setSyncQueue(remaining);
            continue;
          }

          if (isNetworkFailure(err)) {
            const msg = err?.message || 'Koneksi jaringan ke Supabase gagal / timeout.';
            const updatedQueue = syncQueueRef.current.map(q =>
              q.id === nextPending.id
                ? {
                    ...q,
                    status: 'pending' as const,
                    retryCount: (q.retryCount || 0) + 1,
                    errorMessage: msg,
                    lastAttemptAt: new Date().toISOString(),
                  }
                : q
            );
            syncQueueRef.current = updatedQueue;
            saveSyncQueue(updatedQueue);
            setSyncQueue(updatedQueue);
            setCloudError(msg);
            setIsCloudConnected(false);
            isCloudConnectedRef.current = false;
            hitNetworkFailure = true;
            // Auto-retry in 5 seconds if still online
            if (typeof navigator === 'undefined' || navigator.onLine) {
              retryTimerRef.current = setTimeout(() => {
                retryTimerRef.current = null;
                processSyncQueueRef.current?.(undefined, false);
              }, 5000);
            }
            break;
          } else {
            // Schema / validation rejection (HTTP 400 / 409 / 422 / PGRST / SQL constraints):
            // Record error on item so Maintenance displays it, keep local data intact, and DO NOT block remaining queue items!
            const statusCode =
              typeof err?.status === 'number'
                ? err.status
                : String(err?.code) === '23505'
                ? 409
                : 400;
            const errCode = err?.code ? String(err.code) : undefined;
            const detailMsg = `[${nextPending.table}/${nextPending.operation}] (${statusCode}${errCode ? `/${errCode}` : ''}) ${err?.message || 'Ditolak oleh Supabase.'}`;
            const updatedQueue = syncQueueRef.current.map(q =>
              q.id === nextPending.id
                ? {
                    ...q,
                    status: 'failed' as const,
                    httpStatus: statusCode,
                    errorCode: errCode,
                    errorMessage: detailMsg,
                    retryCount: (q.retryCount || 0) + 1,
                    lastAttemptAt: new Date().toISOString(),
                  }
                : q
            );
            syncQueueRef.current = updatedQueue;
            saveSyncQueue(updatedQueue);
            setSyncQueue(updatedQueue);
            setCloudError(detailMsg);
            if (showAlertsOnReject) {
              alert(`Supabase menolak sinkronisasi:\n${detailMsg}${err?.hint ? `\nHint: ${err.hint}` : ''}`);
            }
            continue;
          }
        }
      }

      // Only pull updates from cloud after queue is 100% empty (length === 0)
      if (!hitNetworkFailure && syncQueueRef.current.length === 0) {
        setCloudError(null);
        await fetchFromCloud();
      }
    } finally {
      isSyncingRef.current = false;
      setIsBackgroundSyncing(false);
    }
  }, [fetchFromCloud, verifyCloudConnection]);

  useEffect(() => {
    processSyncQueueRef.current = processSyncQueue;
  }, [processSyncQueue]);

  const retrySyncItem = useCallback((queueItemId: string) => {
    const nextQueue = syncQueueRef.current.map(item =>
      item.id === queueItemId ? { ...item, status: 'pending' as const, errorMessage: undefined } : item
    );
    syncQueueRef.current = nextQueue;
    saveSyncQueue(nextQueue);
    setSyncQueue(nextQueue);
    processSyncQueueRef.current?.(undefined, true);
  }, []);

  const retryAllFailedSyncItems = useCallback(() => {
    const nextQueue = syncQueueRef.current.map(item =>
      item.status === 'failed' ? { ...item, status: 'pending' as const, errorMessage: undefined } : item
    );
    syncQueueRef.current = nextQueue;
    saveSyncQueue(nextQueue);
    setSyncQueue(nextQueue);
    processSyncQueueRef.current?.(undefined, true);
  }, []);

  const dismissSyncItem = useCallback((queueItemId: string) => {
    const nextQueue = syncQueueRef.current.filter(item => item.id !== queueItemId);
    syncQueueRef.current = nextQueue;
    saveSyncQueue(nextQueue);
    setSyncQueue(nextQueue);
    if (!nextQueue.some(q => q.status === 'failed')) {
      setCloudError(null);
    }
  }, []);

  const syncToCloud = useCallback(async () => {
    await processSyncQueue(undefined, true);
  }, [processSyncQueue]);

  // Flush remaining pending queue via fetch(..., { keepalive: true }) on refresh / tab close
  const flushQueueWithKeepalive = useCallback(() => {
    const cleanUrl = normalizeSupabaseUrl(cloudConfigRef.current.url);
    const cleanKey = cleanCredential(cloudConfigRef.current.key);
    if (!cleanUrl || !cleanKey) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const hasPending = syncQueueRef.current.some(
      item => item.status === 'pending' || item.status === 'syncing'
    );
    if (!hasPending) return;

    const now = Date.now();
    if (now - lastKeepaliveFlushRef.current < 500) return;
    lastKeepaliveFlushRef.current = now;

    let touched = false;
    const nextQueue = syncQueueRef.current.map(item => {
      if (item.status !== 'pending' && item.status !== 'syncing') return item;

      const base = `${cleanUrl}/rest/v1/${encodeURIComponent(item.table)}`;
      let targetUrl = base;
      let method: 'POST' | 'PATCH' | 'DELETE' = 'POST';
      const headers: Record<string, string> = {
        apikey: cleanKey,
        Authorization: `Bearer ${cleanKey}`,
        'Content-Type': 'application/json',
      };
      let body: string | undefined;

      if (item.operation === 'insert' || item.operation === 'upsert') {
        method = 'POST';
        headers.Prefer = 'resolution=merge-duplicates,return=minimal';
        body = JSON.stringify(item.payload);
      } else if (item.operation === 'update') {
        method = 'PATCH';
        headers.Prefer = 'return=minimal';
        if (item.matchColumn && item.matchValue !== undefined) {
          targetUrl = `${base}?${encodeURIComponent(item.matchColumn)}=eq.${encodeURIComponent(String(item.matchValue))}`;
        }
        body = JSON.stringify(item.payload);
      } else if (item.operation === 'delete') {
        method = 'DELETE';
        headers.Prefer = 'return=minimal';
        if (item.payload?.operator === 'neq' && item.matchColumn && item.matchValue !== undefined) {
          targetUrl = `${base}?${encodeURIComponent(item.matchColumn)}=neq.${encodeURIComponent(String(item.matchValue))}`;
        } else if (item.matchColumn && item.matchValue !== undefined) {
          targetUrl = `${base}?${encodeURIComponent(item.matchColumn)}=eq.${encodeURIComponent(String(item.matchValue))}`;
        }
      }

      try {
        if (body && body.length > 60000) return item;
        fetch(targetUrl, {
          method,
          headers,
          body,
          keepalive: true,
        }).catch(() => {});
        touched = true;
        return { ...item, keepaliveSentAt: new Date().toISOString() };
      } catch {
        return item;
      }
    });

    if (touched) {
      syncQueueRef.current = nextQueue;
      saveSyncQueue(nextQueue);
    }
  }, []);

  // Real connection validation on init -> drain queue first, then fetchFromCloud only if queue is empty
  useEffect(() => {
    if (!supabase) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    let cancelled = false;
    (async () => {
      const check = await verifyCloudConnection(supabase);
      if (!cancelled && check.ok) {
        await processSyncQueue(supabase, false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabase, verifyCloudConnection, processSyncQueue]);

  // Listen for online/offline & beforeunload/pagehide events
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      processSyncQueue(undefined, false);
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeunload', flushQueueWithKeepalive);
    window.addEventListener('pagehide', flushQueueWithKeepalive);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeunload', flushQueueWithKeepalive);
      window.removeEventListener('pagehide', flushQueueWithKeepalive);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    };
  }, [processSyncQueue, flushQueueWithKeepalive]);

  const actions: AppActions = {
    saveCloudConfig: (url, key) => {
      const cleanUrl = normalizeSupabaseUrl(url);
      const cleanKey = cleanCredential(key);
      if (cleanUrl && cleanKey) {
        localStorage.setItem(STORAGE_CLOUD_URL, cleanUrl);
        localStorage.setItem(STORAGE_CLOUD_KEY, cleanKey);
      } else {
        localStorage.removeItem(STORAGE_CLOUD_URL);
        localStorage.removeItem(STORAGE_CLOUD_KEY);
      }
      setCloudConfig({
        url: envUrl || cleanUrl,
        key: envKey || cleanKey
      });
      window.location.reload();
    },
    fetchFromCloud,
    syncToCloud,
    retrySyncItem,
    retryAllFailedSyncItems,
    dismissSyncItem,
    login: async (username, password) => {
      const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (supabase && online && !cloudError) {
        try {
          const { data, error } = await supabase.from('staff').select('*').eq('username', username).eq('password', password).maybeSingle();
          if (error) throw error;
          if (data) {
             const mapped = hydrateDates(data);
             if (mapped.status === 'INACTIVE') return { success: false, message: "Account disabled." };
             setCurrentUser(mapped); 
             setIsAuthenticated(true);
             localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(mapped));
             const oid = (mapped.assignedOutletIds && mapped.assignedOutletIds.length > 0) ? mapped.assignedOutletIds[0] : 'out1';
             setSelectedOutletId(oid); 
             localStorage.setItem(STORAGE_OUTLET_KEY, oid);
             return { success: true };
          }
        } catch (e) {}
      }

      // Offline / local cache staff fallback
      const cachedMatch = (staff || []).find(s => s.username === username && s.password === password);
      const localUser = cachedMatch || INITIAL_STAFF.find(s => s.username === username && s.password === password);
      if (localUser) {
         if (localUser.status === 'INACTIVE') return { success: false, message: "Account disabled." };
         setCurrentUser(localUser); 
         setIsAuthenticated(true);
         localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(localUser));
         const oid = (localUser.assignedOutletIds && localUser.assignedOutletIds.length > 0) ? localUser.assignedOutletIds[0] : 'out1';
         setSelectedOutletId(oid);
         localStorage.setItem(STORAGE_OUTLET_KEY, oid);
         return { success: true };
      }

      return { success: false, message: "Invalid credentials." };
    },
    logout: () => { 
      setIsAuthenticated(false); 
      setCurrentUser(null); 
      localStorage.removeItem(STORAGE_USER_KEY); 
    },
    clearSession: () => {
      localStorage.clear();
      window.location.reload();
    },
    switchOutlet: (id) => { setSelectedOutletId(id); localStorage.setItem(STORAGE_OUTLET_KEY, id); },
    addToCart: (p) => setOrderCart(prev => {
      const ex = prev.find(i => i.product.id === p.id);
      if (ex) return prev.map(i => i.product.id === p.id ? { ...i, quantity: i.quantity + 1 } : i);
      return [...prev, { product: p, quantity: 1 }];
    }),
    updateCartQuantity: (pid, delta) => setOrderCart(prev => prev.map(i => i.product.id === pid ? { ...i, quantity: Math.max(0, i.quantity + delta) } : i).filter(i => i.quantity > 0)),
    removeFromCart: (pid) => setOrderCart(prev => prev.filter(i => i.product.id !== pid)),
    clearCart: () => setOrderCart([]),
    checkout: async (method, redeem = 0, memberDisc = 0, bulkDisc = 0) => {
      if (selectedOutletId === 'all') return;
      if (currentUser && !isExecutiveRole(currentUser.role)) {
        const hanging = findUnclosedPreviousShift(currentUser.id, attendance || []);
        if (hanging) {
          throw new Error("Shift Sebelumnya Belum Ditutup — Membutuhkan Approval Pemilik / Manager.");
        }
      }
      let subtotal = 0; let totalCost = 0;
      cart.forEach(i => {
         const price = i.product.outletSettings?.[selectedOutletId]?.price || i.product.price;
         subtotal += price * i.quantity;
         const itemCost = (i.product.bom || []).reduce((acc, b) => {
            const inv = inventory.find(inv => inv.id === b.inventoryItemId);
            return acc + (b.quantity * (inv?.costPerUnit || 0));
         }, 0);
         totalCost += itemCost * i.quantity;
      });
      const total = Math.max(0, subtotal - memberDisc - bulkDisc - (redeem * loyaltyConfig.redemptionValuePerPoint));
      const txPayload = { id: `TX-${generateUUID()}`, outletId: selectedOutletId, customerId: selectedCustomerId || null, items: cart, subtotal, total, totalCost, paymentMethod: method, status: OrderStatus.CLOSED, timestamp: new Date().toISOString(), cashierId: currentUser?.id, cashierName: currentUser?.name, pointsEarned: Math.floor(total/1000), pointsRedeemed: redeem };
      
      const updates: { id: string, newQty: number }[] = [];
      const processDeduction = (p: Product, mult: number) => {
         if (p.isCombo && p.comboItems) {
            p.comboItems.forEach(ci => { const inner = products.find(ip => ip.id === ci.productId); if (inner) processDeduction(inner, mult * ci.quantity); });
         } else {
            (p.bom || []).forEach(b => {
               const template = inventory.find(inv => inv.id === b.inventoryItemId);
               if (template) {
                  const itemInBranch = inventory.find(inv => inv.outletId === selectedOutletId && inv.name === template.name);
                  if (itemInBranch) {
                      updates.push({ id: itemInBranch.id, newQty: (itemInBranch.quantity || 0) - (b.quantity * mult) });
                  }
               }
            });
         }
      };
      cart.forEach(i => processDeduction(i.product, i.quantity));

      // 1. Instant Local-First: update React state & localStorage synchronously (0ms)
      const nextInventory = inventory.map(inv => {
         const up = updates.find(u => u.id === inv.id);
         return up ? { ...inv, quantity: up.newQty } : inv;
      });
      const nextTransactions = [hydrateDates(txPayload), ...(transactions || [])];
      setInventory(nextInventory);
      saveToCache('inventory', nextInventory);
      setTransactions(nextTransactions);
      saveToCache('transactions', nextTransactions);
      setOrderCart([]);
      setSelectedCustomerId(null);

      // 2. Push to persistent foodos_sync_queue for debounced background sync
      executeOrQueue({ table: 'transactions', operation: 'insert', payload: txPayload });
      for (const u of updates) {
        executeOrQueue({
          table: 'inventory',
          operation: 'update',
          payload: { quantity: u.newQty },
          matchColumn: 'id',
          matchValue: u.id
        });
      }
    },
    getUnclosedPreviousShift: (staffId) => {
      const targetId = staffId || currentUser?.id;
      if (!targetId) return undefined;
      return findUnclosedPreviousShift(targetId, attendance || []);
    },
    clockIn: async (lat, lng, notes) => {
      if (!currentUser) return { success: false, message: "Session expired." };
      if (!isExecutiveRole(currentUser.role)) {
        const hanging = findUnclosedPreviousShift(currentUser.id, attendance || []);
        if (hanging) {
          return {
            success: false,
            code: 'UNCLOSED_PREVIOUS_SHIFT',
            unclosedShift: hanging,
            message: "Shift Sebelumnya Belum Ditutup — Membutuhkan Approval Pemilik / Manager."
          };
        }
      }
      const now = new Date();
      const today = getTodayDateString();
      let attStatus: 'PRESENT' | 'LATE' = 'PRESENT';
      if (!isExecutiveRole(currentUser.role) && currentUser.shiftStartTime && /^\d{1,2}:\d{2}$/.test(currentUser.shiftStartTime)) {
        const [sh, sm] = currentUser.shiftStartTime.split(':').map(Number);
        const shiftStart = new Date(now);
        shiftStart.setHours(sh, sm, 0, 0);
        if (now.getTime() > shiftStart.getTime() + 15 * 60 * 1000) {
          attStatus = 'LATE';
        }
      }
      const payload = { id: `att-${generateUUID()}`, staffId: currentUser.id, staffName: currentUser.name, outletId: selectedOutletId, date: today, clockIn: now.toISOString(), status: attStatus, latitude: lat, longitude: lng, notes };
      const nextAttendance = [...(attendance || []), hydrateDates(payload)];
      setAttendance(nextAttendance);
      saveToCache('attendance', nextAttendance);
      executeOrQueue({ table: 'attendance', operation: 'insert', payload });
      return { success: true };
    },
    clockOut: async (closingInfo) => {
      if (!currentUser) return;
      const now = new Date();
      const openShifts = (attendance || []).filter(a => a.staffId === currentUser.id && !a.clockOut);
      if (openShifts.length === 0) return;

      const closingTagParts: string[] = [];
      if (closingInfo?.actualCash !== undefined) {
        closingTagParts.push(`Kas Laci: Rp ${(closingInfo.actualCash ?? 0).toLocaleString('id-ID')}`);
      }
      if (closingInfo?.notes && closingInfo.notes.trim()) {
        closingTagParts.push(closingInfo.notes.trim());
      }
      const closingTag = closingTagParts.length > 0 ? `Tutup Shift (${closingTagParts.join(' • ')})` : '';

      const closedIds = new Set(openShifts.map(s => s.id));
      const queuedUpdates: { id: string; notes?: string }[] = [];

      const nextAttendance = (attendance || []).map(a => {
        if (!closedIds.has(a.id)) return a;
        const mergedNotes = closingTag
          ? (a.notes ? `${a.notes} | ${closingTag}` : closingTag)
          : a.notes;
        queuedUpdates.push({ id: a.id, notes: mergedNotes });
        return {
          ...a,
          clockOut: now,
          ...(mergedNotes !== undefined ? { notes: mergedNotes } : {})
        };
      });

      setAttendance(nextAttendance);
      saveToCache('attendance', nextAttendance);

      for (const rec of queuedUpdates) {
        executeOrQueue({
          table: 'attendance',
          operation: 'update',
          payload: {
            clockOut: now.toISOString(),
            ...(rec.notes !== undefined ? { notes: rec.notes } : {})
          },
          matchColumn: 'id',
          matchValue: rec.id
        });
      }
    },
    forceCloseShift: async (attendanceId) => {
      if (!currentUser || !isExecutiveRole(currentUser.role)) {
        return { success: false, message: "Hanya Pemilik atau Manager yang dapat melakukan Force Close Shift." };
      }
      const target = (attendance || []).find(a => a.id === attendanceId && !a.clockOut);
      if (!target) {
        return { success: false, message: "Shift aktif tidak ditemukan atau sudah ditutup." };
      }
      const now = new Date();
      const auditTag = `Force Closed by ${currentUser.role} (${currentUser.name} • ${now.toLocaleString('id-ID')})`;
      const updatedNotes = target.notes ? `${target.notes} | ${auditTag}` : auditTag;
      const nextAttendance = (attendance || []).map(a =>
        a.id === attendanceId ? { ...a, clockOut: now, notes: updatedNotes } : a
      );
      setAttendance(nextAttendance);
      saveToCache('attendance', nextAttendance);
      executeOrQueue({
        table: 'attendance',
        operation: 'update',
        payload: { clockOut: now.toISOString(), notes: updatedNotes },
        matchColumn: 'id',
        matchValue: attendanceId
      });
      return { success: true, message: `Shift ${target.staffName} berhasil ditutup paksa.` };
    },
    approveAndClosePreviousShift: async (attendanceId, approvalSecret) => {
      const secret = (approvalSecret || '').trim();
      if (!secret) {
        return { success: false, message: "Masukkan PIN / Password Pemilik atau Manager." };
      }
      const target = (attendance || []).find(a => a.id === attendanceId && !a.clockOut);
      if (!target) {
        return { success: false, message: "Shift menggantung tidak ditemukan atau sudah ditutup." };
      }

      const mergedStaff = [...(staff || [])];
      INITIAL_STAFF.forEach(init => {
        if (!mergedStaff.some(s => s.id === init.id || s.username === init.username)) {
          mergedStaff.push(init);
        }
      });

      let approver = mergedStaff.find(
        s => s.status !== 'INACTIVE' && isExecutiveRole(s.role) && s.password === secret
      );

      const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (!approver && supabase && online && !cloudError) {
        try {
          const { data } = await supabase.from('staff').select('*').eq('password', secret);
          if (Array.isArray(data)) {
            const matched = data.map(hydrateDates).find((s: StaffMember) => s.status !== 'INACTIVE' && isExecutiveRole(s.role));
            if (matched) approver = matched;
          }
        } catch (e) {}
      }

      if (!approver) {
        return { success: false, message: "PIN / Password Pemilik atau Manager tidak valid!" };
      }

      const now = new Date();
      const todayStr = getTodayDateString();
      const auditTag = `Closed via Manager/Owner Approval (${approver.role}: ${approver.name} • ${now.toLocaleString('id-ID')})`;

      const toCloseIds = new Set<string>([target.id]);
      (attendance || []).forEach(a => {
        if (a.staffId === target.staffId && !a.clockOut) {
          const clockInDate = new Date(a.clockIn).toLocaleDateString('en-CA');
          const recDate = typeof a.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : clockInDate;
          if (clockInDate !== todayStr || recDate !== todayStr) {
            toCloseIds.add(a.id);
          }
        }
      });

      const updatedRecords: { id: string; notes: string }[] = [];
      const nextAttendance = (attendance || []).map(a => {
        if (!toCloseIds.has(a.id)) return a;
        const nextNotes = a.notes ? `${a.notes} | ${auditTag}` : auditTag;
        updatedRecords.push({ id: a.id, notes: nextNotes });
        return { ...a, clockOut: now, notes: nextNotes };
      });

      setAttendance(nextAttendance);
      saveToCache('attendance', nextAttendance);

      for (const rec of updatedRecords) {
        executeOrQueue({
          table: 'attendance',
          operation: 'update',
          payload: { clockOut: now.toISOString(), notes: rec.notes },
          matchColumn: 'id',
          matchValue: rec.id
        });
      }

      return {
        success: true,
        message: `Shift lama ditutup (${auditTag}). Silakan lakukan Clock-In hari ini.`,
        approverName: approver.name
      };
    },
    submitLeave: async (l) => { 
      const payload = { ...l, id: `lv-${generateUUID()}`, status: 'PENDING', requestedAt: new Date().toISOString(), startDate: new Date(l.startDate).toISOString(), endDate: new Date(l.endDate).toISOString(), staffId: currentUser?.id, staffName: currentUser?.name, outletId: selectedOutletId }; 
      const next = [...(leaveRequests || []), hydrateDates(payload)];
      setLeaveRequests(next);
      saveToCache('leave_requests', next);
      executeOrQueue({ table: 'leave_requests', operation: 'insert', payload });
    },
    updateLeaveStatus: async (id, s) => {
      const next = (leaveRequests || []).map(l => l.id === id ? { ...l, status: s } : l);
      setLeaveRequests(next);
      saveToCache('leave_requests', next);
      executeOrQueue({
        table: 'leave_requests',
        operation: 'update',
        payload: { status: s },
        matchColumn: 'id',
        matchValue: id
      });
    },
    performClosing: async (actualCash, notes, openingBalance, shiftName) => {
       if (!currentUser) return;
       const now = new Date();
       const start = new Date(); start.setHours(0,0,0,0);
       const txs = (transactions || []).filter(t => t.outletId === selectedOutletId && t.cashierId === currentUser.id && t.status === OrderStatus.CLOSED && new Date(t.timestamp) >= start);
       const cash = txs.filter(t => t.paymentMethod === PaymentMethod.CASH).reduce((a,b)=>a+(b.total ?? 0), 0);
       const qris = txs.filter(t => t.paymentMethod === PaymentMethod.QRIS).reduce((a,b)=>a+(b.total ?? 0), 0);
       const exp = (expenses || []).filter(e => e.outletId === selectedOutletId && e.staffId === currentUser.id && new Date(e.timestamp) >= start).reduce((a,b)=>a+b.amount, 0);
       const closingPayload = { id: `CLS-${generateUUID()}`, outletId: selectedOutletId, staffId: currentUser.id, staffName: currentUser.name, timestamp: now.toISOString(), shiftName, openingBalance, totalSalesCash: cash, totalSalesQRIS: qris, totalExpenses: exp, actualCash, discrepancy: actualCash - (openingBalance + cash - exp), notes, status: 'APPROVED' };
       const nextClosings = [hydrateDates(closingPayload), ...(dailyClosings || [])];
       setDailyClosings(nextClosings);
       saveToCache('daily_closings', nextClosings);
       executeOrQueue({ table: 'daily_closings', operation: 'insert', payload: closingPayload });
       actions.clockOut({ actualCash, notes });
    },
    resetAttendanceLogs: async () => {
      setAttendance([]);
      saveToCache('attendance', []);
      executeOrQueue({
        table: 'attendance',
        operation: 'delete',
        payload: { operator: 'neq' },
        matchColumn: 'id',
        matchValue: 'VOID'
      });
    },
    resetOutletData: async (oid) => { 
       const nextTxs = (transactions || []).filter(t => t.outletId !== oid);
       const nextExps = (expenses || []).filter(e => e.outletId !== oid);
       const nextAtt = (attendance || []).filter(a => a.outletId !== oid);
       const nextCls = (dailyClosings || []).filter(c => c.outletId !== oid);
       const nextProd = (productionRecords || []).filter(p => p.outletId !== oid);
       const nextPur = (purchases || []).filter(p => p.outletId !== oid);
       const nextTrf = (stockTransfers || []).filter(t => t.fromOutletId !== oid && t.toOutletId !== oid);

       setTransactions(nextTxs); saveToCache('transactions', nextTxs);
       setExpenses(nextExps); saveToCache('expenses', nextExps);
       setAttendance(nextAtt); saveToCache('attendance', nextAtt);
       setDailyClosings(nextCls); saveToCache('daily_closings', nextCls);
       setProductionRecords(nextProd); saveToCache('production_records', nextProd);
       setPurchases(nextPur); saveToCache('purchases', nextPur);
       setStockTransfers(nextTrf); saveToCache('stock_transfers', nextTrf);

       executeOrQueue({ table: 'transactions', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'expenses', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'attendance', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'daily_closings', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'production_records', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'purchases', operation: 'delete', matchColumn: 'outletId', matchValue: oid });
       executeOrQueue({ table: 'stock_transfers', operation: 'delete', matchColumn: 'fromOutletId', matchValue: oid });
       executeOrQueue({ table: 'stock_transfers', operation: 'delete', matchColumn: 'toOutletId', matchValue: oid });
    },
    resetGlobalData: async () => { 
      setTransactions([]); saveToCache('transactions', []);
      setExpenses([]); saveToCache('expenses', []);
      setAttendance([]); saveToCache('attendance', []);
      setLeaveRequests([]); saveToCache('leave_requests', []);
      setDailyClosings([]); saveToCache('daily_closings', []);
      setProductionRecords([]); saveToCache('production_records', []);
      setPurchases([]); saveToCache('purchases', []);
      setStockTransfers([]); saveToCache('stock_transfers', []);

      const tables = ['transactions','expenses','attendance','leave_requests','daily_closings','production_records','purchases','stock_transfers'];
      for (const t of tables) {
        executeOrQueue({
          table: t,
          operation: 'delete',
          payload: { operator: 'neq' },
          matchColumn: 'id',
          matchValue: 'VOID'
        });
      }
    },
    exportTableToCSV: (table) => { alert("Exporting " + table); },
    importCSVToTable: async () => { return true; },
    addStaff: async (s) => { 
      const hydrated = hydrateDates(s);
      const next = [...(staff || []), hydrated];
      setStaff(next);
      saveToCache('staff', next);
      executeOrQueue({ table: 'staff', operation: 'insert', payload: s });
    },
    updateStaff: async (s) => { 
      const hydrated = hydrateDates(s);
      const next = (staff || []).map(m => m.id === s.id ? hydrated : m);
      setStaff(next);
      saveToCache('staff', next);
      if (currentUser?.id === s.id) {
         setCurrentUser(hydrated);
         localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(hydrated));
      }
      executeOrQueue({ table: 'staff', operation: 'update', payload: s, matchColumn: 'id', matchValue: s.id });
    },
    deleteStaff: async (id) => {
      const next = (staff || []).filter(m => m.id !== id);
      setStaff(next);
      saveToCache('staff', next);
      executeOrQueue({ table: 'staff', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addProduct: async (p, options) => {
      const normalizedProduct: Product = { ...p };
      if (options?.syncMasterToAllBranches) {
        const syncedSettings: Record<string, { price: number; isAvailable: boolean }> = {};
        outlets.forEach(o => {
          const existing = normalizedProduct.outletSettings?.[o.id];
          syncedSettings[o.id] = {
            price: normalizedProduct.price,
            isAvailable: existing ? existing.isAvailable : normalizedProduct.isAvailable
          };
        });
        normalizedProduct.outletSettings = syncedSettings;
      }

      // Ensure BoM ingredients exist in all active branches for this product (qty: 0 for missing ones)
      const targetOutletIds = outlets
        .filter(o => {
          const s = normalizedProduct.outletSettings?.[o.id];
          return s ? s.isAvailable : normalizedProduct.isAvailable;
        })
        .map(o => o.id);

      const newInventoryItems: InventoryItem[] = [];
      if (!normalizedProduct.isCombo && (normalizedProduct.bom || []).length > 0 && targetOutletIds.length > 0) {
        normalizedProduct.bom.forEach((b, bIdx) => {
          const template = (inventory || []).find(inv => inv.id === b.inventoryItemId);
          if (!template) return;
          const templateNameKey = template.name.trim().toLowerCase();
          targetOutletIds.forEach((oid, oIdx) => {
            const existsInBranch = (inventory || []).some(
              inv => inv.outletId === oid && inv.name.trim().toLowerCase() === templateNameKey
            ) || newInventoryItems.some(
              inv => inv.outletId === oid && inv.name.trim().toLowerCase() === templateNameKey
            );
            if (!existsInBranch) {
              newInventoryItems.push({
                id: `inv-${oid}-${Date.now()}-${bIdx}-${oIdx}-${Math.random().toString(36).slice(2, 6)}`,
                outletId: oid,
                name: template.name,
                unit: template.unit,
                quantity: 0,
                minStock: template.minStock || 0,
                costPerUnit: template.costPerUnit || 0,
                type: template.type,
                isCashierOperated: Boolean(template.isCashierOperated),
                canCashierPurchase: Boolean(template.canCashierPurchase)
              });
            }
          });
        });
      }

      const nextProducts = [...(products || []), normalizedProduct];
      setProducts(nextProducts);
      saveToCache('products', nextProducts);

      if (newInventoryItems.length > 0) {
        const nextInv = [...(inventory || []), ...hydrateDates(newInventoryItems)];
        setInventory(nextInv);
        saveToCache('inventory', nextInv);
        executeOrQueue({ table: 'inventory', operation: 'upsert', payload: newInventoryItems });
      }

      executeOrQueue({ table: 'products', operation: 'upsert', payload: normalizedProduct });
    },
    updateProduct: async (p, options) => {
      const updatedProduct: Product = { ...p };
      if (options?.syncMasterToAllBranches) {
        const syncedSettings: Record<string, { price: number; isAvailable: boolean }> = {
          ...(updatedProduct.outletSettings || {})
        };
        outlets.forEach(o => {
          const prev = syncedSettings[o.id];
          syncedSettings[o.id] = {
            price: updatedProduct.price,
            isAvailable: prev ? prev.isAvailable : updatedProduct.isAvailable
          };
        });
        updatedProduct.outletSettings = syncedSettings;
      }

      const activeBranchIds = outlets
        .filter(o => updatedProduct.outletSettings?.[o.id]?.isAvailable === true)
        .map(o => o.id);
      const checkOutletIds = Array.from(new Set([...(options?.newlyEnabledOutletIds || []), ...activeBranchIds]));

      const newInventoryItems: InventoryItem[] = [];
      if (!updatedProduct.isCombo && (updatedProduct.bom || []).length > 0 && checkOutletIds.length > 0) {
        updatedProduct.bom.forEach((b) => {
          const template = (inventory || []).find(inv => inv.id === b.inventoryItemId);
          if (!template) return;
          const templateNameKey = template.name.trim().toLowerCase();
          checkOutletIds.forEach((oid) => {
            const existsInBranch = (inventory || []).some(
              inv => inv.outletId === oid && inv.name.trim().toLowerCase() === templateNameKey
            ) || newInventoryItems.some(
              inv => inv.outletId === oid && inv.name.trim().toLowerCase() === templateNameKey
            );
            if (!existsInBranch) {
              newInventoryItems.push({
                id: `inv-${oid}-${generateUUID()}`,
                outletId: oid,
                name: template.name,
                unit: template.unit,
                quantity: 0,
                minStock: template.minStock || 0,
                costPerUnit: template.costPerUnit || 0,
                type: template.type,
                isCashierOperated: Boolean(template.isCashierOperated),
                canCashierPurchase: Boolean(template.canCashierPurchase)
              });
            }
          });
        });
      }

      const nextProducts = (products || []).map(m => m.id === updatedProduct.id ? updatedProduct : m);
      setProducts(nextProducts);
      saveToCache('products', nextProducts);

      if (newInventoryItems.length > 0) {
        const nextInv = [...(inventory || []), ...hydrateDates(newInventoryItems)];
        setInventory(nextInv);
        saveToCache('inventory', nextInv);
        executeOrQueue({ table: 'inventory', operation: 'upsert', payload: newInventoryItems });
      }

      executeOrQueue({ table: 'products', operation: 'upsert', payload: updatedProduct });
    },
    deleteProduct: async (id) => {
      const next = (products || []).filter(m => m.id !== id);
      setProducts(next);
      saveToCache('products', next);
      executeOrQueue({ table: 'products', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addInventoryItem: async (i, oids = []) => {
      const targetOutlets = oids.length > 0 ? oids : [selectedOutletId];
      const payloads: InventoryItem[] = [];
      targetOutlets.forEach((oid, idx) => {
        const alreadyExists = (inventory || []).some(
          inv => inv.outletId === oid && inv.name.trim().toLowerCase() === (i.name || '').trim().toLowerCase()
        );
        if (!alreadyExists) {
          payloads.push({
            ...i,
            id: `inv-${oid}-${generateUUID()}`,
            outletId: oid,
            quantity: idx === 0 || oid === selectedOutletId ? (i.quantity || 0) : 0
          });
        }
      });
      if (payloads.length === 0) return;
      const next = [...(inventory || []), ...hydrateDates(payloads)];
      setInventory(next);
      saveToCache('inventory', next);
      executeOrQueue({ table: 'inventory', operation: 'upsert', payload: payloads });
    },
    updateInventoryItem: async (i, options) => {
      const matchName = (options?.originalName || i.name).trim().toLowerCase();
      const newNameKey = i.name.trim().toLowerCase();
      const touchedItems: InventoryItem[] = [];

      let next = (inventory || []).map(m => {
        if (m.id === i.id) {
          touchedItems.push(i);
          return i;
        }
        if (
          options?.syncToAllBranches &&
          (m.name.trim().toLowerCase() === matchName || m.name.trim().toLowerCase() === newNameKey)
        ) {
          const syncedItem: InventoryItem = {
            ...m,
            name: i.name,
            unit: i.unit,
            minStock: i.minStock,
            costPerUnit: i.costPerUnit,
            type: i.type,
            isCashierOperated: Boolean(i.isCashierOperated),
            canCashierPurchase: Boolean(i.canCashierPurchase)
          };
          touchedItems.push(syncedItem);
          return syncedItem;
        }
        return m;
      });

      const additionalIds = options?.additionalOutletIds || [];
      additionalIds.forEach((oid) => {
        if (oid === i.outletId) return;
        const alreadyExists = next.some(
          m => m.outletId === oid && (m.name.trim().toLowerCase() === newNameKey || m.name.trim().toLowerCase() === matchName)
        );
        if (!alreadyExists) {
          const clonedRow: InventoryItem = {
            id: `inv-${oid}-${generateUUID()}`,
            outletId: oid,
            name: i.name,
            unit: i.unit,
            quantity: 0,
            minStock: i.minStock || 0,
            costPerUnit: i.costPerUnit || 0,
            type: i.type,
            isCashierOperated: Boolean(i.isCashierOperated),
            canCashierPurchase: Boolean(i.canCashierPurchase)
          };
          next = [...next, clonedRow];
          touchedItems.push(clonedRow);
        }
      });

      setInventory(next);
      saveToCache('inventory', next);
      executeOrQueue({ table: 'inventory', operation: 'upsert', payload: touchedItems });
    },
    deleteInventoryItem: async (id) => {
      const next = (inventory || []).filter(m => m.id !== id);
      setInventory(next);
      saveToCache('inventory', next);
      executeOrQueue({ table: 'inventory', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addExpense: async (e) => { 
      const payload = { ...e, id: `exp-${generateUUID()}`, timestamp: new Date().toISOString(), staffId: currentUser?.id, staffName: currentUser?.name, outletId: selectedOutletId }; 
      const next = [hydrateDates(payload), ...(expenses || [])];
      setExpenses(next);
      saveToCache('expenses', next);
      executeOrQueue({ table: 'expenses', operation: 'insert', payload });
    },
    updateExpense: async (id, d) => {
      const next = (expenses || []).map(e => e.id === id ? { ...e, ...hydrateDates(d) } : e);
      setExpenses(next);
      saveToCache('expenses', next);
      executeOrQueue({ table: 'expenses', operation: 'update', payload: d, matchColumn: 'id', matchValue: id });
    },
    deleteExpense: async (id) => {
      const next = (expenses || []).filter(e => e.id !== id);
      setExpenses(next);
      saveToCache('expenses', next);
      executeOrQueue({ table: 'expenses', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addExpenseType: async (n) => {
      const payload = { id: `et-${generateUUID()}`, name: n };
      const next = [...(expenseTypes || []), payload];
      setExpenseTypes(next);
      saveToCache('expense_types', next);
      executeOrQueue({ table: 'expense_types', operation: 'insert', payload });
    },
    updateExpenseType: async (id, n) => {
      const next = (expenseTypes || []).map(t => t.id === id ? { ...t, name: n } : t);
      setExpenseTypes(next);
      saveToCache('expense_types', next);
      executeOrQueue({ table: 'expense_types', operation: 'update', payload: { name: n }, matchColumn: 'id', matchValue: id });
    },
    deleteExpenseType: async (id) => {
      const next = (expenseTypes || []).filter(t => t.id !== id);
      setExpenseTypes(next);
      saveToCache('expense_types', next);
      executeOrQueue({ table: 'expense_types', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addCategory: async (n) => {
      const payload = { id: `cat-${generateUUID()}`, name: n, sortOrder: categories.length };
      const next = [...(categories || []), payload];
      setCategories(next);
      saveToCache('categories', next);
      executeOrQueue({ table: 'categories', operation: 'insert', payload });
    },
    updateCategory: async (id, n) => {
      const next = (categories || []).map(c => c.id === id ? { ...c, name: n } : c);
      setCategories(next);
      saveToCache('categories', next);
      executeOrQueue({ table: 'categories', operation: 'update', payload: { name: n }, matchColumn: 'id', matchValue: id });
    },
    deleteCategory: async (id) => {
      const next = (categories || []).filter(c => c.id !== id);
      setCategories(next);
      saveToCache('categories', next);
      executeOrQueue({ table: 'categories', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    reorderCategories: async (newList) => {
      setCategories(newList);
      saveToCache('categories', newList);
      const updates = newList.map((c, idx) => ({ id: c.id, name: c.name, sortOrder: idx }));
      executeOrQueue({ table: 'categories', operation: 'upsert', payload: updates });
    },
    addPurchase: async (p) => { 
      if (!currentUser) return; 
      const item = inventory.find(inv => inv.id === p.inventoryItemId); 
      if (!item) return; 
      const newQty = (item.quantity || 0) + p.quantity; 
      const newCostPerUnit = p.quantity > 0 ? Number((p.unitPrice / p.quantity).toFixed(4)) : (item.costPerUnit || 0);
      const now = new Date();
      const purchaseRecord: Purchase = { 
        id: `pur-${generateUUID()}`, 
        outletId: selectedOutletId, 
        inventoryItemId: p.inventoryItemId,
        itemName: item.name, 
        quantity: p.quantity,
        unitPrice: newCostPerUnit,
        totalPrice: p.unitPrice, 
        staffId: currentUser.id, 
        staffName: currentUser.name, 
        timestamp: now,
        ...(p.requestId ? { requestId: p.requestId } : {})
      };
      
      const nextInventory = inventory.map(inv => 
        inv.id === item.id ? { ...inv, quantity: newQty, costPerUnit: newCostPerUnit } : inv
      );
      const nextPurchases = [purchaseRecord, ...(purchases || [])];
      setInventory(nextInventory); saveToCache('inventory', nextInventory);
      setPurchases(nextPurchases); saveToCache('purchases', nextPurchases);

      executeOrQueue({ table: 'purchases', operation: 'insert', payload: { ...purchaseRecord, timestamp: now.toISOString() } });
      executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: newQty, costPerUnit: newCostPerUnit }, matchColumn: 'id', matchValue: item.id });
    },
    processProduction: async (d) => { 
      if (!currentUser) return; 
      const now = new Date();
      const recordPayload = { ...d, id: `PROD-${generateUUID()}`, timestamp: now.toISOString(), staffId: currentUser.id, staffName: currentUser.name, outletId: selectedOutletId }; 
      const resultTemplate = inventory.find(i => i.id === d.resultItemId);
      const localResult = inventory.find(i => i.name === resultTemplate?.name && i.outletId === selectedOutletId);
      if (!localResult) throw new Error("WIP item not found in branch.");
      const componentUpdates = d.components.map(c => {
         const compTemplate = inventory.find(i => i.id === c.inventoryItemId);
         const target = inventory.find(i => i.name === compTemplate?.name && i.outletId === selectedOutletId);
         return { targetId: target?.id, newQty: (target?.quantity || 0) - c.quantity };
      }).filter((upd): upd is { targetId: string; newQty: number } => Boolean(upd.targetId));

      const resultNewQty = (localResult.quantity || 0) + d.resultQuantity;
      const nextInventory = inventory.map(item => { 
          if (item.id === localResult.id) return { ...item, quantity: resultNewQty }; 
          const up = componentUpdates.find(upd => upd.targetId === item.id);
          if (up) return { ...item, quantity: up.newQty }; 
          return item; 
      });
      const nextProd = [hydrateDates(recordPayload), ...(productionRecords || [])];
      setInventory(nextInventory); saveToCache('inventory', nextInventory);
      setProductionRecords(nextProd); saveToCache('production_records', nextProd);

      executeOrQueue({ table: 'production_records', operation: 'insert', payload: recordPayload });
      for (const upd of componentUpdates) {
        executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: upd.newQty }, matchColumn: 'id', matchValue: upd.targetId });
      }
      executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: resultNewQty }, matchColumn: 'id', matchValue: localResult.id });
    },
    transferStock: async (from, to, itemName, qty) => { 
      if (!currentUser) return;
      const fromItem = inventory.find(i => i.outletId === from && i.name === itemName);
      if (!fromItem) return alert("Item not found in sender branch!");
      if (fromItem.quantity < qty) return alert("Insufficient stock!");
      const transferId = `trf-${generateUUID()}`;
      const payload: StockTransfer = { id: transferId, fromOutletId: from, fromOutletName: outlets.find(o=>o.id===from)?.name || '', toOutletId: to, toOutletName: outlets.find(o=>o.id===to)?.name || '', itemName, quantity: qty, unit: fromItem.unit, status: 'PENDING', timestamp: new Date(), staffId: currentUser.id, staffName: currentUser.name };
      const newFromQty = fromItem.quantity - qty;

      const nextInventory = inventory.map(i => i.id === fromItem.id ? { ...i, quantity: newFromQty } : i);
      const nextTransfers = [payload, ...(stockTransfers || [])];
      setInventory(nextInventory); saveToCache('inventory', nextInventory);
      setStockTransfers(nextTransfers); saveToCache('stock_transfers', nextTransfers);

      executeOrQueue({ table: 'stock_transfers', operation: 'insert', payload: { ...payload, timestamp: payload.timestamp.toISOString() } });
      executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: newFromQty }, matchColumn: 'id', matchValue: fromItem.id });
    },
    respondToTransfer: async (transferId, status) => {
      if (!currentUser) return;
      const trf = stockTransfers.find(t => t.id === transferId);
      if (!trf || trf.status !== 'PENDING') return;
      const senderOutletItem = inventory.find(i => i.outletId === trf.fromOutletId && i.name === trf.itemName);
      const receiverOutletItem = inventory.find(i => i.outletId === trf.toOutletId && i.name === trf.itemName);

      let nextInventory = inventory;
      if (status === 'ACCEPTED') {
         if (!receiverOutletItem) return alert("Item not found in your branch. Contact Owner.");
         const newQty = (receiverOutletItem.quantity || 0) + trf.quantity;
         nextInventory = inventory.map(i => i.id === receiverOutletItem.id ? { ...i, quantity: newQty } : i);
         setInventory(nextInventory); saveToCache('inventory', nextInventory);
         const nextTransfers = stockTransfers.map(t => t.id === transferId ? { ...t, status } : t);
         setStockTransfers(nextTransfers); saveToCache('stock_transfers', nextTransfers);

         executeOrQueue({ table: 'stock_transfers', operation: 'update', payload: { status: 'ACCEPTED' }, matchColumn: 'id', matchValue: transferId });
         executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: newQty }, matchColumn: 'id', matchValue: receiverOutletItem.id });
      } else {
         if (senderOutletItem) {
            const newQty = (senderOutletItem.quantity || 0) + trf.quantity;
            nextInventory = inventory.map(i => i.id === senderOutletItem.id ? { ...i, quantity: newQty } : i);
            setInventory(nextInventory); saveToCache('inventory', nextInventory);
            const nextTransfers = stockTransfers.map(t => t.id === transferId ? { ...t, status } : t);
            setStockTransfers(nextTransfers); saveToCache('stock_transfers', nextTransfers);

            executeOrQueue({ table: 'stock_transfers', operation: 'update', payload: { status: 'REJECTED' }, matchColumn: 'id', matchValue: transferId });
            executeOrQueue({ table: 'inventory', operation: 'update', payload: { quantity: newQty }, matchColumn: 'id', matchValue: senderOutletItem.id });
         } else {
            const nextTransfers = stockTransfers.map(t => t.id === transferId ? { ...t, status } : t);
            setStockTransfers(nextTransfers); saveToCache('stock_transfers', nextTransfers);
            executeOrQueue({ table: 'stock_transfers', operation: 'update', payload: { status: 'REJECTED' }, matchColumn: 'id', matchValue: transferId });
         }
      }
    },
    addWIPRecipe: async (recipe) => {
      const payload = { ...recipe, id: `wip-${generateUUID()}` };
      const next = [...(wipRecipes || []), hydrateDates(payload)];
      setWipRecipes(next); saveToCache('wip_recipes', next);
      executeOrQueue({ table: 'wip_recipes', operation: 'insert', payload });
    },
    updateWIPRecipe: async (recipe) => {
      const next = (wipRecipes || []).map(r => r.id === recipe.id ? hydrateDates(recipe) : r);
      setWipRecipes(next); saveToCache('wip_recipes', next);
      executeOrQueue({ table: 'wip_recipes', operation: 'update', payload: recipe, matchColumn: 'id', matchValue: recipe.id });
    },
    deleteWIPRecipe: async (id) => {
      const next = (wipRecipes || []).filter(r => r.id !== id);
      setWipRecipes(next); saveToCache('wip_recipes', next);
      executeOrQueue({ table: 'wip_recipes', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addCustomer: async (c) => {
      const payload = { ...c, id: `c-${generateUUID()}`, points: 0, registeredAt: new Date().toISOString(), registeredByStaffId: currentUser?.id, registeredByStaffName: currentUser?.name, registeredAtOutletId: selectedOutletId };
      const next = [...(customers || []), hydrateDates(payload)];
      setCustomers(next); saveToCache('customers', next);
      executeOrQueue({ table: 'customers', operation: 'insert', payload });
    },
    updateCustomer: async (c) => {
      const next = (customers || []).map(cust => cust.id === c.id ? hydrateDates(c) : cust);
      setCustomers(next); saveToCache('customers', next);
      executeOrQueue({ table: 'customers', operation: 'update', payload: c, matchColumn: 'id', matchValue: c.id });
    },
    deleteCustomer: async (id) => {
      const next = (customers || []).filter(c => c.id !== id);
      setCustomers(next); saveToCache('customers', next);
      executeOrQueue({ table: 'customers', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addOutlet: async (o) => {
      const next = [...(outlets || []), hydrateDates(o)];
      setOutlets(next); saveToCache('outlets', next);
      executeOrQueue({ table: 'outlets', operation: 'insert', payload: o });
    },
    updateOutlet: async (o) => {
      const next = (outlets || []).map(out => out.id === o.id ? hydrateDates(o) : out);
      setOutlets(next); saveToCache('outlets', next);
      executeOrQueue({ table: 'outlets', operation: 'update', payload: o, matchColumn: 'id', matchValue: o.id });
    },
    deleteOutlet: async (id) => {
      const next = (outlets || []).filter(o => o.id !== id);
      setOutlets(next); saveToCache('outlets', next);
      executeOrQueue({ table: 'outlets', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addMembershipTier: async (t) => {
      const payload = { ...t, id: `t-${generateUUID()}` };
      const next = [...(membershipTiers || []), payload];
      setMembershipTiers(next); saveToCache('membership_tiers', next);
      executeOrQueue({ table: 'membership_tiers', operation: 'insert', payload });
    },
    updateMembershipTier: async (t) => {
      const next = (membershipTiers || []).map(tier => tier.id === t.id ? t : tier);
      setMembershipTiers(next); saveToCache('membership_tiers', next);
      executeOrQueue({ table: 'membership_tiers', operation: 'update', payload: t, matchColumn: 'id', matchValue: t.id });
    },
    deleteMembershipTier: async (id) => {
      const next = (membershipTiers || []).filter(t => t.id !== id);
      setMembershipTiers(next); saveToCache('membership_tiers', next);
      executeOrQueue({ table: 'membership_tiers', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    addBulkDiscount: async (r) => {
      const payload = { ...r, id: `r-${generateUUID()}` };
      const next = [...(bulkDiscounts || []), payload];
      setBulkDiscounts(next); saveToCache('bulk_discounts', next);
      executeOrQueue({ table: 'bulk_discounts', operation: 'insert', payload });
    },
    updateBulkDiscount: async (r) => {
      const next = (bulkDiscounts || []).map(rule => rule.id === r.id ? r : rule);
      setBulkDiscounts(next); saveToCache('bulk_discounts', next);
      executeOrQueue({ table: 'bulk_discounts', operation: 'update', payload: r, matchColumn: 'id', matchValue: r.id });
    },
    deleteBulkDiscount: async (id) => {
      const next = (bulkDiscounts || []).filter(r => r.id !== id);
      setBulkDiscounts(next); saveToCache('bulk_discounts', next);
      executeOrQueue({ table: 'bulk_discounts', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    saveSimulation: async (s) => {
      const others = (simulations || []).filter(item => item.id !== s.id);
      const next = [...others, hydrateDates(s)];
      setSimulations(next); saveToCache('simulations', next);
      executeOrQueue({ table: 'simulations', operation: 'upsert', payload: s });
    },
    deleteSimulation: async (id) => {
      const next = (simulations || []).filter(s => s.id !== id);
      setSimulations(next); saveToCache('simulations', next);
      executeOrQueue({ table: 'simulations', operation: 'delete', matchColumn: 'id', matchValue: id });
    },
    updateLoyaltyConfig: async (c) => {
      setLoyaltyConfig(c); saveToCache('loyalty_config', c);
      executeOrQueue({ table: 'loyalty_config', operation: 'upsert', payload: { ...c, id: 'global' } });
    },
    updateBrandConfig: async (c) => {
      setBrandConfig(c); saveToCache('brand_config', c);
      executeOrQueue({ table: 'brand_config', operation: 'upsert', payload: { ...c, id: 'global' } });
    },
    voidTransaction: async (txId) => {
      const next = (transactions || []).map(tx => tx.id === txId ? { ...tx, status: OrderStatus.VOIDED } : tx);
      setTransactions(next); saveToCache('transactions', next);
      executeOrQueue({ table: 'transactions', operation: 'update', payload: { status: OrderStatus.VOIDED }, matchColumn: 'id', matchValue: txId });
    },
    cloneOutletSetup: async (fromOutletId, toOutletId) => {
      if (!fromOutletId || !toOutletId) {
        return { success: false, message: 'Pilih cabang sumber dan cabang tujuan terlebih dahulu.' };
      }
      if (fromOutletId === toOutletId) {
        return { success: false, message: 'Cabang sumber dan tujuan tidak boleh sama.' };
      }
        const now = Date.now();

        // 1. Clone Inventory Items (match by name so existing items in target branch are never duplicated or wiped)
        const sourceInv = (inventory || []).filter(i => i.outletId === fromOutletId);
        const existingTargetInvNames = new Set(
          (inventory || [])
            .filter(i => i.outletId === toOutletId)
            .map(i => i.name.trim().toLowerCase())
        );

        const clonedInvItems: InventoryItem[] = [];
        sourceInv.forEach((src, idx) => {
          const nameKey = src.name.trim().toLowerCase();
          if (!existingTargetInvNames.has(nameKey)) {
            existingTargetInvNames.add(nameKey);
            clonedInvItems.push({
              id: `inv-${toOutletId}-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
              outletId: toOutletId,
              name: src.name,
              unit: src.unit,
              quantity: 0,
              minStock: src.minStock || 0,
              costPerUnit: src.costPerUnit || 0,
              type: src.type,
              isCashierOperated: Boolean(src.isCashierOperated),
              canCashierPurchase: Boolean(src.canCashierPurchase)
            });
          }
        });

        // 2. Ensure Categories referenced by source products exist without duplicate names
        const existingCatNames = new Set((categories || []).map(c => c.name.trim().toLowerCase()));
        const existingCatIds = new Set((categories || []).map(c => c.id));
        const ensuredCategories: Category[] = [];
        (products || []).forEach((p, idx) => {
          if (p.categoryId && !existingCatIds.has(p.categoryId)) {
            const fallbackName = `Kategori ${idx + 1}`;
            if (!existingCatNames.has(fallbackName.toLowerCase())) {
              existingCatIds.add(p.categoryId);
              existingCatNames.add(fallbackName.toLowerCase());
              ensuredCategories.push({
                id: p.categoryId,
                name: fallbackName,
                sortOrder: (categories || []).length + ensuredCategories.length
              });
            }
          }
        });

        // 3. Clone / Enable Products (Menu + BoM) for toOutletId, matching by name to prevent duplicates
        const activeTargetProductNames = new Set(
          (products || [])
            .filter(p => p.outletSettings?.[toOutletId]?.isAvailable === true)
            .map(p => p.name.trim().toLowerCase())
        );

        const updatedProducts: Product[] = [];
        const nextProducts = (products || []).map(p => {
          const srcSetting = p.outletSettings?.[fromOutletId];
          const isActiveInSource = srcSetting ? srcSetting.isAvailable : p.isAvailable;
          if (!isActiveInSource) return p;

          const nameKey = p.name.trim().toLowerCase();
          const alreadyConfiguredInTarget = p.outletSettings?.[toOutletId]?.isAvailable === true;
          if (alreadyConfiguredInTarget || activeTargetProductNames.has(nameKey)) {
            return p;
          }

          activeTargetProductNames.add(nameKey);
          const sourcePrice = srcSetting?.price ?? p.price ?? 0;
          const updated: Product = {
            ...p,
            outletSettings: {
              ...(p.outletSettings || {}),
              [toOutletId]: {
                price: sourcePrice,
                isAvailable: true
              }
            }
          };
          updatedProducts.push(updated);
          return updated;
        });

        // Also ensure any BoM inventory items used by cloned products exist in target outlet (with qty: 0)
        updatedProducts.forEach((prod, pIdx) => {
          if (prod.isCombo) return;
          (prod.bom || []).forEach((b, bIdx) => {
            const template = (inventory || []).find(inv => inv.id === b.inventoryItemId);
            if (!template) return;
            const nameKey = template.name.trim().toLowerCase();
            if (!existingTargetInvNames.has(nameKey)) {
              existingTargetInvNames.add(nameKey);
              clonedInvItems.push({
                id: `inv-${toOutletId}-${now}-bom-${pIdx}-${bIdx}-${Math.random().toString(36).slice(2, 6)}`,
                outletId: toOutletId,
                name: template.name,
                unit: template.unit,
                quantity: 0,
                minStock: template.minStock || 0,
                costPerUnit: template.costPerUnit || 0,
                type: template.type,
                isCashierOperated: Boolean(template.isCashierOperated),
                canCashierPurchase: Boolean(template.canCashierPurchase)
              });
            }
          });
        });

        // 4. Clone WIP Recipes assigned to fromOutletId -> assign to toOutletId (deduplicate by name)
        const existingTargetWipNames = new Set(
          (wipRecipes || [])
            .filter(r => (r.assignedOutletIds || []).includes(toOutletId))
            .map(r => r.name.trim().toLowerCase())
        );

        const updatedWipRecipes: WIPRecipe[] = [];
        const nextWipRecipes = (wipRecipes || []).map(r => {
          const isInSource = (r.assignedOutletIds || []).includes(fromOutletId);
          if (!isInSource) return r;

          const nameKey = r.name.trim().toLowerCase();
          if (existingTargetWipNames.has(nameKey)) return r;

          existingTargetWipNames.add(nameKey);
          const updatedRecipe: WIPRecipe = {
            ...r,
            assignedOutletIds: Array.from(new Set([...(r.assignedOutletIds || []), toOutletId]))
          };
          updatedWipRecipes.push(updatedRecipe);
          return updatedRecipe;
        });

        // Ensure WIP recipe result & component inventory items also exist in target outlet (qty: 0)
        updatedWipRecipes.forEach((recipe, rIdx) => {
          const refIds = [recipe.resultItemId, ...(recipe.components || []).map(c => c.inventoryItemId)];
          refIds.forEach((refId, cIdx) => {
            const template = (inventory || []).find(inv => inv.id === refId);
            if (!template) return;
            const nameKey = template.name.trim().toLowerCase();
            if (!existingTargetInvNames.has(nameKey)) {
              existingTargetInvNames.add(nameKey);
              clonedInvItems.push({
                id: `inv-${toOutletId}-${now}-wip-${rIdx}-${cIdx}-${Math.random().toString(36).slice(2, 6)}`,
                outletId: toOutletId,
                name: template.name,
                unit: template.unit,
                quantity: 0,
                minStock: template.minStock || 0,
                costPerUnit: template.costPerUnit || 0,
                type: template.type,
                isCashierOperated: Boolean(template.isCashierOperated),
                canCashierPurchase: Boolean(template.canCashierPurchase)
              });
            }
          });
        });

        // 5. Expense Types (global table — ensure deduplicated & synced cleanly)
        const seenExpNames = new Set<string>();
        const uniqueExpenseTypes = (expenseTypes || []).filter(et => {
          const key = et.name.trim().toLowerCase();
          if (seenExpNames.has(key)) return false;
          seenExpNames.add(key);
          return true;
        });

        // Update local states & localStorage cache FIRST (Offline-First)
        if (clonedInvItems.length > 0) {
          const nextInventory = [...(inventory || []), ...hydrateDates(clonedInvItems)];
          setInventory(nextInventory);
          saveToCache('inventory', nextInventory);
        }
        if (ensuredCategories.length > 0) {
          const nextCategories = [...(categories || []), ...ensuredCategories];
          setCategories(nextCategories);
          saveToCache('categories', nextCategories);
        }
        if (updatedProducts.length > 0) {
          setProducts(nextProducts);
          saveToCache('products', nextProducts);
        }
        if (updatedWipRecipes.length > 0) {
          setWipRecipes(nextWipRecipes);
          saveToCache('wip_recipes', nextWipRecipes);
        }

        // Queue safe upserts to Supabase via foodos_sync_queue (instant local-first)
        if (ensuredCategories.length > 0) {
          executeOrQueue({ table: 'categories', operation: 'upsert', payload: ensuredCategories });
        }
        if (clonedInvItems.length > 0) {
          executeOrQueue({ table: 'inventory', operation: 'upsert', payload: clonedInvItems });
        }
        if (updatedProducts.length > 0) {
          executeOrQueue({ table: 'products', operation: 'upsert', payload: updatedProducts });
        }
        if (updatedWipRecipes.length > 0) {
          executeOrQueue({ table: 'wip_recipes', operation: 'upsert', payload: updatedWipRecipes });
        }
        if (uniqueExpenseTypes.length > 0) {
          executeOrQueue({ table: 'expense_types', operation: 'upsert', payload: uniqueExpenseTypes });
        }

        const counts = {
          inventory: clonedInvItems.length,
          products: updatedProducts.length,
          wipRecipes: updatedWipRecipes.length,
          categories: (categories || []).length + ensuredCategories.length,
          expenseTypes: uniqueExpenseTypes.length
        };

        const fromName = outlets.find(o => o.id === fromOutletId)?.name || fromOutletId;
        const toName = outlets.find(o => o.id === toOutletId)?.name || toOutletId;

        return {
          success: true,
          message: `Sinkronisasi ${fromName} → ${toName} selesai: ${counts.inventory} bahan baku, ${counts.products} menu, ${counts.wipRecipes} resep WIP disalin.`,
          counts
        };
    },
    selectCustomer: setSelectedCustomerId,
    setConnectedPrinter
  };

  const filteredTransactions = selectedOutletId === 'all' ? (transactions || []) : (transactions || []).filter(tx => tx.outletId === selectedOutletId);
  const pendingSyncCount = syncQueue.filter(q => q.status === 'pending' || q.status === 'syncing').length;
  const failedSyncCount = syncQueue.filter(q => q.status === 'failed').length;

  return (
    <AppContext.Provider value={{ ...actions, products, categories, inventory, stockTransfers, stockRequests, productionRecords, wipRecipes, transactions, filteredTransactions, outlets, currentUser, isAuthenticated, loginTime, cart, staff, attendance, leaveRequests, selectedOutletId, customers, selectedCustomerId, expenses, expenseTypes, dailyClosings, purchases, connectedPrinter, membershipTiers, bulkDiscounts, simulations, loyaltyConfig, brandConfig, isSaving, isBackgroundSyncing, isCloudConnected, isInitialLoading, cloudError, cloudConfig, isOnline, pendingSyncCount, failedSyncCount, syncQueue, lastSyncedAt }}>
      {isInitialLoading ? (
        <div className="h-screen w-screen flex flex-col items-center justify-center bg-[#0f172a] text-white">
           <div className="w-16 h-16 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mb-6" style={{ borderColor: brandConfig.primaryColor, borderTopColor: 'transparent' }}></div>
           <p className="text-[10px] font-black uppercase tracking-[0.4em] animate-pulse">Initializing {brandConfig.name} Cloud...</p>
        </div>
      ) : children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within AppProvider');
  return context;
};
