import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  onSnapshotsInSync,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  DEFAULT_CATEGORIES,
  OTHER_CATEGORY_ID,
  STORAGE_KEY,
  createEmptyState,
  createSampleData,
} from "../constants/defaults";
import {
  OperationType,
  db,
  handleFirestoreError,
  isPermissionDeniedError,
} from "../firebase";
import type {
  BudgetMap,
  CashHolding,
  Category,
  Expense,
  ExtraIncome,
  FinanceDataState,
  FxHolding,
  GoldHolding,
  MonthlyBalanceConfig,
  SavingsHistoryPoint,
  SavingsState,
  SyncStatus,
  ThemeMode,
} from "../types/finance";
import {
  DEFAULT_BALANCE_START_DAY,
  getPeriodRange as getCustomPeriodRange,
  isIsoDateInBalancePeriod,
  normalizeStartDay,
} from "../utils/balancePeriod";
import { calculateSavingsSummary } from "../utils/calculations";
import { toIsoDateString } from "../utils/formatters";
import {
  LOCAL_BACKUP_COPY_KEY,
  LOCAL_MIGRATION_DONE_KEY,
  LOCAL_THEME_KEY,
  type LocalDataSummary,
  buildDeduplicatedMigrationPlan,
  computeInitialLoadFloorIso,
  getDisplayNameForUser,
  inspectLocalDataSummary,
  mergeTimedRecords,
  parseFinanceBackupJson,
} from "../utils/syncHelpers";

const SETTINGS_COLLECTION = "settings";
const SETTINGS_DOC_ID = "shared";
const CATEGORIES_COLLECTION = "categories";
const EXPENSES_COLLECTION = "expenses";
const EXTRA_INCOMES_COLLECTION = "extraIncomes";
const PERIOD_BALANCES_COLLECTION = "periodBalances";
const BUDGETS_COLLECTION = "budgets";
const SAVINGS_ITEMS_COLLECTION = "savingsItems";
const SAVINGS_HISTORY_COLLECTION = "savingsHistory";

function createId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function timestampToIso(value: unknown, fallback?: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  return fallback ?? new Date().toISOString();
}

function loadLocalTheme(): ThemeMode {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(LOCAL_THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
    const legacyRaw = window.localStorage.getItem(STORAGE_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as { theme?: string };
      if (legacy.theme === "dark") return "dark";
    }
  } catch {
    // ignore storage read error
  }
  return "light";
}

function settingsDocRef() {
  return doc(db, SETTINGS_COLLECTION, SETTINGS_DOC_ID);
}

function topCollection(name: string) {
  return collection(db, name);
}

function topDoc(name: string, id: string) {
  return doc(db, name, id);
}

function mapExpenseDoc(id: string, data: Record<string, unknown>): Expense {
  return {
    id: String(data.id ?? id),
    amount: Number(data.amount ?? 0),
    categoryId: String(data.categoryId ?? OTHER_CATEGORY_ID),
    date: String(data.date ?? ""),
    merchant: String(data.merchant ?? ""),
    paymentMethod: (data.paymentMethod ?? "Kredi Kartı") as Expense["paymentMethod"],
    note: typeof data.note === "string" && data.note.length > 0 ? data.note : undefined,
    receiptThumbnail:
      typeof data.receiptThumbnail === "string" && data.receiptThumbnail.length > 0
        ? data.receiptThumbnail
        : undefined,
    createdAt: timestampToIso(data.createdAt),
    createdByUid: typeof data.createdByUid === "string" ? data.createdByUid : undefined,
    createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
    createdByEmail: typeof data.createdByEmail === "string" ? data.createdByEmail : undefined,
    updatedAt: data.updatedAt ? timestampToIso(data.updatedAt) : undefined,
    updatedByUid: typeof data.updatedByUid === "string" ? data.updatedByUid : undefined,
    updatedByName: typeof data.updatedByName === "string" ? data.updatedByName : undefined,
  };
}

function mapExtraIncomeDoc(id: string, data: Record<string, unknown>): ExtraIncome {
  return {
    id: String(data.id ?? id),
    amount: Number(data.amount ?? 0),
    date: String(data.date ?? ""),
    description: String(data.description ?? ""),
    createdAt: timestampToIso(data.createdAt),
    createdByUid: typeof data.createdByUid === "string" ? data.createdByUid : undefined,
    createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
    updatedAt: data.updatedAt ? timestampToIso(data.updatedAt) : undefined,
  };
}

interface HouseholdSettingsCloud {
  balanceStartDay: number;
  useCustomPeriodForMonthlyViews: boolean;
  hasSeenCustomPeriodNotice: boolean;
}

export interface UndoToastState {
  message: string;
  deletedExpense?: Expense;
}

export interface MigrationOfferState {
  summary: LocalDataSummary;
  cloudHasData: boolean;
  localData: Omit<FinanceDataState, "theme">;
}

type PendingOp = (batch: ReturnType<typeof writeBatch>) => void;

async function commitInBatches(ops: PendingOp[]): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      op(batch);
    }
    await batch.commit();
  }
}

export function useFinanceStore(user: User | null) {
  const uid = user?.uid ?? "";
  const userName = getDisplayNameForUser(user?.displayName, user?.email);
  const userEmail = (user?.email ?? "").trim().toLowerCase();

  const [theme, setThemeState] = useState<ThemeMode>(() => loadLocalTheme());
  const [settings, setSettings] = useState<HouseholdSettingsCloud>({
    balanceStartDay: DEFAULT_BALANCE_START_DAY,
    useCustomPeriodForMonthlyViews: true,
    hasSeenCustomPeriodNotice: false,
  });
  const [categories, setCategories] = useState<Category[]>(() =>
    DEFAULT_CATEGORIES.map((c) => ({ ...c }))
  );

  // Active real-time window + on-demand historical slices for quota protection
  const [activeExpenses, setActiveExpenses] = useState<Expense[]>([]);
  const [historicalExpenses, setHistoricalExpenses] = useState<Expense[]>([]);
  const [activeIncomes, setActiveIncomes] = useState<ExtraIncome[]>([]);
  const [historicalIncomes, setHistoricalIncomes] = useState<ExtraIncome[]>([]);

  const [budgets, setBudgets] = useState<BudgetMap>({});
  const [monthlyBalances, setMonthlyBalances] = useState<Record<string, MonthlyBalanceConfig>>({});
  const [goldHoldings, setGoldHoldings] = useState<GoldHolding[]>([]);
  const [fxHoldings, setFxHoldings] = useState<FxHolding[]>([]);
  const [cashHoldings, setCashHoldings] = useState<CashHolding[]>([]);
  const [savingsHistory, setSavingsHistory] = useState<SavingsHistoryPoint[]>([]);

  const [toast, setToast] = useState<UndoToastState | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [activeWriteCount, setActiveWriteCount] = useState(0);
  const [hasPendingSnapshots, setHasPendingSnapshots] = useState(false);

  const activeWindowFloorIso = useMemo(
    () => computeInitialLoadFloorIso(settings.balanceStartDay),
    [settings.balanceStartDay]
  );
  const [loadedFloorIso, setLoadedFloorIso] = useState<string>(() =>
    computeInitialLoadFloorIso(DEFAULT_BALANCE_START_DAY)
  );
  const loadedFloorIsoRef = useRef(loadedFloorIso);
  const [isAllHistoryLoaded, setIsAllHistoryLoaded] = useState(false);
  const isAllHistoryLoadedRef = useRef(false);
  const [isLoadingMoreHistory, setIsLoadingMoreHistory] = useState(false);

  const [cloudIsEmpty, setCloudIsEmpty] = useState(false);
  const [emptyPromptDismissed, setEmptyPromptDismissed] = useState(false);

  const [migrationOffer, setMigrationOffer] = useState<MigrationOfferState | null>(null);
  const [isMigrating, setIsMigrating] = useState(false);
  const migrationCheckedRef = useRef(false);
  const emptyCheckDoneRef = useRef(false);
  const bootstrapStartedRef = useRef(false);

  const expenses = useMemo(
    () => mergeTimedRecords(activeExpenses, historicalExpenses),
    [activeExpenses, historicalExpenses]
  );

  const extraIncomes = useMemo(
    () => mergeTimedRecords(activeIncomes, historicalIncomes),
    [activeIncomes, historicalIncomes]
  );

  useEffect(() => {
    setLoadedFloorIso((prev) => {
      const next = activeWindowFloorIso < prev ? activeWindowFloorIso : prev;
      loadedFloorIsoRef.current = next;
      return next;
    });
  }, [activeWindowFloorIso]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      window.localStorage.setItem(LOCAL_THEME_KEY, theme);
    } catch {
      // ignore storage error
    }
  }, [theme]);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleListenerError = useCallback(
    (err: unknown, opType: OperationType, path: string) => {
      if (isPermissionDeniedError(err)) {
        setPermissionDenied(true);
        setIsInitialLoading(false);
        return;
      }
      handleFirestoreError(err, opType, path);
    },
    []
  );

  const ensureCloudBootstrapped = useCallback(async () => {
    if (!uid || permissionDenied || bootstrapStartedRef.current) return;
    bootstrapStartedRef.current = true;
    try {
      const sRef = settingsDocRef();
      const [sSnap, catsSnap] = await Promise.all([
        getDoc(sRef),
        getDocs(query(topCollection(CATEGORIES_COLLECTION), limit(1))),
      ]);

      const ops: PendingOp[] = [];
      if (!sSnap.exists()) {
        ops.push((batch) =>
          batch.set(sRef, {
            balanceStartDay: DEFAULT_BALANCE_START_DAY,
            useCustomPeriodForMonthlyViews: true,
            hasSeenCustomPeriodNotice: false,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      if (catsSnap.empty) {
        for (const cat of DEFAULT_CATEGORIES) {
          ops.push((batch) =>
            batch.set(topDoc(CATEGORIES_COLLECTION, cat.id), {
              id: cat.id,
              name: cat.name.slice(0, 60),
              color: cat.color,
              icon: cat.icon,
              isDefault: true,
              createdByUid: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
      if (ops.length > 0) {
        await commitInBatches(ops);
      }
    } catch (err) {
      bootstrapStartedRef.current = false;
      if (isPermissionDeniedError(err)) {
        setPermissionDenied(true);
        setIsInitialLoading(false);
        return;
      }
      console.error("Ortak alan ilk kurulum hatası:", err);
      setSyncError("Ortak hesap başlatılırken bir hata oluştu.");
    }
  }, [uid, userName, permissionDenied]);

  // Core listeners (settings, categories, budgets, periodBalances, savingsItems, savingsHistory)
  useEffect(() => {
    if (!uid) {
      setIsInitialLoading(false);
      setPermissionDenied(false);
      return;
    }

    setPermissionDenied(false);
    setIsInitialLoading(true);
    emptyCheckDoneRef.current = false;
    migrationCheckedRef.current = false;
    bootstrapStartedRef.current = false;
    setHistoricalExpenses([]);
    setHistoricalIncomes([]);
    isAllHistoryLoadedRef.current = false;
    setIsAllHistoryLoaded(false);

    void ensureCloudBootstrapped();

    const loaded = new Set<string>();
    const pendingMap = new Map<string, boolean>();
    const markChannel = (key: string, fromPending: boolean) => {
      loaded.add(key);
      pendingMap.set(key, fromPending);
      setHasPendingSnapshots(Array.from(pendingMap.values()).some(Boolean));
      if (loaded.size >= 6) {
        setIsInitialLoading(false);
      }
    };

    const unsubSync = onSnapshotsInSync(db, () => {
      setHasPendingSnapshots(false);
    });

    const unsubSettings = onSnapshot(
      settingsDocRef(),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setSettings({
            balanceStartDay:
              typeof d.balanceStartDay === "number"
                ? normalizeStartDay(d.balanceStartDay)
                : DEFAULT_BALANCE_START_DAY,
            useCustomPeriodForMonthlyViews:
              typeof d.useCustomPeriodForMonthlyViews === "boolean"
                ? d.useCustomPeriodForMonthlyViews
                : true,
            hasSeenCustomPeriodNotice:
              typeof d.hasSeenCustomPeriodNotice === "boolean"
                ? d.hasSeenCustomPeriodNotice
                : false,
          });
        }
        markChannel("settings", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.GET, `${SETTINGS_COLLECTION}/${SETTINGS_DOC_ID}`)
    );

    const unsubCategories = onSnapshot(
      query(topCollection(CATEGORIES_COLLECTION), limit(100)),
      (snap) => {
        if (!snap.empty) {
          const list: Category[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id ?? d.id),
              name: String(data.name ?? "Diğer"),
              color: String(data.color ?? "#64748B"),
              icon: (data.icon ?? "Package") as Category["icon"],
              isDefault: Boolean(data.isDefault),
            };
          });
          if (!list.some((c) => c.id === OTHER_CATEGORY_ID)) {
            list.push({
              id: OTHER_CATEGORY_ID,
              name: "Diğer",
              color: "#64748B",
              icon: "Package",
              isDefault: true,
            });
          }
          const defaultOrder = new Map(DEFAULT_CATEGORIES.map((c, idx) => [c.id, idx]));
          list.sort((a, b) => {
            const oa = defaultOrder.get(a.id);
            const ob = defaultOrder.get(b.id);
            if (oa !== undefined && ob !== undefined) return oa - ob;
            if (oa !== undefined) return -1;
            if (ob !== undefined) return 1;
            return a.name.localeCompare(b.name, "tr-TR");
          });
          setCategories(list);
        }
        markChannel("categories", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.LIST, CATEGORIES_COLLECTION)
    );

    const unsubBalances = onSnapshot(
      query(topCollection(PERIOD_BALANCES_COLLECTION), limit(60)),
      (snap) => {
        const map: Record<string, MonthlyBalanceConfig> = {};
        for (const d of snap.docs) {
          const data = d.data();
          const key = String(data.monthKey ?? d.id);
          map[key] = {
            monthKey: key,
            startingBalance: Number(data.startingBalance ?? 0),
            carryOverFromPrev: Boolean(data.carryOverFromPrev),
            note: typeof data.note === "string" && data.note.length > 0 ? data.note : undefined,
            updatedAt: timestampToIso(data.updatedAt),
            createdByUid: typeof data.createdByUid === "string" ? data.createdByUid : undefined,
            createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
            updatedByUid: typeof data.updatedByUid === "string" ? data.updatedByUid : undefined,
            updatedByName: typeof data.updatedByName === "string" ? data.updatedByName : undefined,
          };
        }
        setMonthlyBalances(map);
        markChannel("periodBalances", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.LIST, PERIOD_BALANCES_COLLECTION)
    );

    const unsubBudgets = onSnapshot(
      query(topCollection(BUDGETS_COLLECTION), limit(100)),
      (snap) => {
        const map: BudgetMap = {};
        for (const d of snap.docs) {
          const data = d.data();
          const val = Number(data.limit ?? 0);
          if (val > 0) {
            map[String(data.categoryId ?? d.id)] = val;
          }
        }
        setBudgets(map);
        markChannel("budgets", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.LIST, BUDGETS_COLLECTION)
    );

    const unsubSavingsItems = onSnapshot(
      query(topCollection(SAVINGS_ITEMS_COLLECTION), limit(200)),
      (snap) => {
        const nextGold: GoldHolding[] = [];
        const nextFx: FxHolding[] = [];
        const nextCash: CashHolding[] = [];

        for (const d of snap.docs) {
          const data = d.data();
          const kind = String(data.kind ?? "");
          const baseMeta = {
            id: String(data.id ?? d.id),
            updatedAt: timestampToIso(data.updatedAt),
            createdByUid: typeof data.createdByUid === "string" ? data.createdByUid : undefined,
            createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
            updatedByUid: typeof data.updatedByUid === "string" ? data.updatedByUid : undefined,
            updatedByName: typeof data.updatedByName === "string" ? data.updatedByName : undefined,
          };

          if (kind === "gold") {
            nextGold.push({
              ...baseMeta,
              type: data.type as GoldHolding["type"],
              amount: Number(data.amount ?? 0),
              unitPriceTry: Number(data.unitPriceTry ?? 0),
            });
          } else if (kind === "fx") {
            nextFx.push({
              ...baseMeta,
              currency: String(data.currency ?? "USD"),
              amount: Number(data.amount ?? 0),
              rateTry: Number(data.rateTry ?? 0),
            });
          } else if (kind === "cash") {
            nextCash.push({
              ...baseMeta,
              label: String(data.label ?? "Nakit"),
              amountTry: Number(data.amountTry ?? 0),
            });
          }
        }

        setGoldHoldings(nextGold);
        setFxHoldings(nextFx);
        setCashHoldings(nextCash);
        markChannel("savingsItems", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.LIST, SAVINGS_ITEMS_COLLECTION)
    );

    const unsubHistory = onSnapshot(
      query(topCollection(SAVINGS_HISTORY_COLLECTION), orderBy("createdAt", "desc"), limit(60)),
      (snap) => {
        const list = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: String(data.id ?? d.id),
              date: String(data.date ?? ""),
              totalTry: Number(data.totalTry ?? 0),
              goldTry: Number(data.goldTry ?? 0),
              fxTry: Number(data.fxTry ?? 0),
              cashTry: Number(data.cashTry ?? 0),
              note: String(data.note ?? ""),
              createdAt: timestampToIso(data.createdAt),
              createdByUid: typeof data.createdByUid === "string" ? data.createdByUid : undefined,
              createdByName: typeof data.createdByName === "string" ? data.createdByName : undefined,
            };
          })
          .reverse();
        setSavingsHistory(list);
        markChannel("savingsHistory", snap.metadata.hasPendingWrites);
      },
      (err) => handleListenerError(err, OperationType.LIST, SAVINGS_HISTORY_COLLECTION)
    );

    return () => {
      unsubSync();
      unsubSettings();
      unsubCategories();
      unsubBalances();
      unsubBudgets();
      unsubSavingsItems();
      unsubHistory();
    };
  }, [uid, ensureCloudBootstrapped, handleListenerError]);

  // Date-bounded real-time listeners for expenses & extraIncomes (active + previous period only)
  const [windowReady, setWindowReady] = useState(false);

  useEffect(() => {
    if (!uid || permissionDenied) {
      setWindowReady(true);
      return;
    }

    setWindowReady(false);
    let expLoaded = false;
    let incLoaded = false;

    const unsubExpenses = onSnapshot(
      query(
        topCollection(EXPENSES_COLLECTION),
        where("date", ">=", activeWindowFloorIso),
        orderBy("date", "desc")
      ),
      (snap) => {
        const list = snap.docs.map((d) => mapExpenseDoc(d.id, d.data()));
        setActiveExpenses(list);
        expLoaded = true;
        if (expLoaded && incLoaded) setWindowReady(true);
      },
      (err) => handleListenerError(err, OperationType.LIST, EXPENSES_COLLECTION)
    );

    const unsubIncomes = onSnapshot(
      query(
        topCollection(EXTRA_INCOMES_COLLECTION),
        where("date", ">=", activeWindowFloorIso),
        orderBy("date", "desc")
      ),
      (snap) => {
        const list = snap.docs.map((d) => mapExtraIncomeDoc(d.id, d.data()));
        setActiveIncomes(list);
        incLoaded = true;
        if (expLoaded && incLoaded) setWindowReady(true);
      },
      (err) => handleListenerError(err, OperationType.LIST, EXTRA_INCOMES_COLLECTION)
    );

    return () => {
      unsubExpenses();
      unsubIncomes();
    };
  }, [uid, permissionDenied, activeWindowFloorIso, handleListenerError]);

  const effectiveInitialLoading = isInitialLoading || !windowReady;

  // On-demand history loader for older date ranges (only reads missing slice once)
  const ensureDateRangeLoaded = useCallback(
    async (targetStartIso: string) => {
      if (!uid || permissionDenied || isAllHistoryLoadedRef.current) return;
      if (!targetStartIso || !/^\d{4}-\d{2}-\d{2}$/.test(targetStartIso)) return;
      const currentFloor = loadedFloorIsoRef.current;
      if (targetStartIso >= currentFloor) return;

      setIsLoadingMoreHistory(true);
      try {
        const [expSnap, incSnap] = await Promise.all([
          getDocs(
            query(
              topCollection(EXPENSES_COLLECTION),
              where("date", ">=", targetStartIso),
              where("date", "<", currentFloor),
              orderBy("date", "desc")
            )
          ),
          getDocs(
            query(
              topCollection(EXTRA_INCOMES_COLLECTION),
              where("date", ">=", targetStartIso),
              where("date", "<", currentFloor),
              orderBy("date", "desc")
            )
          ),
        ]);

        const olderExp = expSnap.docs.map((d) => mapExpenseDoc(d.id, d.data()));
        const olderInc = incSnap.docs.map((d) => mapExtraIncomeDoc(d.id, d.data()));

        if (olderExp.length > 0) {
          setHistoricalExpenses((prev) => mergeTimedRecords(prev, olderExp));
        }
        if (olderInc.length > 0) {
          setHistoricalIncomes((prev) => mergeTimedRecords(prev, olderInc));
        }

        loadedFloorIsoRef.current = targetStartIso;
        setLoadedFloorIso(targetStartIso);
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          setPermissionDenied(true);
        } else {
          console.warn("Geçmiş kayıtlar yüklenirken hata oluştu:", err);
        }
      } finally {
        setIsLoadingMoreHistory(false);
      }
    },
    [uid, permissionDenied]
  );

  const loadAllHistory = useCallback(async (): Promise<{
    allExpenses: Expense[];
    allExtraIncomes: ExtraIncome[];
  }> => {
    if (!uid || permissionDenied || isAllHistoryLoadedRef.current) {
      return {
        allExpenses: mergeTimedRecords(activeExpenses, historicalExpenses),
        allExtraIncomes: mergeTimedRecords(activeIncomes, historicalIncomes),
      };
    }
    setIsLoadingMoreHistory(true);
    try {
      const currentFloor = loadedFloorIsoRef.current;
      const [expSnap, incSnap] = await Promise.all([
        getDocs(
          query(
            topCollection(EXPENSES_COLLECTION),
            where("date", "<", currentFloor),
            orderBy("date", "desc")
          )
        ),
        getDocs(
          query(
            topCollection(EXTRA_INCOMES_COLLECTION),
            where("date", "<", currentFloor),
            orderBy("date", "desc")
          )
        ),
      ]);

      const olderExp = expSnap.docs.map((d) => mapExpenseDoc(d.id, d.data()));
      const olderInc = incSnap.docs.map((d) => mapExtraIncomeDoc(d.id, d.data()));

      const nextHistoricalExp =
        olderExp.length > 0
          ? mergeTimedRecords(historicalExpenses, olderExp)
          : historicalExpenses;
      const nextHistoricalInc =
        olderInc.length > 0
          ? mergeTimedRecords(historicalIncomes, olderInc)
          : historicalIncomes;

      if (olderExp.length > 0) {
        setHistoricalExpenses(nextHistoricalExp);
      }
      if (olderInc.length > 0) {
        setHistoricalIncomes(nextHistoricalInc);
      }

      isAllHistoryLoadedRef.current = true;
      setIsAllHistoryLoaded(true);
      loadedFloorIsoRef.current = "0000-01-01";
      setLoadedFloorIso("0000-01-01");

      return {
        allExpenses: mergeTimedRecords(activeExpenses, nextHistoricalExp),
        allExtraIncomes: mergeTimedRecords(activeIncomes, nextHistoricalInc),
      };
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setPermissionDenied(true);
      } else {
        console.warn("Tüm geçmiş yüklenirken hata oluştu:", err);
      }
      return {
        allExpenses: mergeTimedRecords(activeExpenses, historicalExpenses),
        allExtraIncomes: mergeTimedRecords(activeIncomes, historicalIncomes),
      };
    } finally {
      setIsLoadingMoreHistory(false);
    }
  }, [uid, permissionDenied, activeExpenses, historicalExpenses, activeIncomes, historicalIncomes]);

  const savings: SavingsState = useMemo(
    () => ({
      gold: goldHoldings,
      fx: fxHoldings,
      cash: cashHoldings,
      history: savingsHistory,
    }),
    [goldHoldings, fxHoldings, cashHoldings, savingsHistory]
  );

  const state: FinanceDataState = useMemo(
    () => ({
      version: 3,
      theme,
      balanceStartDay: settings.balanceStartDay,
      useCustomPeriodForMonthlyViews: settings.useCustomPeriodForMonthlyViews,
      hasSeenCustomPeriodNotice: settings.hasSeenCustomPeriodNotice,
      categories,
      expenses,
      budgets,
      monthlyBalances,
      extraIncomes,
      savings,
    }),
    [theme, settings, categories, expenses, budgets, monthlyBalances, extraIncomes, savings]
  );

  // Check if cloud is completely empty & check for legacy localStorage migration
  useEffect(() => {
    if (!uid || permissionDenied || effectiveInitialLoading) return;

    const currentLoadedHasData =
      expenses.length > 0 ||
      extraIncomes.length > 0 ||
      Object.keys(monthlyBalances).length > 0 ||
      goldHoldings.length > 0 ||
      fxHoldings.length > 0 ||
      cashHoldings.length > 0;

    if (currentLoadedHasData) {
      setCloudIsEmpty(false);
    } else if (!emptyCheckDoneRef.current) {
      emptyCheckDoneRef.current = true;
      void (async () => {
        try {
          const [expProbe, incProbe] = await Promise.all([
            getDocs(query(topCollection(EXPENSES_COLLECTION), limit(1))),
            getDocs(query(topCollection(EXTRA_INCOMES_COLLECTION), limit(1))),
          ]);
          const trulyEmpty = expProbe.empty && incProbe.empty;
          setCloudIsEmpty(trulyEmpty);
        } catch (err) {
          if (isPermissionDeniedError(err)) {
            setPermissionDenied(true);
          }
        }
      })();
    }

    if (!migrationCheckedRef.current) {
      migrationCheckedRef.current = true;
      try {
        if (window.localStorage.getItem(LOCAL_MIGRATION_DONE_KEY) === "1") return;
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return;

        const parsed = parseFinanceBackupJson(raw);
        if (!parsed.ok || !parsed.data) return;

        const summary = inspectLocalDataSummary(parsed.data);
        if (!summary.hasMeaningfulData) {
          window.localStorage.setItem(LOCAL_MIGRATION_DONE_KEY, "1");
          return;
        }

        setMigrationOffer({
          summary,
          cloudHasData: currentLoadedHasData,
          localData: parsed.data,
        });
      } catch {
        // ignore localStorage read error
      }
    }
  }, [
    uid,
    permissionDenied,
    effectiveInitialLoading,
    expenses.length,
    extraIncomes.length,
    monthlyBalances,
    goldHoldings.length,
    fxHoldings.length,
    cashHoldings.length,
  ]);

  const syncStatus: SyncStatus = !isOnline
    ? "offline"
    : activeWriteCount > 0 || hasPendingSnapshots || effectiveInitialLoading
    ? "syncing"
    : "synced";

  const runWrite = useCallback(
    async <T,>(
      opType: OperationType,
      path: string,
      fn: () => Promise<T>
    ): Promise<T | undefined> => {
      setActiveWriteCount((c) => c + 1);
      setSyncError(null);
      try {
        return await fn();
      } catch (err) {
        if (isPermissionDeniedError(err)) {
          setPermissionDenied(true);
          return undefined;
        }
        setSyncError("Değişiklik buluta kaydedilirken bir hata oluştu.");
        handleFirestoreError(err, opType, path);
      } finally {
        setActiveWriteCount((c) => Math.max(0, c - 1));
      }
    },
    []
  );

  const setTheme = useCallback((nextTheme: ThemeMode) => {
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === "dark" ? "light" : "dark"));
  }, []);

  const buildExpenseDocPayload = useCallback(
    (
      id: string,
      input: Omit<Expense, "id" | "createdAt">,
      forCreate: boolean
    ): Record<string, unknown> => {
      const safeThumbnail =
        input.receiptThumbnail && input.receiptThumbnail.length <= 60000
          ? input.receiptThumbnail
          : undefined;
      const safeNote = input.note?.trim().slice(0, 300);

      const base: Record<string, unknown> = {
        id,
        amount: Math.round(input.amount * 100) / 100,
        categoryId: input.categoryId,
        date: input.date,
        merchant: input.merchant.trim().slice(0, 120),
        paymentMethod: input.paymentMethod,
        updatedAt: serverTimestamp(),
        updatedByUid: uid,
        updatedByName: userName,
      };

      if (safeNote) {
        base.note = safeNote;
      } else if (!forCreate) {
        base.note = deleteField();
      }

      if (safeThumbnail) {
        base.receiptThumbnail = safeThumbnail;
      } else if (!forCreate) {
        base.receiptThumbnail = deleteField();
      }

      if (forCreate) {
        base.createdAt = serverTimestamp();
        base.createdByUid = uid;
        base.createdByName = input.createdByName || userName;
        base.createdByEmail = userEmail;
      }

      return base;
    },
    [uid, userName, userEmail]
  );

  const addExpense = useCallback(
    (input: Omit<Expense, "id" | "createdAt">) => {
      const id = createId("exp");
      const optimistic: Expense = {
        ...input,
        id,
        merchant: input.merchant.trim().slice(0, 120),
        note: input.note?.trim().slice(0, 300) || undefined,
        createdAt: new Date().toISOString(),
        createdByUid: uid,
        createdByName: userName,
        createdByEmail: userEmail,
      };
      if (input.date < activeWindowFloorIso) {
        setHistoricalExpenses((prev) => mergeTimedRecords(prev, [optimistic]));
      }
      setCloudIsEmpty(false);
      void runWrite(OperationType.CREATE, `${EXPENSES_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await setDoc(topDoc(EXPENSES_COLLECTION, id), buildExpenseDocPayload(id, input, true));
      });
      return optimistic;
    },
    [
      uid,
      userName,
      userEmail,
      activeWindowFloorIso,
      runWrite,
      ensureCloudBootstrapped,
      buildExpenseDocPayload,
    ]
  );

  const addMultipleExpenses = useCallback(
    (inputs: Array<Omit<Expense, "id" | "createdAt">>) => {
      const now = Date.now();
      const created: Expense[] = inputs.map((input, idx) => ({
        ...input,
        id: createId(`exp_${idx}`),
        merchant: input.merchant.trim().slice(0, 120),
        note: input.note?.trim().slice(0, 300) || undefined,
        createdAt: new Date(now + idx).toISOString(),
        createdByUid: uid,
        createdByName: userName,
        createdByEmail: userEmail,
      }));
      const olderCreated = created.filter((e) => e.date < activeWindowFloorIso);
      if (olderCreated.length > 0) {
        setHistoricalExpenses((prev) => mergeTimedRecords(prev, olderCreated));
      }
      setCloudIsEmpty(false);
      void runWrite(OperationType.WRITE, EXPENSES_COLLECTION, async () => {
        await ensureCloudBootstrapped();
        await commitInBatches(
          created.map((item, idx) => (batch) =>
            batch.set(
              topDoc(EXPENSES_COLLECTION, item.id),
              buildExpenseDocPayload(item.id, inputs[idx], true)
            )
          )
        );
      });
      return created;
    },
    [
      uid,
      userName,
      userEmail,
      activeWindowFloorIso,
      runWrite,
      ensureCloudBootstrapped,
      buildExpenseDocPayload,
    ]
  );

  const updateExpense = useCallback(
    (id: string, patch: Partial<Omit<Expense, "id" | "createdAt">>) => {
      const existing = expenses.find((e) => e.id === id);
      if (!existing) return;
      const merged: Omit<Expense, "id" | "createdAt"> = {
        amount: patch.amount ?? existing.amount,
        categoryId: patch.categoryId ?? existing.categoryId,
        date: patch.date ?? existing.date,
        merchant: patch.merchant ?? existing.merchant,
        paymentMethod: patch.paymentMethod ?? existing.paymentMethod,
        note: "note" in patch ? patch.note : existing.note,
        receiptThumbnail:
          "receiptThumbnail" in patch ? patch.receiptThumbnail : existing.receiptThumbnail,
      };
      if (existing.date < activeWindowFloorIso || merged.date < activeWindowFloorIso) {
        setHistoricalExpenses((prev) =>
          prev.map((e) =>
            e.id === id
              ? {
                  ...e,
                  ...merged,
                  updatedAt: new Date().toISOString(),
                  updatedByUid: uid,
                  updatedByName: userName,
                }
              : e
          )
        );
      }
      const payload = buildExpenseDocPayload(id, merged, false);
      delete payload.id;
      void runWrite(OperationType.UPDATE, `${EXPENSES_COLLECTION}/${id}`, async () => {
        await updateDoc(topDoc(EXPENSES_COLLECTION, id), payload);
      });
    },
    [expenses, activeWindowFloorIso, uid, userName, buildExpenseDocPayload, runWrite]
  );

  const deleteExpense = useCallback(
    (id: string) => {
      const target = expenses.find((e) => e.id === id);
      if (!target) return;
      setToast({
        message: `"${target.merchant}" harcaması silindi.`,
        deletedExpense: target,
      });
      if (target.date < activeWindowFloorIso) {
        setHistoricalExpenses((prev) => prev.filter((e) => e.id !== id));
      }
      void runWrite(OperationType.DELETE, `${EXPENSES_COLLECTION}/${id}`, async () => {
        await deleteDoc(topDoc(EXPENSES_COLLECTION, id));
      });
    },
    [expenses, activeWindowFloorIso, runWrite]
  );

  const undoLastDelete = useCallback(() => {
    setToast((current) => {
      if (current?.deletedExpense) {
        const restored = current.deletedExpense;
        if (restored.date < activeWindowFloorIso) {
          setHistoricalExpenses((prev) => mergeTimedRecords(prev, [restored]));
        }
        void runWrite(
          OperationType.CREATE,
          `${EXPENSES_COLLECTION}/${restored.id}`,
          async () => {
            await setDoc(
              topDoc(EXPENSES_COLLECTION, restored.id),
              buildExpenseDocPayload(restored.id, restored, true)
            );
          }
        );
      }
      return null;
    });
  }, [activeWindowFloorIso, runWrite, buildExpenseDocPayload]);

  const dismissToast = useCallback(() => setToast(null), []);
  const dismissSyncError = useCallback(() => setSyncError(null), []);
  const dismissEmptyPrompt = useCallback(() => setEmptyPromptDismissed(true), []);

  const addCategory = useCallback(
    (input: Omit<Category, "id" | "isDefault">) => {
      const id = createId("cat");
      const cat: Category = {
        ...input,
        name: input.name.trim().slice(0, 60),
        id,
        isDefault: false,
      };
      void runWrite(OperationType.CREATE, `${CATEGORIES_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await setDoc(topDoc(CATEGORIES_COLLECTION, id), {
          id,
          name: cat.name,
          color: cat.color,
          icon: cat.icon,
          isDefault: false,
          createdByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      return cat;
    },
    [uid, runWrite, ensureCloudBootstrapped]
  );

  const updateCategory = useCallback(
    (id: string, patch: Partial<Omit<Category, "id">>) => {
      const updatePayload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.name !== undefined) updatePayload.name = patch.name.trim().slice(0, 60);
      if (patch.color !== undefined) updatePayload.color = patch.color;
      if (patch.icon !== undefined) updatePayload.icon = patch.icon;
      void runWrite(OperationType.UPDATE, `${CATEGORIES_COLLECTION}/${id}`, async () => {
        await updateDoc(topDoc(CATEGORIES_COLLECTION, id), updatePayload);
      });
    },
    [runWrite]
  );

  const deleteCategory = useCallback(
    (id: string) => {
      if (id === OTHER_CATEGORY_ID) return;
      const hasBudget = budgets[id] !== undefined;

      void runWrite(OperationType.DELETE, `${CATEGORIES_COLLECTION}/${id}`, async () => {
        // Query Firestore directly so even older historical expenses get reassigned
        const affectedSnap = await getDocs(
          query(topCollection(EXPENSES_COLLECTION), where("categoryId", "==", id))
        );
        const ops: PendingOp[] = [];
        for (const expDoc of affectedSnap.docs) {
          ops.push((batch) =>
            batch.update(topDoc(EXPENSES_COLLECTION, expDoc.id), {
              categoryId: OTHER_CATEGORY_ID,
              updatedAt: serverTimestamp(),
              updatedByUid: uid,
              updatedByName: userName,
            })
          );
        }
        if (hasBudget) {
          ops.push((batch) => batch.delete(topDoc(BUDGETS_COLLECTION, id)));
        }
        ops.push((batch) => batch.delete(topDoc(CATEGORIES_COLLECTION, id)));
        await commitInBatches(ops);
        setHistoricalExpenses((prev) =>
          prev.map((e) => (e.categoryId === id ? { ...e, categoryId: OTHER_CATEGORY_ID } : e))
        );
      });
    },
    [budgets, uid, userName, runWrite]
  );

  const setCategoryBudget = useCallback(
    (categoryId: string, limitAmount: number | null) => {
      if (limitAmount === null || limitAmount <= 0) {
        if (budgets[categoryId] === undefined) return;
        void runWrite(OperationType.DELETE, `${BUDGETS_COLLECTION}/${categoryId}`, async () => {
          await deleteDoc(topDoc(BUDGETS_COLLECTION, categoryId));
        });
        return;
      }

      const rounded = Math.round(limitAmount * 100) / 100;
      const exists = budgets[categoryId] !== undefined;
      void runWrite(
        exists ? OperationType.UPDATE : OperationType.CREATE,
        `${BUDGETS_COLLECTION}/${categoryId}`,
        async () => {
          await ensureCloudBootstrapped();
          if (exists) {
            await updateDoc(topDoc(BUDGETS_COLLECTION, categoryId), {
              limit: rounded,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(topDoc(BUDGETS_COLLECTION, categoryId), {
              categoryId,
              limit: rounded,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            });
          }
        }
      );
    },
    [budgets, uid, userName, runWrite, ensureCloudBootstrapped]
  );

  const setMonthlyBalance = useCallback(
    (monthKey: string, startingBalance: number, carryOverFromPrev: boolean, note?: string) => {
      const safeBalance = Math.max(0, Math.round(startingBalance * 100) / 100);
      const safeNote = note?.trim().slice(0, 160);
      const exists = Boolean(monthlyBalances[monthKey]);

      setCloudIsEmpty(false);
      void runWrite(
        exists ? OperationType.UPDATE : OperationType.CREATE,
        `${PERIOD_BALANCES_COLLECTION}/${monthKey}`,
        async () => {
          await ensureCloudBootstrapped();
          if (exists) {
            await updateDoc(topDoc(PERIOD_BALANCES_COLLECTION, monthKey), {
              startingBalance: safeBalance,
              carryOverFromPrev,
              note: safeNote ? safeNote : deleteField(),
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            });
          } else {
            const payload: Record<string, unknown> = {
              monthKey,
              startingBalance: safeBalance,
              carryOverFromPrev,
              createdByUid: uid,
              createdByName: userName,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            };
            if (safeNote) payload.note = safeNote;
            await setDoc(topDoc(PERIOD_BALANCES_COLLECTION, monthKey), payload);
          }
        }
      );
    },
    [monthlyBalances, uid, userName, runWrite, ensureCloudBootstrapped]
  );

  const addExtraIncome = useCallback(
    (input: Omit<ExtraIncome, "id" | "createdAt">) => {
      const id = createId("inc");
      const entry: ExtraIncome = {
        ...input,
        amount: Math.round(input.amount * 100) / 100,
        description: input.description.trim().slice(0, 160),
        id,
        createdAt: new Date().toISOString(),
        createdByUid: uid,
        createdByName: userName,
      };
      if (input.date < activeWindowFloorIso) {
        setHistoricalIncomes((prev) => mergeTimedRecords(prev, [entry]));
      }
      setCloudIsEmpty(false);
      void runWrite(OperationType.CREATE, `${EXTRA_INCOMES_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await setDoc(topDoc(EXTRA_INCOMES_COLLECTION, id), {
          id,
          amount: entry.amount,
          date: entry.date,
          description: entry.description,
          createdByUid: uid,
          createdByName: userName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      return entry;
    },
    [uid, userName, activeWindowFloorIso, runWrite, ensureCloudBootstrapped]
  );

  const updateExtraIncome = useCallback(
    (id: string, patch: Partial<Omit<ExtraIncome, "id" | "createdAt">>) => {
      const payload: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (patch.amount !== undefined) payload.amount = Math.round(patch.amount * 100) / 100;
      if (patch.date !== undefined) payload.date = patch.date;
      if (patch.description !== undefined) {
        payload.description = patch.description.trim().slice(0, 160);
      }
      setHistoricalIncomes((prev) =>
        prev.map((inc) =>
          inc.id === id
            ? {
                ...inc,
                ...patch,
                amount:
                  patch.amount !== undefined
                    ? Math.round(patch.amount * 100) / 100
                    : inc.amount,
                description:
                  patch.description !== undefined
                    ? patch.description.trim().slice(0, 160)
                    : inc.description,
              }
            : inc
        )
      );
      void runWrite(OperationType.UPDATE, `${EXTRA_INCOMES_COLLECTION}/${id}`, async () => {
        await updateDoc(topDoc(EXTRA_INCOMES_COLLECTION, id), payload);
      });
    },
    [runWrite]
  );

  const deleteExtraIncome = useCallback(
    (id: string) => {
      setHistoricalIncomes((prev) => prev.filter((inc) => inc.id !== id));
      void runWrite(OperationType.DELETE, `${EXTRA_INCOMES_COLLECTION}/${id}`, async () => {
        await deleteDoc(topDoc(EXTRA_INCOMES_COLLECTION, id));
      });
      setToast({ message: "Ek gelir kaydı silindi." });
    },
    [runWrite]
  );

  const resetPeriodBalanceData = useCallback(
    (periodKey: string) => {
      const range = getCustomPeriodRange(periodKey, settings.balanceStartDay);
      const periodIncomes = extraIncomes.filter((inc) =>
        isIsoDateInBalancePeriod(inc.date, range)
      );
      const hasBalance = Boolean(monthlyBalances[periodKey]);

      void runWrite(
        OperationType.DELETE,
        `${PERIOD_BALANCES_COLLECTION}/${periodKey}`,
        async () => {
          const ops: PendingOp[] = [];
          if (hasBalance) {
            ops.push((batch) => batch.delete(topDoc(PERIOD_BALANCES_COLLECTION, periodKey)));
          }
          for (const inc of periodIncomes) {
            ops.push((batch) => batch.delete(topDoc(EXTRA_INCOMES_COLLECTION, inc.id)));
          }
          if (ops.length > 0) {
            await commitInBatches(ops);
          }
        }
      );
      setToast({ message: "Seçili dönemin bakiye ve ek gelir verileri sıfırlandı." });
    },
    [settings.balanceStartDay, extraIncomes, monthlyBalances, runWrite]
  );

  const saveSettingsPatch = useCallback(
    (patch: Partial<HouseholdSettingsCloud>) => {
      const next: HouseholdSettingsCloud = {
        ...settings,
        ...patch,
      };
      void runWrite(
        OperationType.UPDATE,
        `${SETTINGS_COLLECTION}/${SETTINGS_DOC_ID}`,
        async () => {
          await ensureCloudBootstrapped();
          await setDoc(
            settingsDocRef(),
            {
              balanceStartDay: next.balanceStartDay,
              useCustomPeriodForMonthlyViews: next.useCustomPeriodForMonthlyViews,
              hasSeenCustomPeriodNotice: next.hasSeenCustomPeriodNotice,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
      );
    },
    [settings, uid, userName, runWrite, ensureCloudBootstrapped]
  );

  const setBalanceStartDay = useCallback(
    (day: number) => {
      const safe = normalizeStartDay(day);
      saveSettingsPatch({ balanceStartDay: safe, hasSeenCustomPeriodNotice: true });
      setToast({
        message: `Bakiye dönemi başlangıç günü ${safe} olarak güncellendi.`,
      });
    },
    [saveSettingsPatch]
  );

  const setUseCustomPeriodForMonthlyViews = useCallback(
    (enabled: boolean) => {
      saveSettingsPatch({ useCustomPeriodForMonthlyViews: enabled });
    },
    [saveSettingsPatch]
  );

  const dismissCustomPeriodNotice = useCallback(() => {
    saveSettingsPatch({ hasSeenCustomPeriodNotice: true });
  }, [saveSettingsPatch]);

  const queueHistoryOp = useCallback(
    (nextSavings: SavingsState, note: string): PendingOp => {
      const summary = calculateSavingsSummary(nextSavings);
      const histId = createId("hist");
      return (batch) =>
        batch.set(topDoc(SAVINGS_HISTORY_COLLECTION, histId), {
          id: histId,
          date: toIsoDateString(new Date()),
          totalTry: summary.totalTry,
          goldTry: summary.goldTry,
          fxTry: summary.fxTry,
          cashTry: summary.cashTry,
          note: note.slice(0, 160),
          createdByUid: uid,
          createdByName: userName,
          createdAt: serverTimestamp(),
        });
    },
    [uid, userName]
  );

  const addGoldHolding = useCallback(
    (input: Omit<GoldHolding, "id" | "updatedAt">) => {
      const id = createId("gold");
      const item: GoldHolding = { ...input, id, updatedAt: new Date().toISOString() };
      const nextSavings = { ...savings, gold: [...savings.gold, item] };
      const histOp = queueHistoryOp(nextSavings, "Altın eklendi");

      setCloudIsEmpty(false);
      void runWrite(OperationType.CREATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await commitInBatches([
          (batch) =>
            batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              id,
              kind: "gold",
              type: input.type,
              amount: input.amount,
              unitPriceTry: input.unitPriceTry,
              createdByUid: uid,
              createdByName: userName,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite, ensureCloudBootstrapped]
  );

  const updateGoldHolding = useCallback(
    (id: string, patch: Partial<Omit<GoldHolding, "id">>) => {
      const nextGold = savings.gold.map((g) =>
        g.id === id ? { ...g, ...patch, updatedAt: new Date().toISOString() } : g
      );
      const nextSavings = { ...savings, gold: nextGold };
      const histOp = queueHistoryOp(nextSavings, "Altın güncellendi");
      const target = nextGold.find((g) => g.id === id);
      if (!target) return;

      void runWrite(OperationType.UPDATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) =>
            batch.update(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              type: target.type,
              amount: target.amount,
              unitPriceTry: target.unitPriceTry,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite]
  );

  const deleteGoldHolding = useCallback(
    (id: string) => {
      const nextSavings = {
        ...savings,
        gold: savings.gold.filter((g) => g.id !== id),
      };
      const histOp = queueHistoryOp(nextSavings, "Altın silindi");
      void runWrite(OperationType.DELETE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) => batch.delete(topDoc(SAVINGS_ITEMS_COLLECTION, id)),
          histOp,
        ]);
      });
    },
    [savings, queueHistoryOp, runWrite]
  );

  const addFxHolding = useCallback(
    (input: Omit<FxHolding, "id" | "updatedAt">) => {
      const id = createId("fx");
      const currency = input.currency.trim().toUpperCase().slice(0, 6);
      const item: FxHolding = {
        ...input,
        currency,
        id,
        updatedAt: new Date().toISOString(),
      };
      const nextSavings = { ...savings, fx: [...savings.fx, item] };
      const histOp = queueHistoryOp(nextSavings, `${currency} eklendi`);

      setCloudIsEmpty(false);
      void runWrite(OperationType.CREATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await commitInBatches([
          (batch) =>
            batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              id,
              kind: "fx",
              currency,
              amount: input.amount,
              rateTry: input.rateTry,
              createdByUid: uid,
              createdByName: userName,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite, ensureCloudBootstrapped]
  );

  const updateFxHolding = useCallback(
    (id: string, patch: Partial<Omit<FxHolding, "id">>) => {
      const nextFx = savings.fx.map((f) =>
        f.id === id
          ? {
              ...f,
              ...patch,
              currency: (patch.currency ?? f.currency).trim().toUpperCase().slice(0, 6),
              updatedAt: new Date().toISOString(),
            }
          : f
      );
      const nextSavings = { ...savings, fx: nextFx };
      const histOp = queueHistoryOp(nextSavings, "Döviz güncellendi");
      const target = nextFx.find((f) => f.id === id);
      if (!target) return;

      void runWrite(OperationType.UPDATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) =>
            batch.update(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              currency: target.currency,
              amount: target.amount,
              rateTry: target.rateTry,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite]
  );

  const deleteFxHolding = useCallback(
    (id: string) => {
      const nextSavings = {
        ...savings,
        fx: savings.fx.filter((f) => f.id !== id),
      };
      const histOp = queueHistoryOp(nextSavings, "Döviz silindi");
      void runWrite(OperationType.DELETE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) => batch.delete(topDoc(SAVINGS_ITEMS_COLLECTION, id)),
          histOp,
        ]);
      });
    },
    [savings, queueHistoryOp, runWrite]
  );

  const addCashHolding = useCallback(
    (input: Omit<CashHolding, "id" | "updatedAt">) => {
      const id = createId("cash");
      const label = input.label.trim().slice(0, 80);
      const item: CashHolding = {
        ...input,
        label,
        id,
        updatedAt: new Date().toISOString(),
      };
      const nextSavings = { ...savings, cash: [...savings.cash, item] };
      const histOp = queueHistoryOp(nextSavings, "Nakit eklendi");

      setCloudIsEmpty(false);
      void runWrite(OperationType.CREATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await ensureCloudBootstrapped();
        await commitInBatches([
          (batch) =>
            batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              id,
              kind: "cash",
              label,
              amountTry: input.amountTry,
              createdByUid: uid,
              createdByName: userName,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite, ensureCloudBootstrapped]
  );

  const updateCashHolding = useCallback(
    (id: string, patch: Partial<Omit<CashHolding, "id">>) => {
      const nextCash = savings.cash.map((c) =>
        c.id === id
          ? {
              ...c,
              ...patch,
              label: (patch.label ?? c.label).trim().slice(0, 80),
              updatedAt: new Date().toISOString(),
            }
          : c
      );
      const nextSavings = { ...savings, cash: nextCash };
      const histOp = queueHistoryOp(nextSavings, "Nakit güncellendi");
      const target = nextCash.find((c) => c.id === id);
      if (!target) return;

      void runWrite(OperationType.UPDATE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) =>
            batch.update(topDoc(SAVINGS_ITEMS_COLLECTION, id), {
              label: target.label,
              amountTry: target.amountTry,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            }),
          histOp,
        ]);
      });
    },
    [savings, uid, userName, queueHistoryOp, runWrite]
  );

  const deleteCashHolding = useCallback(
    (id: string) => {
      const nextSavings = {
        ...savings,
        cash: savings.cash.filter((c) => c.id !== id),
      };
      const histOp = queueHistoryOp(nextSavings, "Nakit silindi");
      void runWrite(OperationType.DELETE, `${SAVINGS_ITEMS_COLLECTION}/${id}`, async () => {
        await commitInBatches([
          (batch) => batch.delete(topDoc(SAVINGS_ITEMS_COLLECTION, id)),
          histOp,
        ]);
      });
    },
    [savings, queueHistoryOp, runWrite]
  );

  const applyFetchedRates = useCallback(
    (goldRates: Partial<Record<string, number>>, fxRates: Record<string, number>) => {
      const now = new Date().toISOString();
      const nextGold = savings.gold.map((g) =>
        goldRates[g.type] && goldRates[g.type]! > 0
          ? { ...g, unitPriceTry: goldRates[g.type]!, updatedAt: now }
          : g
      );
      const nextFx = savings.fx.map((f) =>
        fxRates[f.currency] && fxRates[f.currency] > 0
          ? { ...f, rateTry: fxRates[f.currency], updatedAt: now }
          : f
      );
      const nextSavings = { ...savings, gold: nextGold, fx: nextFx };
      const histOp = queueHistoryOp(nextSavings, "Güncel kurlar uygulandı");

      const ops: PendingOp[] = [];
      for (const g of nextGold) {
        if (goldRates[g.type] && goldRates[g.type]! > 0) {
          ops.push((batch) =>
            batch.update(topDoc(SAVINGS_ITEMS_COLLECTION, g.id), {
              unitPriceTry: g.unitPriceTry,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
      for (const f of nextFx) {
        if (fxRates[f.currency] && fxRates[f.currency] > 0) {
          ops.push((batch) =>
            batch.update(topDoc(SAVINGS_ITEMS_COLLECTION, f.id), {
              rateTry: f.rateTry,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
      ops.push(histOp);

      void runWrite(OperationType.UPDATE, SAVINGS_ITEMS_COLLECTION, async () => {
        await commitInBatches(ops);
      });
      setToast({ message: "Güncel altın ve döviz kurları portföye uygulandı." });
    },
    [savings, uid, userName, queueHistoryOp, runWrite]
  );

  const buildClearOpsFromServer = useCallback(async (): Promise<PendingOp[]> => {
    const [
      expSnap,
      incSnap,
      balSnap,
      budSnap,
      catSnap,
      savSnap,
      histSnap,
    ] = await Promise.all([
      getDocs(topCollection(EXPENSES_COLLECTION)),
      getDocs(topCollection(EXTRA_INCOMES_COLLECTION)),
      getDocs(topCollection(PERIOD_BALANCES_COLLECTION)),
      getDocs(topCollection(BUDGETS_COLLECTION)),
      getDocs(topCollection(CATEGORIES_COLLECTION)),
      getDocs(topCollection(SAVINGS_ITEMS_COLLECTION)),
      getDocs(topCollection(SAVINGS_HISTORY_COLLECTION)),
    ]);

    const ops: PendingOp[] = [];
    for (const d of expSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(EXPENSES_COLLECTION, d.id)));
    }
    for (const d of incSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(EXTRA_INCOMES_COLLECTION, d.id)));
    }
    for (const d of balSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(PERIOD_BALANCES_COLLECTION, d.id)));
    }
    for (const d of budSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(BUDGETS_COLLECTION, d.id)));
    }
    for (const d of catSnap.docs) {
      if (d.id !== OTHER_CATEGORY_ID) {
        ops.push((batch) => batch.delete(topDoc(CATEGORIES_COLLECTION, d.id)));
      }
    }
    for (const d of savSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(SAVINGS_ITEMS_COLLECTION, d.id)));
    }
    for (const d of histSnap.docs) {
      ops.push((batch) => batch.delete(topDoc(SAVINGS_HISTORY_COLLECTION, d.id)));
    }
    return ops;
  }, []);

  const buildWriteStateOps = useCallback(
    (target: Omit<FinanceDataState, "theme">): PendingOp[] => {
      const ops: PendingOp[] = [];
      ops.push((batch) =>
        batch.set(settingsDocRef(), {
          balanceStartDay: target.balanceStartDay,
          useCustomPeriodForMonthlyViews: target.useCustomPeriodForMonthlyViews,
          hasSeenCustomPeriodNotice: target.hasSeenCustomPeriodNotice,
          updatedByUid: uid,
          updatedByName: userName,
          updatedAt: serverTimestamp(),
        })
      );

      for (const cat of target.categories) {
        const safeName = cat.name.trim().slice(0, 60) || "Kategori";
        const safeColor = /^#[0-9a-fA-F]{6}$/.test(cat.color) ? cat.color : "#64748B";
        if (cat.id === OTHER_CATEGORY_ID && categories.some((c) => c.id === OTHER_CATEGORY_ID)) {
          ops.push((batch) =>
            batch.update(topDoc(CATEGORIES_COLLECTION, cat.id), {
              name: safeName,
              color: safeColor,
              icon: cat.icon,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          ops.push((batch) =>
            batch.set(topDoc(CATEGORIES_COLLECTION, cat.id), {
              id: cat.id,
              name: safeName,
              color: safeColor,
              icon: cat.icon,
              isDefault: Boolean(cat.isDefault),
              createdByUid: uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      for (const exp of target.expenses) {
        ops.push((batch) =>
          batch.set(
            topDoc(EXPENSES_COLLECTION, exp.id),
            buildExpenseDocPayload(exp.id, exp, true)
          )
        );
      }

      for (const inc of target.extraIncomes) {
        ops.push((batch) =>
          batch.set(topDoc(EXTRA_INCOMES_COLLECTION, inc.id), {
            id: inc.id,
            amount: Math.round(inc.amount * 100) / 100,
            date: inc.date,
            description: inc.description.trim().slice(0, 160) || "Ek gelir",
            createdByUid: uid,
            createdByName: inc.createdByName || userName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }

      for (const bal of Object.values(target.monthlyBalances)) {
        const balPayload: Record<string, unknown> = {
          monthKey: bal.monthKey,
          startingBalance: Math.max(0, Math.round(bal.startingBalance * 100) / 100),
          carryOverFromPrev: Boolean(bal.carryOverFromPrev),
          createdByUid: uid,
          createdByName: bal.createdByName || userName,
          updatedByUid: uid,
          updatedByName: userName,
          updatedAt: serverTimestamp(),
        };
        if (bal.note?.trim()) {
          balPayload.note = bal.note.trim().slice(0, 160);
        }
        ops.push((batch) =>
          batch.set(topDoc(PERIOD_BALANCES_COLLECTION, bal.monthKey), balPayload)
        );
      }

      for (const [catId, limitVal] of Object.entries(target.budgets)) {
        if (typeof limitVal === "number" && limitVal > 0) {
          ops.push((batch) =>
            batch.set(topDoc(BUDGETS_COLLECTION, catId), {
              categoryId: catId,
              limit: Math.round(limitVal * 100) / 100,
              updatedByUid: uid,
              updatedByName: userName,
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      for (const g of target.savings.gold) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, g.id), {
            id: g.id,
            kind: "gold",
            type: g.type,
            amount: g.amount,
            unitPriceTry: g.unitPriceTry,
            createdByUid: uid,
            createdByName: g.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }

      for (const f of target.savings.fx) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, f.id), {
            id: f.id,
            kind: "fx",
            currency: f.currency.trim().toUpperCase().slice(0, 6),
            amount: f.amount,
            rateTry: f.rateTry,
            createdByUid: uid,
            createdByName: f.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }

      for (const c of target.savings.cash) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, c.id), {
            id: c.id,
            kind: "cash",
            label: c.label.trim().slice(0, 80) || "Nakit",
            amountTry: Math.max(0, c.amountTry),
            createdByUid: uid,
            createdByName: c.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }

      for (const h of target.savings.history.slice(-60)) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_HISTORY_COLLECTION, h.id), {
            id: h.id,
            date: h.date.slice(0, 32),
            totalTry: Math.max(0, h.totalTry),
            goldTry: Math.max(0, h.goldTry),
            fxTry: Math.max(0, h.fxTry),
            cashTry: Math.max(0, h.cashTry),
            note: (h.note || "").slice(0, 160),
            createdByUid: uid,
            createdByName: h.createdByName || userName,
            createdAt: serverTimestamp(),
          })
        );
      }

      return ops;
    },
    [uid, userName, categories, buildExpenseDocPayload]
  );

  const buildMergeWriteOps = useCallback(
    (
      source: Omit<FinanceDataState, "theme">,
      cloudSnapshot: Omit<FinanceDataState, "theme">,
      includeSettings: boolean
    ): PendingOp[] => {
      const plan = buildDeduplicatedMigrationPlan(source, cloudSnapshot);
      const ops: PendingOp[] = [];

      for (const cat of plan.categoriesToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(CATEGORIES_COLLECTION, cat.id), {
            id: cat.id,
            name: cat.name.trim().slice(0, 60),
            color: /^#[0-9a-fA-F]{6}$/.test(cat.color) ? cat.color : "#64748B",
            icon: cat.icon,
            isDefault: Boolean(cat.isDefault),
            createdByUid: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const exp of plan.expensesToWrite) {
        ops.push((batch) =>
          batch.set(
            topDoc(EXPENSES_COLLECTION, exp.id),
            buildExpenseDocPayload(exp.id, exp, true)
          )
        );
      }
      for (const inc of plan.extraIncomesToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(EXTRA_INCOMES_COLLECTION, inc.id), {
            id: inc.id,
            amount: Math.round(inc.amount * 100) / 100,
            date: inc.date,
            description: inc.description.trim().slice(0, 160),
            createdByUid: uid,
            createdByName: inc.createdByName || userName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const bal of plan.balancesToWrite) {
        const balPayload: Record<string, unknown> = {
          monthKey: bal.monthKey,
          startingBalance: Math.max(0, Math.round(bal.startingBalance * 100) / 100),
          carryOverFromPrev: Boolean(bal.carryOverFromPrev),
          createdByUid: uid,
          createdByName: bal.createdByName || userName,
          updatedByUid: uid,
          updatedByName: userName,
          updatedAt: serverTimestamp(),
        };
        if (bal.note?.trim()) balPayload.note = bal.note.trim().slice(0, 160);
        ops.push((batch) =>
          batch.set(topDoc(PERIOD_BALANCES_COLLECTION, bal.monthKey), balPayload)
        );
      }
      for (const b of plan.budgetsToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(BUDGETS_COLLECTION, b.categoryId), {
            categoryId: b.categoryId,
            limit: Math.round(b.limit * 100) / 100,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const g of plan.goldToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, g.id), {
            id: g.id,
            kind: "gold",
            type: g.type,
            amount: g.amount,
            unitPriceTry: g.unitPriceTry,
            createdByUid: uid,
            createdByName: g.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const f of plan.fxToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, f.id), {
            id: f.id,
            kind: "fx",
            currency: f.currency.trim().toUpperCase().slice(0, 6),
            amount: f.amount,
            rateTry: f.rateTry,
            createdByUid: uid,
            createdByName: f.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const c of plan.cashToWrite) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_ITEMS_COLLECTION, c.id), {
            id: c.id,
            kind: "cash",
            label: c.label.trim().slice(0, 80),
            amountTry: Math.max(0, c.amountTry),
            createdByUid: uid,
            createdByName: c.createdByName || userName,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      for (const h of plan.historyToWrite.slice(-60)) {
        ops.push((batch) =>
          batch.set(topDoc(SAVINGS_HISTORY_COLLECTION, h.id), {
            id: h.id,
            date: h.date.slice(0, 32),
            totalTry: Math.max(0, h.totalTry),
            goldTry: Math.max(0, h.goldTry),
            fxTry: Math.max(0, h.fxTry),
            cashTry: Math.max(0, h.cashTry),
            note: (h.note || "").slice(0, 160),
            createdByUid: uid,
            createdByName: h.createdByName || userName,
            createdAt: serverTimestamp(),
          })
        );
      }
      if (includeSettings) {
        ops.push((batch) =>
          batch.set(settingsDocRef(), {
            balanceStartDay: source.balanceStartDay,
            useCustomPeriodForMonthlyViews: source.useCustomPeriodForMonthlyViews,
            hasSeenCustomPeriodNotice: source.hasSeenCustomPeriodNotice,
            updatedByUid: uid,
            updatedByName: userName,
            updatedAt: serverTimestamp(),
          })
        );
      }
      return ops;
    },
    [uid, userName, buildExpenseDocPayload]
  );

  const loadSampleData = useCallback(() => {
    const sample = createSampleData(
      new Date(),
      theme,
      settings.balanceStartDay,
      settings.useCustomPeriodForMonthlyViews,
      settings.hasSeenCustomPeriodNotice
    );
    setCloudIsEmpty(false);
    setHistoricalExpenses([]);
    setHistoricalIncomes([]);
    void runWrite(OperationType.WRITE, EXPENSES_COLLECTION, async () => {
      await ensureCloudBootstrapped();
      const clearOps = await buildClearOpsFromServer();
      const writeOps = buildWriteStateOps(sample);
      if (clearOps.length > 0) await commitInBatches(clearOps);
      if (writeOps.length > 0) await commitInBatches(writeOps);
    });
    setToast({ message: "Örnek veriler ortak hesaba yüklendi." });
  }, [
    theme,
    settings,
    runWrite,
    ensureCloudBootstrapped,
    buildClearOpsFromServer,
    buildWriteStateOps,
  ]);

  const resetAllData = useCallback(() => {
    const empty = createEmptyState(
      theme,
      settings.balanceStartDay,
      settings.useCustomPeriodForMonthlyViews,
      settings.hasSeenCustomPeriodNotice
    );
    setHistoricalExpenses([]);
    setHistoricalIncomes([]);
    setCloudIsEmpty(true);
    setEmptyPromptDismissed(true);
    void runWrite(OperationType.DELETE, EXPENSES_COLLECTION, async () => {
      await ensureCloudBootstrapped();
      const clearOps = await buildClearOpsFromServer();
      const writeOps = buildWriteStateOps(empty);
      if (clearOps.length > 0) await commitInBatches(clearOps);
      if (writeOps.length > 0) await commitInBatches(writeOps);
    });
    setToast({ message: "Ortak hesaptaki tüm veriler sıfırlandı." });
  }, [
    theme,
    settings,
    runWrite,
    ensureCloudBootstrapped,
    buildClearOpsFromServer,
    buildWriteStateOps,
  ]);

  const importJsonData = useCallback(
    async (
      rawJson: string,
      mode: "merge" | "replace" = "merge"
    ): Promise<{ ok: boolean; error?: string; addedCount?: number }> => {
      const parsed = parseFinanceBackupJson(rawJson);
      if (!parsed.ok || !parsed.data) {
        return { ok: false, error: parsed.error };
      }

      if (mode === "replace") {
        setHistoricalExpenses([]);
        setHistoricalIncomes([]);
        await runWrite(OperationType.WRITE, EXPENSES_COLLECTION, async () => {
          await ensureCloudBootstrapped();
          const clearOps = await buildClearOpsFromServer();
          const writeOps = buildWriteStateOps(parsed.data!);
          if (clearOps.length > 0) await commitInBatches(clearOps);
          if (writeOps.length > 0) await commitInBatches(writeOps);
        });
        setCloudIsEmpty(false);
        setToast({ message: "Yedek verileri ortak hesaba aktarıldı." });
        return { ok: true, addedCount: parsed.data.expenses.length };
      }

      // Merge mode: ensure full history loaded so duplicate detection checks everything
      const { allExpenses, allExtraIncomes } = await loadAllHistory();
      const cloudSnapshot: Omit<FinanceDataState, "theme"> = {
        version: 3,
        balanceStartDay: settings.balanceStartDay,
        useCustomPeriodForMonthlyViews: settings.useCustomPeriodForMonthlyViews,
        hasSeenCustomPeriodNotice: settings.hasSeenCustomPeriodNotice,
        categories,
        expenses: allExpenses,
        budgets,
        monthlyBalances,
        extraIncomes: allExtraIncomes,
        savings,
      };
      const ops = buildMergeWriteOps(parsed.data, cloudSnapshot, cloudIsEmpty);
      if (ops.length > 0) {
        await runWrite(OperationType.WRITE, EXPENSES_COLLECTION, async () => {
          await ensureCloudBootstrapped();
          await commitInBatches(ops);
        });
      }
      setCloudIsEmpty(false);
      setToast({
        message:
          ops.length > 0
            ? "Yedekteki eksik veriler çift kayıt olmadan aktarıldı."
            : "Yedekteki tüm kayıtlar zaten ortak hesapta mevcut.",
      });
      return { ok: true, addedCount: ops.length };
    },
    [
      runWrite,
      ensureCloudBootstrapped,
      buildClearOpsFromServer,
      buildWriteStateOps,
      loadAllHistory,
      settings,
      categories,
      budgets,
      monthlyBalances,
      savings,
      cloudIsEmpty,
      buildMergeWriteOps,
    ]
  );

  const confirmLocalMigration = useCallback(async () => {
    if (!migrationOffer) return;
    setIsMigrating(true);
    try {
      await ensureCloudBootstrapped();
      const { allExpenses, allExtraIncomes } = await loadAllHistory();
      const cloudData: Omit<FinanceDataState, "theme"> = {
        version: 3,
        balanceStartDay: settings.balanceStartDay,
        useCustomPeriodForMonthlyViews: settings.useCustomPeriodForMonthlyViews,
        hasSeenCustomPeriodNotice: settings.hasSeenCustomPeriodNotice,
        categories,
        expenses: allExpenses,
        budgets,
        monthlyBalances,
        extraIncomes: allExtraIncomes,
        savings,
      };
      const ops = buildMergeWriteOps(
        migrationOffer.localData,
        cloudData,
        !migrationOffer.cloudHasData
      );
      if (ops.length > 0) {
        await runWrite(OperationType.WRITE, EXPENSES_COLLECTION, () =>
          commitInBatches(ops)
        );
      }

      const rawOriginal = window.localStorage.getItem(STORAGE_KEY);
      if (rawOriginal) {
        window.localStorage.setItem(LOCAL_BACKUP_COPY_KEY, rawOriginal);
      }
      window.localStorage.setItem(LOCAL_MIGRATION_DONE_KEY, "1");
      setMigrationOffer(null);
      setCloudIsEmpty(false);
      setToast({ message: "Cihazdaki veriler ortak hesaba aktarıldı." });
    } catch (err) {
      console.error("Veri aktarımı hatası:", err);
      setSyncError("Cihazdaki veriler aktarılırken bir hata oluştu.");
    } finally {
      setIsMigrating(false);
    }
  }, [
    migrationOffer,
    settings,
    categories,
    budgets,
    monthlyBalances,
    savings,
    ensureCloudBootstrapped,
    loadAllHistory,
    buildMergeWriteOps,
    runWrite,
  ]);

  const dismissLocalMigration = useCallback(() => {
    try {
      const rawOriginal = window.localStorage.getItem(STORAGE_KEY);
      if (rawOriginal) {
        window.localStorage.setItem(LOCAL_BACKUP_COPY_KEY, rawOriginal);
      }
      window.localStorage.setItem(LOCAL_MIGRATION_DONE_KEY, "1");
    } catch {
      // ignore storage error
    }
    setMigrationOffer(null);
  }, []);

  return {
    state,
    toast,
    syncStatus,
    syncError,
    permissionDenied,
    isInitialLoading: effectiveInitialLoading,
    cloudIsEmpty: cloudIsEmpty && !emptyPromptDismissed,
    hasExistingCloudData: !cloudIsEmpty,
    loadedFloorIso,
    isAllHistoryLoaded,
    isLoadingMoreHistory,
    ensureDateRangeLoaded,
    loadAllHistory,
    dismissEmptyPrompt,
    migrationOffer,
    isMigrating,
    confirmLocalMigration,
    dismissLocalMigration,
    dismissSyncError,
    setTheme,
    toggleTheme,
    addExpense,
    addMultipleExpenses,
    updateExpense,
    deleteExpense,
    undoLastDelete,
    dismissToast,
    addCategory,
    updateCategory,
    deleteCategory,
    setCategoryBudget,
    setMonthlyBalance,
    addExtraIncome,
    updateExtraIncome,
    deleteExtraIncome,
    resetPeriodBalanceData,
    setBalanceStartDay,
    setUseCustomPeriodForMonthlyViews,
    dismissCustomPeriodNotice,
    addGoldHolding,
    updateGoldHolding,
    deleteGoldHolding,
    addFxHolding,
    updateFxHolding,
    deleteFxHolding,
    addCashHolding,
    updateCashHolding,
    deleteCashHolding,
    applyFetchedRates,
    loadSampleData,
    resetAllData,
    importJsonData,
  };
}
