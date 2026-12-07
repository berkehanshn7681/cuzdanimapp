import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Loader2,
  LogOut,
  Moon,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  X,
} from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";
import type { Expense, ExtraIncome, FinanceDataState, ThemeMode } from "../types/finance";
import {
  MAX_BALANCE_START_DAY,
  MIN_BALANCE_START_DAY,
  getCurrentPeriodKey,
  getPeriodRange,
} from "../utils/balancePeriod";
import { expensesToCsv, toIsoDateString } from "../utils/formatters";
import { parseFinanceBackupJson } from "../utils/syncHelpers";
import { PWAInstallButton } from "./PWAInstallButton";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  state: FinanceDataState;
  hasExistingCloudData: boolean;
  isAllHistoryLoaded: boolean;
  onLoadAllHistory: () => Promise<{
    allExpenses: Expense[];
    allExtraIncomes: ExtraIncome[];
  }>;
  userEmail?: string;
  userName?: string;
  onSignOut: () => Promise<void> | void;
  onSetTheme: (theme: ThemeMode) => void;
  onSetBalanceStartDay: (day: number) => void;
  onSetUseCustomPeriodForMonthlyViews: (enabled: boolean) => void;
  onImportJson: (
    raw: string,
    mode?: "merge" | "replace"
  ) => Promise<{ ok: boolean; error?: string; addedCount?: number }>;
  onLoadSampleData: () => void;
  onResetAllData: () => void;
  onOpenCategoriesBudgets: () => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  state,
  hasExistingCloudData,
  isAllHistoryLoaded,
  onLoadAllHistory,
  userEmail,
  userName,
  onSignOut,
  onSetTheme,
  onSetBalanceStartDay,
  onSetUseCustomPeriodForMonthlyViews,
  onImportJson,
  onLoadSampleData,
  onResetAllData,
  onOpenCategoriesBudgets,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { isInstallable, isInstalled, isIOS } = usePWAInstall();
  const [importFeedback, setImportFeedback] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    raw: string;
    expenseCount: number;
    incomeCount: number;
    balanceCount: number;
    savingsCount: number;
  } | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [confirmSample, setConfirmSample] = useState(false);
  const [resetStep, setResetStep] = useState<0 | 1 | 2>(0);
  const [pendingStartDay, setPendingStartDay] = useState<number | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setPendingStartDay(null);
      setResetStep(0);
      setConfirmSample(false);
      setPendingImport(null);
      setImportFeedback(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const previewDay = pendingStartDay ?? state.balanceStartDay;
  const activePreviewRange = getPeriodRange(
    getCurrentPeriodKey(previewDay, new Date()),
    previewDay
  );
  const dayOptions = Array.from(
    { length: MAX_BALANCE_START_DAY - MIN_BALANCE_START_DAY + 1 },
    (_, i) => MIN_BALANCE_START_DAY + i
  );

  const downloadBlob = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = async () => {
    setIsExporting(true);
    try {
      let exportState = state;
      if (!isAllHistoryLoaded) {
        const { allExpenses, allExtraIncomes } = await onLoadAllHistory();
        exportState = {
          ...state,
          expenses: allExpenses,
          extraIncomes: allExtraIncomes,
        };
      }
      const dateTag = toIsoDateString(new Date());
      downloadBlob(
        JSON.stringify(exportState, null, 2),
        `cuzdanim-yedek-${dateTag}.json`,
        "application/json"
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCsv = async () => {
    setIsExporting(true);
    try {
      let allExpenses = state.expenses;
      if (!isAllHistoryLoaded) {
        const loaded = await onLoadAllHistory();
        allExpenses = loaded.allExpenses;
      }
      const dateTag = toIsoDateString(new Date());
      const csv = expensesToCsv(allExpenses, state.categories);
      downloadBlob(csv, `cuzdanim-harcamalar-${dateTag}.csv`, "text/csv;charset=utf-8");
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileImport = async (file?: File) => {
    if (!file) return;
    setImportFeedback(null);
    const text = await file.text();
    const parsed = parseFinanceBackupJson(text);
    if (!parsed.ok || !parsed.data) {
      setPendingImport(null);
      setImportFeedback(parsed.error ?? "Geçersiz yedek dosyası.");
      return;
    }
    setPendingImport({
      raw: text,
      expenseCount: parsed.data.expenses.length,
      incomeCount: parsed.data.extraIncomes.length,
      balanceCount: Object.keys(parsed.data.monthlyBalances).length,
      savingsCount:
        parsed.data.savings.gold.length +
        parsed.data.savings.fx.length +
        parsed.data.savings.cash.length,
    });
  };

  const handleConfirmImport = async (mode: "merge" | "replace") => {
    if (!pendingImport) return;
    setIsImporting(true);
    try {
      const res = await onImportJson(pendingImport.raw, mode);
      if (!res.ok) {
        setImportFeedback(res.error ?? "İçe aktarma başarısız.");
      } else {
        setImportFeedback(
          mode === "replace"
            ? "Yedek verileri ortak hesabın üzerine yazılarak aktarıldı."
            : "Yedek verileri çift kayıt olmadan ortak hesaba birleştirildi."
        );
        setPendingImport(null);
      }
    } finally {
      setIsImporting(false);
    }
  };

  const handleSignOutClick = async () => {
    setIsSigningOut(true);
    try {
      await onSignOut();
      onClose();
    } finally {
      setIsSigningOut(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="settings-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Ayarlar ve Veri Yönetimi
          </h2>
          <button
            type="button"
            onClick={() => {
              setResetStep(0);
              onClose();
            }}
            aria-label="Ayarları kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5 space-y-6">
          {/* Account & Sign Out */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Ortak Hesap ve Oturum
            </h3>
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {userName || "Ortak Kullanıcı"}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {userEmail || "Yetkili Google Hesabı"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOutClick()}
                disabled={isSigningOut}
                className="min-h-[40px] px-3.5 rounded-xl border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors"
              >
                {isSigningOut ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Çıkış Yap</span>
              </button>
            </div>
          </div>

          {/* PWA Install Section */}
          {(isInstallable || isIOS || isInstalled) && (
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                Telefon Ana Ekranına Ekleme
              </h3>
              {isInstalled ? (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Cüzdanım bu cihaza uygulama olarak yüklenmiş.</span>
                </div>
              ) : (
                <PWAInstallButton />
              )}
            </div>
          )}

          {/* Theme */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Görünüm Teması
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onSetTheme("light")}
                aria-pressed={state.theme === "light"}
                className={`min-h-[48px] px-4 rounded-xl border font-medium text-sm flex items-center justify-center gap-2 transition-colors ${
                  state.theme === "light"
                    ? "border-teal-600 bg-teal-50 text-teal-900"
                    : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                <Sun className="w-4 h-4" />
                <span>Açık Tema</span>
              </button>
              <button
                type="button"
                onClick={() => onSetTheme("dark")}
                aria-pressed={state.theme === "dark"}
                className={`min-h-[48px] px-4 rounded-xl border font-medium text-sm flex items-center justify-center gap-2 transition-colors ${
                  state.theme === "dark"
                    ? "border-teal-500 bg-teal-950/60 text-teal-100"
                    : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                <Moon className="w-4 h-4" />
                <span>Koyu Tema</span>
              </button>
            </div>
          </div>

          {/* Balance Period Settings */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Bakiye Dönemi Ayarları
            </h3>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <label
                  htmlFor="balance-start-day-select"
                  className="text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center gap-2"
                >
                  <CalendarRange className="w-4 h-4 text-teal-600 shrink-0" aria-hidden="true" />
                  <span>Bakiye dönemi başlangıç günü</span>
                </label>
                <select
                  id="balance-start-day-select"
                  value={previewDay}
                  onChange={(e) => {
                    const nextDay = Number(e.target.value);
                    if (nextDay === state.balanceStartDay) {
                      setPendingStartDay(null);
                    } else {
                      setPendingStartDay(nextDay);
                    }
                  }}
                  className="min-h-[42px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm font-semibold font-mono-num text-slate-900 dark:text-slate-100"
                >
                  {dayOptions.map((day) => (
                    <option key={day} value={day}>
                      Her ayın {day}&apos;i
                    </option>
                  ))}
                </select>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aktif dönem aralığı:{" "}
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {activePreviewRange.label}
                </span>
              </p>

              {pendingStartDay !== null && pendingStartDay !== state.balanceStartDay && (
                <div
                  role="alertdialog"
                  aria-label="Dönem başlangıç günü değişim onayı"
                  className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3 space-y-2.5"
                >
                  <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                    Dönem sınırları değişecek, bakiyeler yeni aralığa göre yeniden hesaplanacak.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingStartDay(null)}
                      className="flex-1 min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSetBalanceStartDay(pendingStartDay);
                        setPendingStartDay(null);
                      }}
                      className="flex-1 min-h-[38px] rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold"
                    >
                      Onayla
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100 block">
                    Aylık görünümlerde de bu dönemi kullan
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Açıkken Özet sekmesindeki aylık grafik, toplamlar ve kategori limitleri bakiye döneminle aynı aralığı kullanır.
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.useCustomPeriodForMonthlyViews}
                  aria-label="Aylık görünümlerde de bu dönemi kullan"
                  onClick={() =>
                    onSetUseCustomPeriodForMonthlyViews(!state.useCustomPeriodForMonthlyViews)
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    state.useCustomPeriodForMonthlyViews
                      ? "bg-teal-600"
                      : "bg-slate-300 dark:bg-slate-700"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                      state.useCustomPeriodForMonthlyViews ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>

          {/* Categories & Budgets */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Kategoriler ve Bütçe Limitleri
            </h3>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCategoriesBudgets();
              }}
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center justify-between"
            >
              <span className="flex items-center gap-2.5">
                <FolderKanban className="w-4 h-4 text-teal-600" />
                <span>Kategorileri ve Bütçeleri Yönet</span>
              </span>
              <span className="text-xs text-slate-500">{state.categories.length} kategori</span>
            </button>
          </div>

          {/* Export / Import */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Yedekleme ve Dışa Aktarma
            </h3>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleFileImport(e.target.files?.[0]);
                e.target.value = "";
              }}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleExportJson()}
                className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {isExporting ? (
                  <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
                ) : (
                  <Download className="w-4 h-4 text-teal-600" />
                )}
                <span>JSON Dışa Aktar</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 flex items-center justify-center gap-2"
              >
                <Upload className="w-4 h-4 text-blue-600" />
                <span>JSON İçe Aktar</span>
              </button>
            </div>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleExportCsv()}
              className="w-full min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isExporting ? (
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
              ) : (
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              )}
              <span>Harcamaları CSV Olarak Dışa Aktar</span>
            </button>

            {pendingImport && (
              <div
                role="alertdialog"
                aria-label="JSON yedek içe aktarma onayı"
                className="rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3.5 space-y-3"
              >
                <p className="text-xs font-medium text-amber-900 dark:text-amber-200">
                  Seçilen yedekte <strong>{pendingImport.expenseCount} harcama</strong>,{" "}
                  <strong>{pendingImport.incomeCount} ek gelir</strong>,{" "}
                  <strong>{pendingImport.balanceCount} dönem bakiyesi</strong> ve{" "}
                  <strong>{pendingImport.savingsCount} birikim</strong> bulundu.{" "}
                  {hasExistingCloudData && (
                    <strong>Bu işlem iki kişinin ortak verilerini etkiler.</strong>
                  )}
                </p>

                {hasExistingCloudData ? (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => void handleConfirmImport("merge")}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Birleştir (Çift Kayıtları Atla)</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={() => setPendingImport(null)}
                        className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                      >
                        Vazgeç
                      </button>
                      <button
                        type="button"
                        disabled={isImporting}
                        onClick={() => void handleConfirmImport("replace")}
                        className="flex-1 min-h-[38px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                      >
                        {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Üzerine Yaz</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => setPendingImport(null)}
                      className="flex-1 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={() => void handleConfirmImport("merge")}
                      className="flex-1 min-h-[38px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      {isImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Ortak Hesaba Aktar</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {importFeedback && (
              <p className="text-xs font-medium text-teal-700 dark:text-teal-400">
                {importFeedback}
              </p>
            )}
          </div>

          {/* Sample Data */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              Hızlı Deneme
            </h3>
            {!confirmSample ? (
              <button
                type="button"
                onClick={() => setConfirmSample(true)}
                className="w-full min-h-[48px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-medium text-slate-900 dark:text-slate-100 flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4 text-amber-500" />
                <span>Örnek veri yükle</span>
              </button>
            ) : (
              <div
                role="alertdialog"
                aria-label="Örnek veri yükleme onayı"
                className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 space-y-3"
              >
                <p className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
                  Mevcut veriler örnek verilerle değiştirilecek.{" "}
                  <strong>Bu işlem iki kişinin ortak verilerini etkiler.</strong> Onaylıyor musunuz?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSample(false)}
                    className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmSample(false);
                      onLoadSampleData();
                      onClose();
                    }}
                    className="flex-1 min-h-[40px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                  >
                    Evet, Yükle
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Two-step Reset */}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            {resetStep === 0 && (
              <button
                type="button"
                onClick={() => setResetStep(1)}
                className="w-full min-h-[48px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>Tüm verileri sıfırla</span>
              </button>
            )}

            {resetStep === 1 && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 space-y-3">
                <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
                  <p>
                    1. Onay: Tüm harcamalar, aylık bakiyeler, ek gelirler, özel kategoriler, bütçeler ve birikim kayıtları silinecek.{" "}
                    <strong>Bu işlem iki kişinin ortak verilerini etkiler.</strong> Devam etmek istiyor musunuz?
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setResetStep(0)}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetStep(2)}
                    className="flex-1 min-h-[42px] rounded-xl bg-amber-600 text-white text-xs font-semibold"
                  >
                    Devam Et
                  </button>
                </div>
              </div>
            )}

            {resetStep === 2 && (
              <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 space-y-3">
                <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">
                  2. ve Son Onay: Bu işlem geri alınamaz! Bu işlem iki kişinin ortak verilerini etkiler. Tüm veriler kalıcı olarak sıfırlansın mı?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setResetStep(0)}
                    className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium"
                  >
                    İptal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAllData();
                      setResetStep(0);
                      onClose();
                    }}
                    className="flex-1 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold"
                  >
                    Evet, Kalıcı Olarak Sıfırla
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
