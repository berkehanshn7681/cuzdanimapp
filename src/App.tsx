import { useEffect, useMemo, useRef, useState } from "react";
import type { User } from "firebase/auth";
import {
  AlertCircle,
  CalendarRange,
  Camera,
  CheckCircle2,
  CloudUpload,
  LayoutDashboard,
  ListOrdered,
  Loader2,
  LogOut,
  Moon,
  PiggyBank,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sun,
  Upload,
  WifiOff,
  X,
} from "lucide-react";
import { AuthGate } from "./components/AuthGate";
import { CategoryBudgetModal } from "./components/CategoryBudgetModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ExpenseDetailModal } from "./components/ExpenseDetailModal";
import { ExpenseFormModal } from "./components/ExpenseFormModal";
import { ExpensesTab } from "./components/ExpensesTab";
import { OverviewTab } from "./components/OverviewTab";
import { PWAInstallButton } from "./components/PWAInstallButton";
import { ReceiptScanTab } from "./components/ReceiptScanTab";
import { SavingsTab } from "./components/SavingsTab";
import { SettingsModal } from "./components/SettingsModal";
import { signOutUser } from "./firebase";
import { useFinanceStore } from "./hooks/useFinanceStore";
import type { Expense, SyncStatus, TabKey } from "./types/finance";
import {
  getDisplayNameForUser,
  inspectLocalDataSummary,
  LOCAL_TAB_KEY,
  parseFinanceBackupJson,
} from "./utils/syncHelpers";

const TABS: Array<{
  key: TabKey;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { key: "overview", label: "Özet", icon: LayoutDashboard },
  { key: "expenses", label: "Harcamalar", icon: ListOrdered },
  { key: "scan", label: "Fiş Tara", icon: Camera },
  { key: "savings", label: "Birikim", icon: PiggyBank },
];

function loadSavedTab(): TabKey {
  if (typeof window === "undefined") return "overview";
  try {
    const saved = window.localStorage.getItem(LOCAL_TAB_KEY);
    if (saved === "overview" || saved === "expenses" || saved === "scan" || saved === "savings") {
      return saved;
    }
  } catch {
    // ignore storage read error
  }
  return "overview";
}

function SyncStatusBadge({ status }: { status: SyncStatus }) {
  if (status === "offline") {
    return (
      <span
        role="status"
        aria-label="Bağlantı durumu: Çevrimdışı"
        className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-semibold whitespace-nowrap"
      >
        <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" aria-hidden="true" />
        <span>Çevrimdışı</span>
      </span>
    );
  }
  if (status === "syncing") {
    return (
      <span
        role="status"
        aria-label="Bağlantı durumu: Senkronize ediliyor"
        className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-[11px] font-semibold whitespace-nowrap"
      >
        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
        <span>Senkronize ediliyor</span>
      </span>
    );
  }
  return (
    <span
      role="status"
      aria-label="Bağlantı durumu: Senkronize"
      className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold whitespace-nowrap"
    >
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Senkronize</span>
    </span>
  );
}

function AuthenticatedApp({ user }: { user: User }) {
  const {
    state,
    toast,
    syncStatus,
    syncError,
    permissionDenied,
    isInitialLoading,
    cloudIsEmpty,
    hasExistingCloudData,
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
  } = useFinanceStore(user);

  const [activeTab, setActiveTab] = useState<TabKey>(() => loadSavedTab());
  const [expenseFormOpen, setExpenseFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [detailExpense, setDetailExpense] = useState<Expense | null>(null);
  const [catBudgetModalOpen, setCatBudgetModalOpen] = useState(false);
  const [catBudgetSection, setCatBudgetSection] = useState<"categories" | "budgets">("categories");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const emptyFileInputRef = useRef<HTMLInputElement>(null);
  const [emptyBackupPreview, setEmptyBackupPreview] = useState<{
    raw: string;
    expenseCount: number;
    extraIncomeCount: number;
    balancePeriodCount: number;
    savingsHoldingCount: number;
  } | null>(null);
  const [emptyBackupError, setEmptyBackupError] = useState<string | null>(null);
  const [isEmptyImporting, setIsEmptyImporting] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(LOCAL_TAB_KEY, activeTab);
    } catch {
      // ignore storage write error
    }
  }, [activeTab]);

  const categoryMap = useMemo(
    () => new Map(state.categories.map((c) => [c.id, c])),
    [state.categories]
  );

  const openAddExpenseModal = () => {
    setEditingExpense(null);
    setExpenseFormOpen(true);
  };

  const openEditExpenseModal = (exp: Expense) => {
    setEditingExpense(exp);
    setExpenseFormOpen(true);
  };

  const handleSaveExpenseForm = (
    data: Omit<Expense, "id" | "createdAt">,
    editingId?: string
  ) => {
    if (editingId) {
      updateExpense(editingId, data);
    } else {
      addExpense(data);
    }
  };

  const openCategoriesBudgets = (section: "categories" | "budgets") => {
    setCatBudgetSection(section);
    setCatBudgetModalOpen(true);
  };

  const activeTabLabel = TABS.find((t) => t.key === activeTab)?.label ?? "Özet";
  const currentUserDisplayName = getDisplayNameForUser(user.displayName, user.email);

  const handleEmptyBackupFile = async (file?: File) => {
    if (!file) return;
    setEmptyBackupError(null);
    const text = await file.text();
    const parsed = parseFinanceBackupJson(text);
    if (!parsed.ok || !parsed.data) {
      setEmptyBackupPreview(null);
      setEmptyBackupError(parsed.error ?? "Geçersiz yedek dosyası.");
      return;
    }
    const summary = inspectLocalDataSummary(parsed.data);
    setEmptyBackupPreview({
      raw: text,
      expenseCount: summary.expenseCount,
      extraIncomeCount: summary.extraIncomeCount,
      balancePeriodCount: summary.balancePeriodCount,
      savingsHoldingCount: summary.savingsHoldingCount,
    });
  };

  const handleConfirmEmptyBackupImport = async () => {
    if (!emptyBackupPreview) return;
    setIsEmptyImporting(true);
    setEmptyBackupError(null);
    try {
      const res = await importJsonData(emptyBackupPreview.raw, "merge");
      if (!res.ok) {
        setEmptyBackupError(res.error ?? "Yedek içe aktarılırken bir hata oluştu.");
      } else {
        setEmptyBackupPreview(null);
      }
    } finally {
      setIsEmptyImporting(false);
    }
  };

  if (permissionDenied) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/70 p-7 shadow-xl text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-extrabold font-display text-slate-900 dark:text-slate-100">
              Bu uygulamaya erişim izniniz yok
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              <strong className="text-slate-900 dark:text-slate-200">{user.email}</strong>{" "}
              hesabı ortak finans alanına erişim yetkisine sahip değil. Yetkili Google hesabınızla yeniden giriş yapabilirsiniz.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="w-full min-h-[48px] px-5 rounded-2xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 transition-opacity"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Çıkış Yap</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24">
      {/* Compact Sticky Top Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-6xl mx-auto h-full px-3 sm:px-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-base sm:text-lg font-extrabold font-display tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Cüzdanım
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700 hidden sm:inline">
              ·
            </span>
            <span className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
              {activeTabLabel}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <SyncStatusBadge status={syncStatus} />
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={state.theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
              className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {state.theme === "dark" ? (
                <Sun className="w-5 h-5" />
              ) : (
                <Moon className="w-5 h-5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Ayarlar ve veri yönetimi"
              className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <Settings className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-4 py-5 space-y-4">
        {syncError && (
          <div
            role="alert"
            className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-4 py-3 flex items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{syncError}</span>
            </div>
            <button
              type="button"
              onClick={dismissSyncError}
              aria-label="Hata uyarısını kapat"
              className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-rose-600 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {migrationOffer && (
          <div
            role="region"
            aria-label="Yerel veri aktarımı"
            className="rounded-3xl bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 p-4 sm:p-5 shadow-md space-y-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <CloudUpload className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  Bu cihazdaki verileri ortak hesaba aktar
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  Bu tarayıcıda daha önce kaydedilmiş{" "}
                  <strong>{migrationOffer.summary.expenseCount} harcama</strong>,{" "}
                  <strong>{migrationOffer.summary.extraIncomeCount} ek gelir</strong>,{" "}
                  <strong>{migrationOffer.summary.balancePeriodCount} dönem bakiyesi</strong> ve{" "}
                  <strong>{migrationOffer.summary.savingsHoldingCount} birikim kalemi</strong> bulundu.
                </p>
                {migrationOffer.cloudHasData && (
                  <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                    Ortak hesapta zaten veriler bulunuyor. &quot;Birleştir&quot; seçeneği mevcut bulut verilerini korur ve yalnızca eksik kayıtları ekler (tekrarlanan kayıtlar atlanır).
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={isMigrating}
                onClick={dismissLocalMigration}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={isMigrating}
                onClick={() => void confirmLocalMigration()}
                className="min-h-[40px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
              >
                {isMigrating && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>
                  {migrationOffer.cloudHasData ? "Birleştir" : "Ortak Hesaba Aktar"}
                </span>
              </button>
            </div>
          </div>
        )}

        {!isInitialLoading && cloudIsEmpty && !migrationOffer && (
          <div
            role="region"
            aria-label="Boş ortak hesap yedek içe aktarma"
            className="rounded-3xl bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800/80 p-4 sm:p-5 shadow-sm space-y-3"
          >
            <input
              ref={emptyFileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleEmptyBackupFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1 min-w-0">
                <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  Ortak hesap henüz boş
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                  Daha önce dışa aktardığınız bir JSON yedeğiniz varsa şimdi ortak hesaba yükleyebilir veya sıfırdan harcama eklemeye başlayabilirsiniz.
                </p>
              </div>
            </div>

            {emptyBackupPreview && (
              <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 px-3.5 py-2.5 text-xs text-teal-900 dark:text-teal-200">
                Yedekte <strong>{emptyBackupPreview.expenseCount} harcama</strong>,{" "}
                <strong>{emptyBackupPreview.extraIncomeCount} ek gelir</strong>,{" "}
                <strong>{emptyBackupPreview.balancePeriodCount} dönem bakiyesi</strong> ve{" "}
                <strong>{emptyBackupPreview.savingsHoldingCount} birikim kalemi</strong> bulundu.
              </div>
            )}

            {emptyBackupError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
                {emptyBackupError}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={isEmptyImporting}
                onClick={dismissEmptyPrompt}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Sıfırdan Başla
              </button>
              {emptyBackupPreview ? (
                <button
                  type="button"
                  disabled={isEmptyImporting}
                  onClick={() => void handleConfirmEmptyBackupImport()}
                  className="min-h-[40px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                >
                  {isEmptyImporting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>Ortak Hesaba Aktar</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => emptyFileInputRef.current?.click()}
                  className="min-h-[40px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  <span>JSON yedeğini içe aktar</span>
                </button>
              )}
            </div>
          </div>
        )}

        {!isInitialLoading && !state.hasSeenCustomPeriodNotice && (
          <div
            role="status"
            className="rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm"
          >
            <div className="flex items-start sm:items-center gap-2.5 text-sm text-teal-950 dark:text-teal-100">
              <CalendarRange
                className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5 sm:mt-0"
                aria-hidden="true"
              />
              <span>
                Bakiye dönemi artık her ayın 15&apos;inde başlıyor. Ayarlardan değiştirebilirsin.
              </span>
            </div>
            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <button
                type="button"
                onClick={() => {
                  dismissCustomPeriodNotice();
                  setSettingsOpen(true);
                }}
                className="min-h-[36px] px-3 rounded-xl border border-teal-300 dark:border-teal-700 bg-white dark:bg-slate-900 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-100/50 dark:hover:bg-teal-900/40"
              >
                Ayarları Aç
              </button>
              <button
                type="button"
                onClick={dismissCustomPeriodNotice}
                aria-label="Dönem bilgisini kapat"
                className="min-h-[36px] px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold"
              >
                Anladım
              </button>
            </div>
          </div>
        )}

        {isInitialLoading ? (
          <div className="space-y-4" aria-busy="true" aria-label="Ortak veriler yükleniyor">
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4 animate-pulse">
              <div className="flex items-center justify-between">
                <div className="h-5 w-40 rounded-lg bg-slate-200 dark:bg-slate-800" />
                <div className="h-8 w-28 rounded-xl bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-10 w-52 rounded-xl bg-slate-200 dark:bg-slate-800" />
              <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800" />
            </div>
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 text-teal-600 animate-spin" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Ortak finans verileri senkronize ediliyor...
              </p>
            </div>
          </div>
        ) : (
          <>
            {activeTab === "overview" && (
              <OverviewTab
                expenses={state.expenses}
                categories={state.categories}
                budgets={state.budgets}
                balanceStartDay={state.balanceStartDay}
                useCustomPeriodForMonthlyViews={state.useCustomPeriodForMonthlyViews}
                monthlyBalances={state.monthlyBalances}
                extraIncomes={state.extraIncomes}
                onSetMonthlyBalance={setMonthlyBalance}
                onAddExtraIncome={addExtraIncome}
                onUpdateExtraIncome={updateExtraIncome}
                onDeleteExtraIncome={deleteExtraIncome}
                onResetPeriodBalance={resetPeriodBalanceData}
                onAddExpense={openAddExpenseModal}
                onSelectExpense={(exp) => setDetailExpense(exp)}
                onOpenCategoriesBudgets={openCategoriesBudgets}
                onLoadSampleData={loadSampleData}
                onGoToExpenses={() => setActiveTab("expenses")}
                onEnsureDateRange={ensureDateRangeLoaded}
                isLoadingMoreHistory={isLoadingMoreHistory}
              />
            )}

            {activeTab === "expenses" && (
              <ExpensesTab
                expenses={state.expenses}
                categories={state.categories}
                currentUid={user.uid}
                currentEmail={user.email ?? undefined}
                isAllHistoryLoaded={isAllHistoryLoaded}
                isLoadingMoreHistory={isLoadingMoreHistory}
                onEnsureDateRange={ensureDateRangeLoaded}
                onLoadAllHistory={loadAllHistory}
                onAddExpense={openAddExpenseModal}
                onEditExpense={openEditExpenseModal}
                onDeleteExpense={deleteExpense}
                onSelectExpense={(exp) => setDetailExpense(exp)}
              />
            )}

            {activeTab === "scan" && (
              <ReceiptScanTab
                categories={state.categories}
                balanceStartDay={state.balanceStartDay}
                onSaveSingleExpense={addExpense}
                onSaveSplitExpenses={addMultipleExpenses}
                onOpenManualEntry={openAddExpenseModal}
                onDoneNavigateToExpenses={() => setActiveTab("expenses")}
              />
            )}

            {activeTab === "savings" && (
              <SavingsTab
                savings={state.savings}
                onAddGold={addGoldHolding}
                onUpdateGold={updateGoldHolding}
                onDeleteGold={deleteGoldHolding}
                onAddFx={addFxHolding}
                onUpdateFx={updateFxHolding}
                onDeleteFx={deleteFxHolding}
                onAddCash={addCashHolding}
                onUpdateCash={updateCashHolding}
                onDeleteCash={deleteCashHolding}
                onApplyFetchedRates={applyFetchedRates}
              />
            )}
          </>
        )}
      </main>

      {/* Undo / Notification Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-slate-900 dark:bg-slate-800 text-white px-4 py-3 shadow-xl border border-slate-700 flex items-center justify-between gap-3"
        >
          <span className="text-sm font-medium truncate">{toast.message}</span>
          <div className="flex items-center gap-1 shrink-0">
            {toast.deletedExpense && (
              <button
                type="button"
                onClick={undoLastDelete}
                className="min-h-[36px] px-3 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Geri al</span>
              </button>
            )}
            <button
              type="button"
              onClick={dismissToast}
              aria-label="Bildirimi kapat"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Fixed Bottom Navigation (4 Main Tabs) */}
      <nav
        aria-label="Ana gezinme"
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="max-w-2xl mx-auto grid grid-cols-4 h-16">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                aria-current={active ? "page" : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? "text-teal-600 dark:text-teal-400"
                    : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      <ExpenseFormModal
        isOpen={expenseFormOpen}
        onClose={() => {
          setExpenseFormOpen(false);
          setEditingExpense(null);
        }}
        categories={state.categories}
        balanceStartDay={state.balanceStartDay}
        editingExpense={editingExpense}
        onSave={handleSaveExpenseForm}
      />

      <ExpenseDetailModal
        expense={detailExpense}
        category={detailExpense ? categoryMap.get(detailExpense.categoryId) : undefined}
        currentUid={user.uid}
        currentEmail={user.email ?? undefined}
        onClose={() => setDetailExpense(null)}
        onEdit={(exp) => openEditExpenseModal(exp)}
        onRequestDelete={(exp) => deleteExpense(exp.id)}
      />

      <CategoryBudgetModal
        isOpen={catBudgetModalOpen}
        onClose={() => setCatBudgetModalOpen(false)}
        categories={state.categories}
        budgets={state.budgets}
        initialSection={catBudgetSection}
        onAddCategory={addCategory}
        onUpdateCategory={updateCategory}
        onDeleteCategory={deleteCategory}
        onSetBudget={setCategoryBudget}
      />

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={state}
        hasExistingCloudData={hasExistingCloudData}
        isAllHistoryLoaded={isAllHistoryLoaded}
        onLoadAllHistory={loadAllHistory}
        userEmail={user.email ?? undefined}
        userName={currentUserDisplayName}
        onSignOut={signOutUser}
        onSetTheme={setTheme}
        onSetBalanceStartDay={setBalanceStartDay}
        onSetUseCustomPeriodForMonthlyViews={setUseCustomPeriodForMonthlyViews}
        onImportJson={importJsonData}
        onLoadSampleData={loadSampleData}
        onResetAllData={resetAllData}
        onOpenCategoriesBudgets={() => openCategoriesBudgets("categories")}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthGate>{(user) => <AuthenticatedApp user={user} />}</AuthGate>
    </ErrorBoundary>
  );
}
