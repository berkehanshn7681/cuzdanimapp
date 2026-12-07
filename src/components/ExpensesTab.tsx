import { useEffect, useMemo, useState } from "react";
import {
  Calendar,
  Edit2,
  Filter,
  History,
  Loader2,
  Plus,
  Receipt,
  Search,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import type { Category, Expense } from "../types/finance";
import {
  type CreatorFilterMode,
  filterAndSortExpenses,
  groupExpensesByDay,
} from "../utils/calculations";
import { formatCurrencyTry } from "../utils/formatters";
import { isCreatorCurrentUser } from "../utils/syncHelpers";
import { CategoryIcon } from "./CategoryIcon";

interface ExpensesTabProps {
  expenses: Expense[];
  categories: Category[];
  currentUid: string;
  currentEmail?: string;
  isAllHistoryLoaded?: boolean;
  isLoadingMoreHistory?: boolean;
  onEnsureDateRange?: (startIso: string) => void | Promise<void>;
  onLoadAllHistory?: () => Promise<unknown>;
  onAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (id: string) => void;
  onSelectExpense: (expense: Expense) => void;
}

export function ExpensesTab({
  expenses,
  categories,
  currentUid,
  currentEmail,
  isAllHistoryLoaded = true,
  isLoadingMoreHistory = false,
  onEnsureDateRange,
  onLoadAllHistory,
  onAddExpense,
  onEditExpense,
  onDeleteExpense,
  onSelectExpense,
}: ExpensesTabProps) {
  const [query, setQuery] = useState("");
  const [selectedCategoryId, setSelectedCategoryId] = useState("ALL");
  const [creatorMode, setCreatorMode] = useState<CreatorFilterMode>("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Expense | null>(null);

  useEffect(() => {
    if (startDate && onEnsureDateRange) {
      void onEnsureDateRange(startDate);
    }
  }, [startDate, onEnsureDateRange]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const filtered = useMemo(
    () =>
      filterAndSortExpenses(expenses, categories, {
        query,
        categoryId: selectedCategoryId,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        creatorFilter: {
          mode: creatorMode,
          currentUid,
          currentEmail,
        },
      }),
    [
      expenses,
      categories,
      query,
      selectedCategoryId,
      startDate,
      endDate,
      creatorMode,
      currentUid,
      currentEmail,
    ]
  );

  const grouped = useMemo(() => groupExpensesByDay(filtered), [filtered]);
  const filteredTotal = useMemo(
    () => filtered.reduce((sum, e) => sum + e.amount, 0),
    [filtered]
  );

  const hasActiveFilters =
    query.trim().length > 0 ||
    selectedCategoryId !== "ALL" ||
    creatorMode !== "all" ||
    startDate !== "" ||
    endDate !== "";

  const clearFilters = () => {
    setQuery("");
    setSelectedCategoryId("ALL");
    setCreatorMode("all");
    setStartDate("");
    setEndDate("");
  };

  return (
    <section className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Mağaza, kategori veya not ara..."
              aria-label="Harcamalarda ara"
              className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((s) => !s)}
            aria-expanded={showFilters}
            aria-label="Tarih ve kategori filtrelerini göster"
            className={`min-w-[44px] min-h-[44px] px-3 rounded-xl border flex items-center justify-center gap-1.5 text-sm font-medium transition-colors ${
              showFilters || selectedCategoryId !== "ALL" || startDate || endDate
                ? "border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"
                : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <Filter className="w-4 h-4" />
            <span className="hidden sm:inline">Filtrele</span>
          </button>

          <button
            type="button"
            onClick={onAddExpense}
            aria-label="Yeni harcama ekle"
            className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-1.5 shadow-sm transition-colors whitespace-nowrap"
          >
            <Plus className="w-5 h-5" />
            <span className="hidden sm:inline">Ekle</span>
          </button>
        </div>

        {/* Category quick filter scroll strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedCategoryId("ALL")}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              selectedCategoryId === "ALL"
                ? "bg-slate-900 dark:bg-teal-600 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            }`}
          >
            Tümü
          </button>
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(active ? "ALL" : cat.id)}
                className={`min-h-[36px] px-3 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                  active
                    ? "bg-slate-900 dark:bg-teal-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? "#ffffff" : cat.color }}
                />
                <span>{cat.name}</span>
              </button>
            );
          })}
        </div>

        {/* Ekleyen (Creator) filter */}
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
            <UserIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Ekleyen:</span>
          </span>
          <div
            role="group"
            aria-label="Ekleyen kişi filtresi"
            className="inline-flex items-center gap-1 p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800"
          >
            {(
              [
                { key: "all", label: "Hepsi" },
                { key: "mine", label: "Ben" },
                { key: "partner", label: "Diğer kişi" },
              ] as const
            ).map((opt) => {
              const active = creatorMode === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setCreatorMode(opt.key)}
                  aria-pressed={active}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    active
                      ? "bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {showFilters && (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="filter-start-date"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Başlangıç Tarihi
              </label>
              <input
                id="filter-start-date"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label
                htmlFor="filter-end-date"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Bitiş Tarihi
              </label>
              <input
                id="filter-end-date"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
          <span>
            {filtered.length} işlem listeleniyor · Toplam:{" "}
            <strong className="font-mono-num text-slate-900 dark:text-slate-100">
              {formatCurrencyTry(filteredTotal)}
            </strong>
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 font-medium hover:underline min-h-[32px]"
            >
              <X className="w-3.5 h-3.5" />
              <span>Filtreleri Temizle</span>
            </button>
          )}
        </div>
      </div>

      {/* Grouped Expense List */}
      {grouped.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center shadow-sm">
          <Calendar className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600 mb-3" aria-hidden="true" />
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-1">
            {expenses.length === 0 ? "Henüz harcama eklenmedi" : "Eşleşen harcama bulunamadı"}
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
            {expenses.length === 0
              ? "Sağ üstteki + butonunu kullanarak ilk harcamanızı ekleyebilirsiniz."
              : "Arama terimini veya tarih/kategori filtrelerini değiştirmeyi deneyin."}
          </p>
          {expenses.length === 0 ? (
            <button
              type="button"
              onClick={onAddExpense}
              className="min-h-[44px] px-5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Harcama Ekle</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={clearFilters}
              className="min-h-[44px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
            >
              Filtreleri Sıfırla
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <div
              key={group.date}
              className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm"
            >
              <div className="px-4 sm:px-5 py-3 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {group.label}
                </h3>
                <span className="text-xs font-semibold font-mono-num text-slate-600 dark:text-slate-300">
                  {formatCurrencyTry(group.subtotal)}
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {group.items.map((exp) => {
                  const cat = categoryMap.get(exp.categoryId);
                  const isMine = isCreatorCurrentUser(exp, currentUid, currentEmail);
                  const creatorBadge = isMine
                    ? "Ben"
                    : exp.createdByName
                    ? exp.createdByName.split(" ")[0]
                    : "Ortak";
                  return (
                    <div
                      key={exp.id}
                      className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectExpense(exp)}
                        className="flex items-center gap-3 min-w-0 flex-1 text-left min-h-[44px]"
                      >
                        <span
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: cat?.color ?? "#64748B" }}
                        >
                          <CategoryIcon icon={cat?.icon ?? "Package"} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {exp.merchant}
                            </p>
                            {exp.receiptThumbnail && (
                              <Receipt
                                className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0"
                                aria-label="Fiş görseli mevcut"
                              />
                            )}
                            <span
                              className={`shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${
                                isMine
                                  ? "bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"
                                  : "bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300"
                              }`}
                            >
                              {creatorBadge}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {cat?.name ?? "Diğer"} · {exp.paymentMethod}
                            {exp.note ? ` · ${exp.note}` : ""}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100 mr-1">
                          {formatCurrencyTry(exp.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onEditExpense(exp)}
                          aria-label={`${exp.merchant} harcamasını düzenle`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingDelete(exp)}
                          aria-label={`${exp.merchant} harcamasını sil`}
                          className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {onLoadAllHistory && !isAllHistoryLoaded && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={isLoadingMoreHistory}
            onClick={() => void onLoadAllHistory()}
            className="min-h-[44px] px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-2 shadow-sm disabled:opacity-60 transition-colors"
          >
            {isLoadingMoreHistory ? (
              <Loader2 className="w-4 h-4 animate-spin text-teal-600" aria-hidden="true" />
            ) : (
              <History className="w-4 h-4 text-teal-600" aria-hidden="true" />
            )}
            <span>
              {isLoadingMoreHistory
                ? "Eski harcamalar yükleniyor..."
                : "Daha eski harcamaları yükle"}
            </span>
          </button>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-2xl space-y-4">
            <h3 id="delete-confirm-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Harcamayı silmek istiyor musunuz?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              <strong className="text-slate-900 dark:text-slate-100">{pendingDelete.merchant}</strong>{" "}
              ({formatCurrencyTry(pendingDelete.amount)}) kaydı silinecek.
            </p>
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteExpense(pendingDelete.id);
                  setPendingDelete(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold"
              >
                Evet, Sil
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
