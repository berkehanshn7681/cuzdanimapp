import { useState } from "react";
import { Edit2, Receipt, Trash2, X } from "lucide-react";
import type { Category, Expense } from "../types/finance";
import { formatCurrencyTry, formatDateTr } from "../utils/formatters";
import { isCreatorCurrentUser } from "../utils/syncHelpers";
import { CategoryIcon } from "./CategoryIcon";

interface ExpenseDetailModalProps {
  expense: Expense | null;
  category?: Category;
  currentUid?: string;
  currentEmail?: string;
  onClose: () => void;
  onEdit: (expense: Expense) => void;
  onRequestDelete: (expense: Expense) => void;
}

export function ExpenseDetailModal({
  expense,
  category,
  currentUid,
  currentEmail,
  onClose,
  onEdit,
  onRequestDelete,
}: ExpenseDetailModalProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  if (!expense) return null;

  const isMine = isCreatorCurrentUser(expense, currentUid, currentEmail);
  const creatorDisplay = expense.createdByName
    ? isMine
      ? `${expense.createdByName} (Ben)`
      : expense.createdByName
    : isMine
    ? "Ben"
    : "Ortak Kullanıcı";

  const handleClose = () => {
    setConfirmingDelete(false);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-detail-title"
    >
      <div className="w-full sm:max-w-md max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="expense-detail-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Harcama Detayı
          </h2>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Detayı kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-5 space-y-5">
          <div className="flex items-center gap-3.5">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0"
              style={{ backgroundColor: category?.color ?? "#64748B" }}
            >
              <CategoryIcon icon={category?.icon ?? "Package"} className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                {expense.merchant}
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {category?.name ?? "Diğer"} · {formatDateTr(expense.date)}
              </p>
            </div>
            <p className="text-xl font-bold font-mono-num text-slate-900 dark:text-slate-100 shrink-0">
              {formatCurrencyTry(expense.amount)}
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-100 dark:border-slate-800 text-sm">
            <div className="py-3 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Ödeme Yöntemi</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">{expense.paymentMethod}</span>
            </div>
            <div className="py-3 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Tarih</span>
              <span className="font-medium font-mono-num text-slate-900 dark:text-slate-100">
                {formatDateTr(expense.date)}
              </span>
            </div>
            <div className="py-3 flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Ekleyen</span>
              <span className="font-medium text-slate-900 dark:text-slate-100">
                {creatorDisplay}
              </span>
            </div>
            {expense.updatedByName && expense.updatedByName !== expense.createdByName && (
              <div className="py-3 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">Son Düzenleyen</span>
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {expense.updatedByName}
                </span>
              </div>
            )}
            {expense.note && (
              <div className="py-3 space-y-1">
                <span className="text-slate-500 dark:text-slate-400 block">Not</span>
                <p className="text-slate-800 dark:text-slate-200">{expense.note}</p>
              </div>
            )}
          </div>

          {expense.receiptThumbnail && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700 dark:text-slate-300">
                <Receipt className="w-4 h-4 text-teal-600" />
                <span>Fiş Görseli</span>
              </div>
              <img
                src={expense.receiptThumbnail}
                alt={`${expense.merchant} fiş görüntüsü`}
                className="w-full max-h-72 object-contain rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
          )}

          {confirmingDelete ? (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 space-y-3">
              <p className="text-sm font-medium text-rose-900 dark:text-rose-200">
                Bu harcamayı silmek istediğinizden emin misiniz?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onClose();
                    onRequestDelete(expense);
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold"
                >
                  Evet, Sil
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmingDelete(false);
                  onClose();
                  onEdit(expense);
                }}
                className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-medium flex items-center justify-center gap-2 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Edit2 className="w-4 h-4" />
                <span>Düzenle</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(true)}
                className="flex-1 min-h-[48px] px-4 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-medium flex items-center justify-center gap-2 hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>Sil</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
