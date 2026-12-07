import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  Wallet,
} from "lucide-react";
import type {
  Expense,
  ExtraIncome,
  MonthlyBalanceConfig,
} from "../types/finance";
import { calculateMonthlyBalanceSummary } from "../utils/balance";
import { getCurrentPeriodKey, getPeriodRange, shiftPeriod } from "../utils/balancePeriod";
import { formatCurrencyTry } from "../utils/formatters";
import { BalanceForm } from "./BalanceForm";
import { ExtraIncomeList, ExtraIncomeModal } from "./ExtraIncomeList";

interface BalanceCardProps {
  balanceStartDay: number;
  monthlyBalances: Record<string, MonthlyBalanceConfig>;
  extraIncomes: ExtraIncome[];
  expenses: Expense[];
  onSetMonthlyBalance: (
    monthKey: string,
    startingBalance: number,
    carryOverFromPrev: boolean,
    note?: string
  ) => void;
  onAddExtraIncome: (input: Omit<ExtraIncome, "id" | "createdAt">) => void;
  onUpdateExtraIncome: (
    id: string,
    patch: Partial<Omit<ExtraIncome, "id" | "createdAt">>
  ) => void;
  onDeleteExtraIncome: (id: string) => void;
  onResetPeriod: (periodKey: string) => void;
  onEnsureDateRange?: (startIso: string) => void | Promise<void>;
}

export function BalanceCard({
  balanceStartDay,
  monthlyBalances,
  extraIncomes,
  expenses,
  onSetMonthlyBalance,
  onAddExtraIncome,
  onUpdateExtraIncome,
  onDeleteExtraIncome,
  onResetPeriod,
  onEnsureDateRange,
}: BalanceCardProps) {
  const [selectedPeriodKey, setSelectedPeriodKey] = useState(() =>
    getCurrentPeriodKey(balanceStartDay, new Date())
  );
  const [balanceFormOpen, setBalanceFormOpen] = useState(false);
  const [incomeModalOpen, setIncomeModalOpen] = useState(false);
  const [editingIncome, setEditingIncome] = useState<ExtraIncome | null>(null);
  const [showExtraList, setShowExtraList] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  useEffect(() => {
    setSelectedPeriodKey(getCurrentPeriodKey(balanceStartDay, new Date()));
    setConfirmResetOpen(false);
  }, [balanceStartDay]);

  useEffect(() => {
    const prevKey = shiftPeriod(selectedPeriodKey, -1);
    const prevRange = getPeriodRange(prevKey, balanceStartDay);
    void onEnsureDateRange?.(prevRange.startIso);
  }, [selectedPeriodKey, balanceStartDay, onEnsureDateRange]);

  const summary = useMemo(
    () =>
      calculateMonthlyBalanceSummary(
        selectedPeriodKey,
        monthlyBalances,
        extraIncomes,
        expenses,
        new Date(),
        balanceStartDay
      ),
    [selectedPeriodKey, monthlyBalances, extraIncomes, expenses, balanceStartDay]
  );

  const handleOpenAddIncome = () => {
    setEditingIncome(null);
    setIncomeModalOpen(true);
  };

  const handleOpenEditIncome = (inc: ExtraIncome) => {
    setEditingIncome(inc);
    setIncomeModalOpen(true);
  };

  const handleSaveIncome = (
    data: Omit<ExtraIncome, "id" | "createdAt">,
    editingId?: string
  ) => {
    if (editingId) {
      onUpdateExtraIncome(editingId, data);
    } else {
      onAddExtraIncome(data);
    }
    setShowExtraList(true);
  };

  const remainingColorClass =
    summary.status === "exceeded"
      ? "text-rose-600 dark:text-rose-400"
      : summary.status === "warning"
      ? "text-amber-600 dark:text-amber-400"
      : "text-slate-900 dark:text-slate-100";

  const progressBarColorClass =
    summary.status === "exceeded"
      ? "bg-rose-500"
      : summary.status === "warning"
      ? "bg-amber-500"
      : "bg-teal-600 dark:bg-teal-500";

  const formattedCarryOver =
    summary.carryOverAmount < 0
      ? `−${formatCurrencyTry(Math.abs(summary.carryOverAmount))}`
      : summary.carryOverAmount > 0
      ? `+${formatCurrencyTry(summary.carryOverAmount)}`
      : formatCurrencyTry(0);

  const hasExtraIncomes = summary.extraIncomes.length > 0;
  const canResetPeriod = summary.hasBalanceConfig || hasExtraIncomes;

  return (
    <>
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
        {/* Card Header: Title + Period Navigator */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Aylık Bakiye
                </h2>
                {summary.isCurrentPeriod && (
                  <>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                      ·
                    </span>
                    <span className="text-xs font-semibold text-teal-600 dark:text-teal-400">
                      Şu anki dönem
                    </span>
                  </>
                )}
              </div>
              {summary.config?.note && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {summary.config.note}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 rounded-2xl px-1.5 py-1">
            <button
              type="button"
              onClick={() => {
                setConfirmResetOpen(false);
                setSelectedPeriodKey((k) => shiftPeriod(k, -1));
              }}
              aria-label="Önceki dönem"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 px-2 text-center min-w-[168px] whitespace-nowrap">
              {summary.periodLabel}
            </span>
            <button
              type="button"
              onClick={() => {
                setConfirmResetOpen(false);
                setSelectedPeriodKey((k) => shiftPeriod(k, 1));
              }}
              aria-label="Sonraki dönem"
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Period Countdown / Status Line (hidden for future periods) */}
        {(summary.isCurrentPeriod || summary.isPastPeriod) && (
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            <span>
              {summary.isCurrentPeriod
                ? `Dönemin bitmesine ${summary.daysLeftInPeriod} gün kaldı`
                : "Dönem tamamlandı"}
            </span>
          </div>
        )}

        {/* Unconfigured Period State */}
        {!summary.hasBalanceConfig ? (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="space-y-1">
                <p className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Bu dönem için bakiye girilmedi
                </p>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  {summary.periodLabel} dönemi başlangıç bakiyenizi belirleyerek kalan tutarınızı harcamalarınıza göre otomatik takip edebilirsiniz.
                </p>
                {(summary.totalExpenses > 0 || summary.extraIncomesTotal > 0) && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 pt-1">
                    Bu dönemde{" "}
                    <span className="font-semibold font-mono-num">
                      {formatCurrencyTry(summary.totalExpenses)}
                    </span>{" "}
                    harcama
                    {summary.extraIncomesTotal > 0 && (
                      <>
                        {" · "}
                        <span className="font-semibold font-mono-num text-emerald-600 dark:text-emerald-400">
                          +{formatCurrencyTry(summary.extraIncomesTotal)}
                        </span>{" "}
                        ek gelir
                      </>
                    )}{" "}
                    kayıtlı.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setBalanceFormOpen(true)}
                  className="min-h-[44px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Bakiye Gir</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenAddIncome}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Plus className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <span>Ek gelir ekle</span>
                </button>
              </div>
            </div>

            {hasExtraIncomes && (
              <ExtraIncomeList
                incomes={summary.extraIncomes}
                onAddClick={handleOpenAddIncome}
                onEditIncome={handleOpenEditIncome}
                onDeleteIncome={onDeleteExtraIncome}
              />
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Overdrawn Alert Banner */}
            {summary.isOverdrawn && (
              <div
                role="alert"
                className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/80 px-4 py-3 flex items-center gap-2.5 text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span className="text-sm font-semibold">Bakiyeni aştın</span>
                <span aria-hidden="true" className="text-rose-300 dark:text-rose-700">
                  ·
                </span>
                <span className="text-xs sm:text-sm font-mono-num font-bold">
                  {formatCurrencyTry(summary.remainingBalance)}
                </span>
              </div>
            )}

            {/* Main Hero Remaining Balance + Action Buttons */}
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Kalan Bakiye
                </span>
                <p
                  className={`mt-1 text-3xl sm:text-4xl font-extrabold font-display tabular-nums tracking-tight ${remainingColorClass}`}
                >
                  {formatCurrencyTry(summary.remainingBalance)}
                </p>

                {summary.carryOverEnabled && (
                  <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                    Önceki dönemden devreden:{" "}
                    <span
                      className={`font-semibold font-mono-num ${
                        summary.carryOverAmount < 0
                          ? "text-rose-600 dark:text-rose-400"
                          : summary.carryOverAmount > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {formattedCarryOver}
                    </span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setBalanceFormOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Bakiye Gir / Düzenle</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenAddIncome}
                  className="min-h-[44px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Ek gelir ekle</span>
                </button>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400">
                  Harcanan oran
                </span>
                <span
                  className={`font-bold font-mono-num ${
                    summary.status === "exceeded"
                      ? "text-rose-600 dark:text-rose-400"
                      : summary.status === "warning"
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-slate-700 dark:text-slate-300"
                  }`}
                >
                  %{summary.spentPercentage} harcandı
                </span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={Math.min(100, summary.spentPercentage)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Dönem bakiyesi harcanan oranı"
                className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ${progressBarColorClass}`}
                  style={{ width: `${Math.min(100, summary.spentPercentage)}%` }}
                />
              </div>
            </div>

            {/* Breakdown Metrics Grid */}
            <div
              className={`grid grid-cols-2 ${
                summary.extraIncomesTotal > 0 ? "sm:grid-cols-3" : "sm:grid-cols-2"
              } gap-3 pt-1`}
            >
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  Başlangıç Bakiyesi
                </span>
                <span className="text-sm sm:text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                  {formatCurrencyTry(summary.startingBalance)}
                </span>
              </div>

              {summary.extraIncomesTotal > 0 && (
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block">
                    Ek Gelirler Toplamı
                  </span>
                  <span className="text-sm sm:text-base font-bold font-mono-num text-emerald-600 dark:text-emerald-400">
                    +{formatCurrencyTry(summary.extraIncomesTotal)}
                  </span>
                </div>
              )}

              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/50 px-3.5 py-2.5">
                <span className="text-xs text-slate-500 dark:text-slate-400 block">
                  Bu Dönem Toplam Harcama
                </span>
                <span className="text-sm sm:text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                  {formatCurrencyTry(summary.totalExpenses)}
                </span>
              </div>
            </div>

            {/* Daily Spendable Info Row (hidden if balance <= 0 or period is in the past) */}
            {summary.dailySpendable !== null && (
              <div className="flex items-center justify-between gap-2 rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-100 dark:border-teal-900/50 px-3.5 py-2.5 text-xs sm:text-sm">
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <CalendarClock
                    className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0"
                    aria-hidden="true"
                  />
                  <span>Günlük harcanabilir tutar</span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    ({summary.daysLeftInPeriod} gün)
                  </span>
                </div>
                <span className="font-bold font-mono-num text-teal-700 dark:text-teal-300 shrink-0">
                  {formatCurrencyTry(summary.dailySpendable)}
                </span>
              </div>
            )}

            {/* Extra Incomes Toggle / List + Period Reset Trigger */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div>
                {hasExtraIncomes && (
                  <button
                    type="button"
                    onClick={() => setShowExtraList((s) => !s)}
                    className="min-h-[38px] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 inline-flex items-center gap-1.5 transition-colors"
                  >
                    {showExtraList ? (
                      <>
                        <ChevronUp className="w-4 h-4" aria-hidden="true" />
                        <span>Ek gelir listesini gizle</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" aria-hidden="true" />
                        <span>
                          Ek gelirleri yönet ({summary.extraIncomes.length})
                        </span>
                      </>
                    )}
                  </button>
                )}
              </div>

              {canResetPeriod && !confirmResetOpen && (
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-1.5 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Dönemi sıfırla</span>
                </button>
              )}
            </div>

            {hasExtraIncomes && showExtraList && (
              <ExtraIncomeList
                incomes={summary.extraIncomes}
                onAddClick={handleOpenAddIncome}
                onEditIncome={handleOpenEditIncome}
                onDeleteIncome={onDeleteExtraIncome}
              />
            )}

            {confirmResetOpen && (
              <div
                role="alertdialog"
                aria-labelledby="reset-period-title"
                className="rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 p-4 space-y-3"
              >
                <div className="space-y-1">
                  <p
                    id="reset-period-title"
                    className="text-sm font-bold text-rose-900 dark:text-rose-100"
                  >
                    {summary.shortLabel} dönemi sıfırlanacak
                  </p>
                  <p className="text-xs text-rose-700 dark:text-rose-300">
                    Bu döneme ait başlangıç bakiyesi, devir tercihi, not ve ek gelir kayıtları silinecek. Harcama kayıtlarınız silinmez.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmResetOpen(false)}
                    className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onResetPeriod(summary.periodKey);
                      setConfirmResetOpen(false);
                    }}
                    className="flex-1 min-h-[40px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                  >
                    Evet, Dönemi Sıfırla
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Balance Entry / Edit Modal */}
      <BalanceForm
        isOpen={balanceFormOpen}
        monthKey={selectedPeriodKey}
        balanceStartDay={balanceStartDay}
        monthlyBalances={monthlyBalances}
        extraIncomes={extraIncomes}
        expenses={expenses}
        onClose={() => setBalanceFormOpen(false)}
        onSave={onSetMonthlyBalance}
      />

      {/* Extra Income Add / Edit Modal */}
      <ExtraIncomeModal
        isOpen={incomeModalOpen}
        monthKey={selectedPeriodKey}
        balanceStartDay={balanceStartDay}
        editingIncome={editingIncome}
        onClose={() => {
          setIncomeModalOpen(false);
          setEditingIncome(null);
        }}
        onSave={handleSaveIncome}
      />
    </>
  );
}
