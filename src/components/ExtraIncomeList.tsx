import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import type { ExtraIncome } from "../types/finance";
import {
  getPeriodRange,
  isIsoDateInBalancePeriod,
} from "../utils/balancePeriod";
import { formatCurrencyTry, formatDateTr, toIsoDateString } from "../utils/formatters";

interface ExtraIncomeModalProps {
  isOpen: boolean;
  monthKey: string;
  balanceStartDay: number;
  editingIncome: ExtraIncome | null;
  onClose: () => void;
  onSave: (data: Omit<ExtraIncome, "id" | "createdAt">, editingId?: string) => void;
}

export function ExtraIncomeModal({
  isOpen,
  monthKey,
  balanceStartDay,
  editingIncome,
  onClose,
  onSave,
}: ExtraIncomeModalProps) {
  const [amountStr, setAmountStr] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (editingIncome) {
      setAmountStr(String(editingIncome.amount));
      setDate(editingIncome.date);
      setDescription(editingIncome.description);
    } else {
      const todayIso = toIsoDateString(new Date());
      const range = getPeriodRange(monthKey, balanceStartDay);
      setAmountStr("");
      setDate(
        isIsoDateInBalancePeriod(todayIso, range) ? todayIso : range.startIso
      );
      setDescription("");
    }
  }, [isOpen, monthKey, balanceStartDay, editingIncome]);

  if (!isOpen) return null;

  const targetPeriod = date ? getPeriodRange(date, balanceStartDay) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amountStr.replace(",", "."));
    if (!amountStr.trim() || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError("Lütfen sıfırdan büyük geçerli bir ek gelir tutarı girin.");
      return;
    }
    if (!description.trim()) {
      setError("Lütfen ek gelir için kısa bir açıklama girin.");
      return;
    }
    if (!date) {
      setError("Lütfen tarih seçin.");
      return;
    }

    onSave(
      {
        amount: Math.round(parsedAmount * 100) / 100,
        date,
        description: description.trim(),
      },
      editingIncome?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="extra-income-modal-title"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2
            id="extra-income-modal-title"
            className="text-lg font-bold text-slate-900 dark:text-slate-100"
          >
            {editingIncome ? "Ek Geliri Düzenle" : "Ek Gelir Ekle"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Ek gelir formunu kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="extra-income-amount"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Tutar (₺)
            </label>
            <div className="relative">
              <input
                id="extra-income-amount"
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
            <label
              htmlFor="extra-income-description"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Açıklama
            </label>
            <input
              id="extra-income-description"
              type="text"
              placeholder="Örn. Serbest proje, Harçlık, İade"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div>
            <label
              htmlFor="extra-income-date"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Tarih
            </label>
            <input
              id="extra-income-date"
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
              {editingIncome ? "Değişiklikleri Kaydet" : "Ek Geliri Kaydet"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

interface ExtraIncomeListProps {
  incomes: ExtraIncome[];
  onAddClick: () => void;
  onEditIncome: (income: ExtraIncome) => void;
  onDeleteIncome: (id: string) => void;
}

export function ExtraIncomeList({
  incomes,
  onAddClick,
  onEditIncome,
  onDeleteIncome,
}: ExtraIncomeListProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  return (
    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Ek Gelirler ({incomes.length})
        </h4>
        <button
          type="button"
          onClick={onAddClick}
          className="min-h-[36px] px-2.5 rounded-xl text-xs font-semibold text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 inline-flex items-center gap-1 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Ek gelir ekle</span>
        </button>
      </div>

      {incomes.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 py-1">
          Bu dönem için henüz ek gelir eklenmedi.
        </p>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {incomes.map((inc) => {
            const isConfirming = confirmDeleteId === inc.id;
            return (
              <div
                key={inc.id}
                className="py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {inc.description}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {formatDateTr(inc.date)}
                    {inc.createdByName ? ` · ${inc.createdByName.split(" ")[0]}` : ""}
                  </p>
                </div>

                {isConfirming ? (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteIncome(inc.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
                    >
                      Evet, Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      Vazgeç
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-sm font-bold font-mono-num text-emerald-600 dark:text-emerald-400 mr-1">
                      +{formatCurrencyTry(inc.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onEditIncome(inc)}
                      aria-label={`${inc.description} ek gelirini düzenle`}
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(inc.id)}
                      aria-label={`${inc.description} ek gelirini sil`}
                      className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
