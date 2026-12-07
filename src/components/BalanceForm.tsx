import { useEffect, useState } from "react";
import { Info, X } from "lucide-react";
import type {
  Expense,
  ExtraIncome,
  MonthlyBalanceConfig,
} from "../types/finance";
import { previewPreviousMonthCarryOver } from "../utils/balance";
import { getPeriodRange } from "../utils/balancePeriod";
import { formatCurrencyTry } from "../utils/formatters";

interface BalanceFormProps {
  isOpen: boolean;
  monthKey: string;
  balanceStartDay: number;
  monthlyBalances: Record<string, MonthlyBalanceConfig>;
  extraIncomes: ExtraIncome[];
  expenses: Expense[];
  onClose: () => void;
  onSave: (
    monthKey: string,
    startingBalance: number,
    carryOverFromPrev: boolean,
    note?: string
  ) => void;
}

export function BalanceForm({
  isOpen,
  monthKey,
  balanceStartDay,
  monthlyBalances,
  extraIncomes,
  expenses,
  onClose,
  onSave,
}: BalanceFormProps) {
  const [startingBalanceStr, setStartingBalanceStr] = useState("");
  const [carryOverFromPrev, setCarryOverFromPrev] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const existingConfig = monthlyBalances[monthKey] ?? null;
  const periodRange = getPeriodRange(monthKey, balanceStartDay);
  const prevPreview = previewPreviousMonthCarryOver(
    monthKey,
    monthlyBalances,
    extraIncomes,
    expenses,
    balanceStartDay
  );

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (existingConfig) {
      setStartingBalanceStr(String(existingConfig.startingBalance));
      setCarryOverFromPrev(existingConfig.carryOverFromPrev);
      setNote(existingConfig.note ?? "");
    } else {
      setStartingBalanceStr("");
      setCarryOverFromPrev(false);
      setNote("");
    }
  }, [isOpen, monthKey, existingConfig]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = startingBalanceStr.trim();
    if (!trimmed) {
      setError("Lütfen başlangıç bakiyesi tutarını girin (0 girebilirsiniz).");
      return;
    }
    const parsed = Number(trimmed.replace(",", "."));
    if (Number.isNaN(parsed) || parsed < 0) {
      setError("Başlangıç bakiyesi negatif olamaz. En az 0,00 ₺ girebilirsiniz.");
      return;
    }

    onSave(
      monthKey,
      Math.round(parsed * 100) / 100,
      carryOverFromPrev,
      note.trim() || undefined
    );
    onClose();
  };

  const formattedPrevCarryOver =
    prevPreview.carryOverAmount < 0
      ? `−${formatCurrencyTry(Math.abs(prevPreview.carryOverAmount))}`
      : formatCurrencyTry(prevPreview.carryOverAmount);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="balance-modal-title"
    >
      <div className="w-full sm:max-w-md max-h-[92vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2
              id="balance-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-slate-100"
            >
              {existingConfig ? "Dönem Bakiyesini Düzenle" : "Dönem Bakiyesi Gir"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {periodRange.label}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Bakiye formunu kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="overflow-y-auto px-5 py-4 space-y-5">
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
              htmlFor="monthly-starting-balance"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Başlangıç Bakiyesi (₺)
            </label>
            <div className="relative">
              <input
                id="monthly-starting-balance"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="0,00"
                value={startingBalanceStr}
                onChange={(e) => setStartingBalanceStr(e.target.value)}
                className="w-full min-h-[52px] px-4 pr-12 text-2xl font-bold font-mono-num rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-slate-500 dark:text-slate-400">
                ₺
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="monthly-balance-note"
              className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Not (İsteğe bağlı)
            </label>
            <input
              id="monthly-balance-note"
              type="text"
              placeholder="Örn. Maaş"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 p-3.5 space-y-2">
            <label className="flex items-start gap-3 cursor-pointer min-h-[44px]">
              <input
                type="checkbox"
                checked={carryOverFromPrev}
                onChange={(e) => setCarryOverFromPrev(e.target.checked)}
                className="mt-1 w-5 h-5 rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-500 shrink-0"
              />
              <div className="text-sm">
                <span className="font-semibold text-slate-900 dark:text-slate-100 block">
                  Önceki dönemden kalanı devret
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {prevPreview.hasPrevBalance ? (
                    <>
                      {prevPreview.prevPeriodLabel} kalanı:{" "}
                      <span
                        className={`font-semibold font-mono-num ${
                          prevPreview.carryOverAmount < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-teal-700 dark:text-teal-400"
                        }`}
                      >
                        {formattedPrevCarryOver}
                      </span>
                    </>
                  ) : (
                    `${prevPreview.prevPeriodLabel} dönemi için kayıtlı bakiye bulunmuyor.`
                  )}
                </span>
              </div>
            </label>

            {!prevPreview.hasPrevBalance && (
              <div className="flex items-start gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
                <span>
                  Önceki dönem için hiç bakiye girilmediğinden devreden tutar 0,00 ₺ sayılacaktır.
                </span>
              </div>
            )}
          </div>

          <div className="pt-1 flex items-center gap-3">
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
              Bakiyeyi Kaydet
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
