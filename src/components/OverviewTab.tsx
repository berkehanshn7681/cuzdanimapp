import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  BudgetMap,
  Category,
  Expense,
  ExtraIncome,
  MonthlyBalanceConfig,
  PeriodType,
} from "../types/finance";
import {
  buildCategoryBreakdown,
  calculatePeriodDelta,
  filterAndSortExpenses,
} from "../utils/calculations";
import {
  formatAmountCompact,
  formatCurrencyTry,
  formatDateTr,
} from "../utils/formatters";
import {
  buildTimeSeriesForPeriod,
  getExpensesInRange,
  getPeriodRange,
} from "../utils/period";
import { BalanceCard } from "./BalanceCard";
import { CategoryIcon } from "./CategoryIcon";

const PERIOD_OPTIONS: Array<{ key: PeriodType; label: string }> = [
  { key: "daily", label: "Günlük" },
  { key: "weekly", label: "Haftalık" },
  { key: "monthly", label: "Aylık" },
  { key: "yearly", label: "Yıllık" },
];

interface OverviewTabProps {
  expenses: Expense[];
  categories: Category[];
  budgets: BudgetMap;
  balanceStartDay: number;
  useCustomPeriodForMonthlyViews: boolean;
  monthlyBalances: Record<string, MonthlyBalanceConfig>;
  extraIncomes: ExtraIncome[];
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
  onResetPeriodBalance: (periodKey: string) => void;
  onAddExpense: () => void;
  onSelectExpense: (expense: Expense) => void;
  onOpenCategoriesBudgets: (section: "categories" | "budgets") => void;
  onLoadSampleData: () => void;
  onGoToExpenses: () => void;
  onEnsureDateRange?: (startIso: string) => void | Promise<void>;
  isLoadingMoreHistory?: boolean;
}

export function OverviewTab({
  expenses,
  categories,
  budgets,
  balanceStartDay,
  useCustomPeriodForMonthlyViews,
  monthlyBalances,
  extraIncomes,
  onSetMonthlyBalance,
  onAddExtraIncome,
  onUpdateExtraIncome,
  onDeleteExtraIncome,
  onResetPeriodBalance,
  onAddExpense,
  onSelectExpense,
  onOpenCategoriesBudgets,
  onLoadSampleData,
  onGoToExpenses,
  onEnsureDateRange,
  isLoadingMoreHistory,
}: OverviewTabProps) {
  const [period, setPeriod] = useState<PeriodType>("monthly");
  const [offset, setOffset] = useState(0);
  const [confirmSampleOpen, setConfirmSampleOpen] = useState(false);

  const monthlyStartDay = useCustomPeriodForMonthlyViews ? balanceStartDay : 1;

  useEffect(() => {
    setOffset(0);
  }, [monthlyStartDay]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const currentRange = useMemo(
    () => getPeriodRange(period, offset, new Date(), monthlyStartDay),
    [period, offset, monthlyStartDay]
  );
  const previousRange = useMemo(
    () => getPeriodRange(period, offset - 1, new Date(), monthlyStartDay),
    [period, offset, monthlyStartDay]
  );
  const currentMonthRange = useMemo(
    () => getPeriodRange("monthly", 0, new Date(), monthlyStartDay),
    [monthlyStartDay]
  );

  useEffect(() => {
    void onEnsureDateRange?.(previousRange.startIso);
  }, [previousRange.startIso, onEnsureDateRange]);

  const periodExpenses = useMemo(
    () => getExpensesInRange(expenses, currentRange),
    [expenses, currentRange]
  );
  const previousExpenses = useMemo(
    () => getExpensesInRange(expenses, previousRange),
    [expenses, previousRange]
  );
  const currentMonthExpenses = useMemo(
    () => getExpensesInRange(expenses, currentMonthRange),
    [expenses, currentMonthRange]
  );

  const totalSpend = useMemo(
    () => Math.round(periodExpenses.reduce((s, e) => s + e.amount, 0) * 100) / 100,
    [periodExpenses]
  );
  const prevTotalSpend = useMemo(
    () => Math.round(previousExpenses.reduce((s, e) => s + e.amount, 0) * 100) / 100,
    [previousExpenses]
  );

  const delta = useMemo(
    () => calculatePeriodDelta(totalSpend, prevTotalSpend),
    [totalSpend, prevTotalSpend]
  );

  const breakdown = useMemo(
    () =>
      buildCategoryBreakdown(
        periodExpenses,
        categories,
        budgets,
        currentMonthExpenses
      ),
    [periodExpenses, categories, budgets, currentMonthExpenses]
  );

  const pieData = useMemo(
    () => breakdown.filter((b) => b.total > 0),
    [breakdown]
  );

  const timeSeries = useMemo(
    () => buildTimeSeriesForPeriod(expenses, period, currentRange),
    [expenses, period, currentRange]
  );

  const topCategory = pieData[0] ?? null;
  const dailyAvg = useMemo(() => {
    if (totalSpend <= 0) return 0;
    return Math.round((totalSpend / Math.max(1, currentRange.dayCount)) * 100) / 100;
  }, [totalSpend, currentRange.dayCount]);

  const budgetAlerts = useMemo(
    () =>
      breakdown.filter(
        (b) => b.budgetStatus === "warning" || b.budgetStatus === "exceeded"
      ),
    [breakdown]
  );

  const recentFive = useMemo(
    () => filterAndSortExpenses(expenses, categories, {}).slice(0, 5),
    [expenses, categories]
  );

  const handlePeriodChange = (nextPeriod: PeriodType) => {
    setPeriod(nextPeriod);
    setOffset(0);
  };

  const balanceCardElement = (
    <BalanceCard
      balanceStartDay={balanceStartDay}
      monthlyBalances={monthlyBalances}
      extraIncomes={extraIncomes}
      expenses={expenses}
      onSetMonthlyBalance={onSetMonthlyBalance}
      onAddExtraIncome={onAddExtraIncome}
      onUpdateExtraIncome={onUpdateExtraIncome}
      onDeleteExtraIncome={onDeleteExtraIncome}
      onResetPeriod={onResetPeriodBalance}
      onEnsureDateRange={onEnsureDateRange}
    />
  );

  if (expenses.length === 0) {
    return (
      <section className="space-y-6">
        {balanceCardElement}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-10 text-center shadow-sm">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center mb-4">
            <TrendingUp className="w-7 h-7" aria-hidden="true" />
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 mb-2">
            Henüz harcama kaydınız yok
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md mx-auto mb-6">
            İlk harcamanızı manuel ekleyebilir, fiş tarayabilir veya uygulamayı hemen keşfetmek için örnek verileri yükleyebilirsiniz.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={onAddExpense}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-5 h-5" />
              <span>İlk Harcamayı Ekle</span>
            </button>
            <button
              type="button"
              onClick={() => setConfirmSampleOpen(true)}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-medium flex items-center justify-center gap-2 transition-colors"
            >
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Örnek veri yükle</span>
            </button>
          </div>

          {confirmSampleOpen && (
            <div
              role="alertdialog"
              aria-label="Örnek veri yükleme onayı"
              className="mt-5 max-w-md mx-auto rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-4 text-left space-y-3"
            >
              <p className="text-xs sm:text-sm font-medium text-amber-900 dark:text-amber-200">
                Ortak hesaba örnek veriler yüklenecek.{" "}
                <strong>Bu işlem iki kişinin ortak verilerini etkiler.</strong> Devam etmek istiyor musunuz?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSampleOpen(false)}
                  className="flex-1 min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmSampleOpen(false);
                    onLoadSampleData();
                  }}
                  className="flex-1 min-h-[40px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold"
                >
                  Evet, Yükle
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      {balanceCardElement}

      {/* Period Selector & Navigator */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div
          role="tablist"
          aria-label="Dönem seçimi"
          className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80"
        >
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handlePeriodChange(opt.key)}
                className={`min-h-[40px] px-3 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-2 py-1 shadow-sm">
          <button
            type="button"
            onClick={() => setOffset((o) => o - 1)}
            aria-label="Önceki dönem"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 px-2 text-center min-w-[130px] whitespace-nowrap">
            {currentRange.label}
            {isLoadingMoreHistory ? " · …" : ""}
          </span>
          <button
            type="button"
            onClick={() => setOffset((o) => o + 1)}
            aria-label="Sonraki dönem"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Budget Alert Banner if any warning/exceeded */}
      {budgetAlerts.length > 0 && (
        <div
          role="status"
          className="rounded-2xl bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800/80 p-4 flex items-start justify-between gap-3 shadow-sm"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-semibold text-slate-900 dark:text-slate-100">
                Aylık Bütçe Uyarıları ({budgetAlerts.length})
              </p>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                {budgetAlerts
                  .map((a) => {
                    const pct = Math.round((a.budgetRatio ?? 0) * 100);
                    return `${a.category.name} (%${pct} · ${a.budgetStatus === "exceeded" ? "Limit aşıldı" : "Limite yaklaştı"})`;
                  })
                  .join(" · ")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenCategoriesBudgets("budgets")}
            className="min-h-[36px] px-3 rounded-xl text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/50 shrink-0 whitespace-nowrap"
          >
            Limitleri Düzenle
          </button>
        </div>
      )}

      {/* Hero Total Card + Quick Insights */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Dönem Toplam Harcaması
              </span>
              <button
                type="button"
                onClick={() => onOpenCategoriesBudgets("budgets")}
                className="min-h-[36px] px-2.5 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Bütçeler</span>
              </button>
            </div>
            <p className="mt-2 text-3xl sm:text-4xl font-extrabold font-display tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
              {formatCurrencyTry(totalSpend)}
            </p>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-sm">
            <div className="flex items-center gap-1.5">
              {delta.direction === "up" && (
                <>
                  <ArrowUpRight className="w-4 h-4 text-rose-600 dark:text-rose-400" aria-hidden="true" />
                  <span className="font-semibold font-mono-num text-rose-600 dark:text-rose-400">
                    +%{delta.percent} artış
                  </span>
                </>
              )}
              {delta.direction === "down" && (
                <>
                  <ArrowDownRight className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span className="font-semibold font-mono-num text-emerald-600 dark:text-emerald-400">
                    -%{delta.percent} azalış
                  </span>
                </>
              )}
              {delta.direction === "flat" && (
                <>
                  <Minus className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span className="font-medium text-slate-500 dark:text-slate-400">
                    Değişim yok
                  </span>
                </>
              )}
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Önceki: <span className="font-mono-num">{formatCurrencyTry(prevTotalSpend)}</span>
            </span>
          </div>
        </div>

        {/* 3 Small Insight Cards */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              En Çok Harcama
            </span>
            {topCategory ? (
              <div className="mt-3">
                <div className="flex items-center gap-2">
                  <span
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: topCategory.category.color }}
                  >
                    <CategoryIcon icon={topCategory.category.icon} className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-bold text-slate-900 dark:text-slate-100 truncate">
                    {topCategory.category.name}
                  </span>
                </div>
                <p className="mt-2 text-base font-bold font-mono-num text-slate-900 dark:text-slate-100">
                  {formatCurrencyTry(topCategory.total)}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                  Toplamın %{topCategory.percentage}'i
                </p>
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-400">Bu dönemde kayıt yok</p>
            )}
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Günlük Ortalama
            </span>
            <div className="mt-3">
              <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {formatCurrencyTry(dailyAvg)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {currentRange.dayCount} günlük dönem bazında
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm flex flex-col justify-between">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              İşlem Sayısı
            </span>
            <div className="mt-3">
              <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100">
                {periodExpenses.length} işlem
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {periodExpenses.length > 0
                  ? `Ort. ${formatCurrencyTry(totalSpend / periodExpenses.length)}`
                  : "Kayıt bulunmuyor"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Category Donut + List */}
        <div className="lg:col-span-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Kategori Dağılımı
            </h3>
            <button
              type="button"
              onClick={() => onOpenCategoriesBudgets("categories")}
              className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline min-h-[36px] px-2"
            >
              Kategorileri Yönet
            </button>
          </div>

          {pieData.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Seçili dönemde kategori harcaması bulunmuyor.
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="total"
                    nameKey="category.name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                    stroke="none"
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.category.id} fill={entry.category.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const data = payload[0].payload as { category?: Category; total?: number; percentage?: number };
                      return (
                        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 shadow-lg text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {data.category?.name ?? ""}
                          </p>
                          <p className="font-mono-num text-teal-600 dark:text-teal-400 font-bold">
                            {formatCurrencyTry(Number(data.total ?? 0))} (%{data.percentage ?? 0})
                          </p>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Category List with Amounts, Percentages & Monthly Budget Progress */}
          <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {breakdown.map((item) => {
              const budgetPct =
                item.budgetRatio !== null ? Math.round(item.budgetRatio * 100) : null;
              return (
                <div key={item.category.id} className="py-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: item.category.color }}
                      >
                        <CategoryIcon icon={item.category.icon} className="w-3.5 h-3.5" />
                      </span>
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.category.name}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
                        {formatCurrencyTry(item.total)}
                      </span>
                      <span className="ml-2 text-xs font-mono-num text-slate-500 dark:text-slate-400">
                        %{item.percentage}
                      </span>
                    </div>
                  </div>

                  {item.budgetLimit !== null && budgetPct !== null && (
                    <div className="pl-9 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          Aylık limit: <span className="font-mono-num">{formatCurrencyTry(item.budgetLimit)}</span>
                        </span>
                        <span
                          className={`font-semibold font-mono-num ${
                            item.budgetStatus === "exceeded"
                              ? "text-rose-600 dark:text-rose-400"
                              : item.budgetStatus === "warning"
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          %{budgetPct}{" "}
                          {item.budgetStatus === "exceeded"
                            ? "· Aşıldı"
                            : item.budgetStatus === "warning"
                            ? "· Sınıra yakın"
                            : ""}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            item.budgetStatus === "exceeded"
                              ? "bg-rose-500"
                              : item.budgetStatus === "warning"
                              ? "bg-amber-500"
                              : "bg-teal-500"
                          }`}
                          style={{ width: `${Math.min(100, budgetPct)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Time-series Bar Chart + Recent 5 Transactions */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Zaman İçindeki Harcama
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {period === "daily"
                    ? "Seçili günü kapsayan son 7 gün"
                    : period === "weekly"
                    ? "Haftanın günlerine göre"
                    : period === "monthly"
                    ? monthlyStartDay > 1
                      ? "Dönemin günlerine göre"
                      : "Ayın günlerine göre"
                    : "Yılın aylarına göre"}
                </p>
              </div>
            </div>

            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:opacity-20" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    interval={period === "monthly" ? 4 : 0}
                  />
                  <YAxis
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${formatAmountCompact(Number(v))}`}
                  />
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const data = payload[0].payload as { fullLabel?: string; total?: number };
                      return (
                        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 shadow-lg text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {data.fullLabel ?? ""}
                          </p>
                          <p className="font-mono-num text-teal-600 dark:text-teal-400 font-bold">
                            {formatCurrencyTry(Number(data.total ?? 0))}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="total" fill="#0D9488" radius={[6, 6, 0, 0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Last 5 Transactions */}
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Son 5 İşlem
              </h3>
              <button
                type="button"
                onClick={onGoToExpenses}
                className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:underline min-h-[36px] px-2"
              >
                Tümünü Gör
              </button>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentFive.map((exp) => {
                const cat = categoryMap.get(exp.categoryId);
                return (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => onSelectExpense(exp)}
                    className="w-full min-h-[60px] py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-xl px-2 -mx-2 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                        style={{ backgroundColor: cat?.color ?? "#64748B" }}
                      >
                        <CategoryIcon icon={cat?.icon ?? "Package"} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {exp.merchant}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {cat?.name ?? "Diğer"} · {formatDateTr(exp.date)} · {exp.paymentMethod}
                        </p>
                      </div>
                    </div>
                    <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100 shrink-0">
                      {formatCurrencyTry(exp.amount)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
