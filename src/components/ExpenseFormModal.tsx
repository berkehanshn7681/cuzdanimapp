import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { Category, Expense, PaymentMethod } from "../types/finance";
import {
  DEFAULT_BALANCE_START_DAY,
  getPeriodRange,
} from "../utils/balancePeriod";
import { toIsoDateString } from "../utils/formatters";
import { CategoryIcon } from "./CategoryIcon";

const PAYMENT_METHODS: PaymentMethod[] = ["Nakit", "Kredi Kartı", "Banka Kartı"];

interface ExpenseFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  balanceStartDay?: number;
  editingExpense?: Expense | null;
  initialDraft?: {
    amount?: number;
    categoryId?: string;
    date?: string;
    merchant?: string;
    paymentMethod?: PaymentMethod;
    note?: string;
  } | null;
  onSave: (data: Omit<Expense, "id" | "createdAt">, editingId?: string) => void;
}

export function ExpenseFormModal({
  isOpen,
  onClose,
  categories,
  balanceStartDay = DEFAULT_BALANCE_START_DAY,
  editingExpense,
  initialDraft,
  onSave,
}: ExpenseFormModalProps) {
  const [amountStr, setAmountStr] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "cat_diger");
  const [date, setDate] = useState(toIsoDateString(new Date()));
  const [merchant, setMerchant] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Kredi Kartı");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingExpense) {
      setAmountStr(String(editingExpense.amount));
      setCategoryId(editingExpense.categoryId);
      setDate(editingExpense.date);
      setMerchant(editingExpense.merchant);
      setPaymentMethod(editingExpense.paymentMethod);
      setNote(editingExpense.note ?? "");
    } else if (initialDraft) {
      setAmountStr(initialDraft.amount ? String(initialDraft.amount) : "");
      setCategoryId(initialDraft.categoryId ?? categories[0]?.id ?? "cat_diger");
      setDate(initialDraft.date ?? toIsoDateString(new Date()));
      setMerchant(initialDraft.merchant ?? "");
      setPaymentMethod(initialDraft.paymentMethod ?? "Kredi Kartı");
      setNote(initialDraft.note ?? "");
    } else {
      setAmountStr("");
      setCategoryId(categories[0]?.id ?? "cat_diger");
      setDate(toIsoDateString(new Date()));
      setMerchant("");
      setPaymentMethod("Kredi Kartı");
      setNote("");
    }
  }, [isOpen, editingExpense, initialDraft, categories]);

  if (!isOpen) return null;

  const targetPeriod = date ? getPeriodRange(date, balanceStartDay) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amountStr.replace(",", "."));
    if (!amountStr.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError("Lütfen sıfırdan büyük geçerli bir tutar girin.");
      return;
    }
    if (!merchant.trim()) {
      setError("Lütfen mağaza adı veya açıklama girin.");
      return;
    }
    if (!date) {
      setError("Lütfen tarih seçin.");
      return;
    }

    onSave(
      {
        amount: Math.round(parsedAmount * 100) / 100,
        categoryId,
        date,
        merchant: merchant.trim(),
        paymentMethod,
        note: note.trim() || undefined,
        receiptThumbnail: editingExpense?.receiptThumbnail,
      },
      editingExpense?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div className="w-full sm:max-w-lg max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="expense-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            {editingExpense ? "Harcamayı Düzenle" : "Yeni Harcama Ekle"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Formu kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-5 py-4 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div>
            <label htmlFor="exp-amount" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Tutar (₺)
            </label>
            <div className="relative">
              <input
                id="exp-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                placeholder="0,00"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="w-full min-h-[52px] px-4 pr-12 text-2xl font-bold font-mono-num rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-slate-500 dark:text-slate-400">
                ₺
              </span>
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-2">
              Kategori Seçin
            </span>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
              {categories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    aria-pressed={selected}
                    className={`min-h-[64px] p-2 rounded-2xl border flex flex-col items-center justify-center gap-1.5 text-center transition-all ${
                      selected
                        ? "border-teal-600 bg-teal-50/80 dark:bg-teal-950/50 text-teal-900 dark:text-teal-100 ring-2 ring-teal-500/30"
                        : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span
                      className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: cat.color }}
                    >
                      <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                    </span>
                    <span className="text-xs font-medium leading-tight line-clamp-1 w-full">
                      {cat.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="exp-merchant" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Mağaza / Açıklama
              </label>
              <input
                id="exp-merchant"
                type="text"
                placeholder="Örn. Migros, Kahve Dünyası"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label htmlFor="exp-date" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Tarih
              </label>
              <input
                id="exp-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              {targetPeriod && (
                <p className="mt-1.5 text-xs text-teal-700 dark:text-teal-400 font-medium">
                  Bu kayıt {targetPeriod.shortLabel} dönemine eklenecek.
                </p>
              )}
            </div>
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Ödeme Yöntemi
            </span>
            <div className="grid grid-cols-3 gap-2">
              {PAYMENT_METHODS.map((pm) => {
                const active = paymentMethod === pm;
                return (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    aria-pressed={active}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-colors whitespace-nowrap ${
                      active
                        ? "bg-slate-900 dark:bg-teal-600 text-white border-slate-900 dark:border-teal-600"
                        : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
                    }`}
                  >
                    {pm}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="exp-note" className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Not (İsteğe bağlı)
            </label>
            <textarea
              id="exp-note"
              rows={2}
              placeholder="Eklemek istediğiniz kısa bir not..."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500 resize-none"
            />
          </div>

          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              İptal
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold shadow-sm transition-colors"
            >
              {editingExpense ? "Değişiklikleri Kaydet" : "Harcamayı Kaydet"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
