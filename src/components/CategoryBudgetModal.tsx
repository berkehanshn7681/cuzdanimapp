import { useEffect, useState } from "react";
import { Check, Edit2, Plus, Trash2, X } from "lucide-react";
import {
  CATEGORY_COLOR_PALETTE,
  CATEGORY_ICON_OPTIONS,
  OTHER_CATEGORY_ID,
} from "../constants/defaults";
import type { BudgetMap, Category, CategoryIconKey } from "../types/finance";
import { CategoryIcon } from "./CategoryIcon";

interface CategoryBudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  budgets: BudgetMap;
  initialSection?: "categories" | "budgets";
  onAddCategory: (cat: Omit<Category, "id" | "isDefault">) => void;
  onUpdateCategory: (id: string, patch: Partial<Omit<Category, "id">>) => void;
  onDeleteCategory: (id: string) => void;
  onSetBudget: (categoryId: string, limit: number | null) => void;
}

export function CategoryBudgetModal({
  isOpen,
  onClose,
  categories,
  budgets,
  initialSection = "categories",
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onSetBudget,
}: CategoryBudgetModalProps) {
  const [section, setSection] = useState<"categories" | "budgets">(initialSection);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [nameInput, setNameInput] = useState("");
  const [colorInput, setColorInput] = useState(CATEGORY_COLOR_PALETTE[0]);
  const [iconInput, setIconInput] = useState<CategoryIconKey>("Gift");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSection(initialSection);
      setShowAddForm(false);
      setConfirmDeleteId(null);
    }
  }, [isOpen, initialSection]);

  if (!isOpen) return null;

  const startCreate = () => {
    setEditingCatId(null);
    setNameInput("");
    setColorInput(CATEGORY_COLOR_PALETTE[0]);
    setIconInput("Gift");
    setFormError(null);
    setShowAddForm(true);
  };

  const startEdit = (cat: Category) => {
    setShowAddForm(true);
    setEditingCatId(cat.id);
    setNameInput(cat.name);
    setColorInput(cat.color);
    setIconInput(cat.icon);
    setFormError(null);
  };

  const handleSaveCategory = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setFormError("Kategori adı boş bırakılamaz.");
      return;
    }
    const duplicate = categories.some(
      (c) => c.id !== editingCatId && c.name.toLocaleLowerCase("tr-TR") === trimmed.toLocaleLowerCase("tr-TR")
    );
    if (duplicate) {
      setFormError("Bu isimde bir kategori zaten mevcut.");
      return;
    }

    if (editingCatId) {
      onUpdateCategory(editingCatId, { name: trimmed, color: colorInput, icon: iconInput });
    } else {
      onAddCategory({ name: trimmed, color: colorInput, icon: iconInput });
    }
    setShowAddForm(false);
    setEditingCatId(null);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cat-budget-title"
    >
      <div className="w-full sm:max-w-xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 id="cat-budget-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Kategoriler ve Aylık Bütçeler
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSection("categories")}
              className={`min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                section === "categories"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Kategoriler ({categories.length})
            </button>
            <button
              type="button"
              onClick={() => setSection("budgets")}
              className={`min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                section === "budgets"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Aylık Bütçe Limitleri
            </button>
          </div>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {section === "categories" ? (
            <>
              {!showAddForm ? (
                <button
                  type="button"
                  onClick={startCreate}
                  className="w-full min-h-[48px] rounded-2xl border border-dashed border-teal-500/60 bg-teal-50/50 dark:bg-teal-950/30 text-teal-700 dark:text-teal-300 font-medium flex items-center justify-center gap-2 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors"
                >
                  <Plus className="w-5 h-5" />
                  <span>Yeni Kategori Ekle</span>
                </button>
              ) : (
                <form
                  onSubmit={handleSaveCategory}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {editingCatId ? "Kategoriyi Düzenle" : "Yeni Kategori"}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 min-h-[36px] px-2"
                    >
                      Vazgeç
                    </button>
                  </div>

                  {formError && (
                    <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
                      {formError}
                    </p>
                  )}

                  <div>
                    <label htmlFor="cat-name-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Kategori Adı
                    </label>
                    <input
                      id="cat-name-input"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Örn. Evcil Hayvan"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Renk Seçimi
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {CATEGORY_COLOR_PALETTE.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setColorInput(c)}
                          aria-label={`Renk ${c}`}
                          className={`w-9 h-9 rounded-xl flex items-center justify-center transition-transform ${
                            colorInput === c ? "ring-2 ring-offset-2 ring-slate-900 dark:ring-white scale-105" : ""
                          }`}
                          style={{ backgroundColor: c }}
                        >
                          {colorInput === c && <Check className="w-4 h-4 text-white" />}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      İkon Seçimi
                    </span>
                    <div className="grid grid-cols-8 gap-1.5">
                      {CATEGORY_ICON_OPTIONS.map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setIconInput(opt.key)}
                          aria-label={opt.label}
                          className={`min-h-[40px] rounded-xl flex items-center justify-center border transition-colors ${
                            iconInput === opt.key
                              ? "border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          <CategoryIcon icon={opt.key} className="w-4 h-4" />
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="w-full min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold text-sm"
                  >
                    {editingCatId ? "Güncelle" : "Kategori Ekle"}
                  </button>
                </form>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {categories.map((cat) => {
                  const isOther = cat.id === OTHER_CATEGORY_ID;
                  const isConfirming = confirmDeleteId === cat.id;
                  return (
                    <div key={cat.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: cat.color }}
                        >
                          <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                        </span>
                        <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {cat.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEdit(cat)}
                          aria-label={`${cat.name} kategorisini düzenle`}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        {!isOther && (
                          isConfirming ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteCategory(cat.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="min-h-[36px] px-2.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                              >
                                Sil (Diğer'e taşı)
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[36px] px-2 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                İptal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(cat.id)}
                              aria-label={`${cat.name} kategorisini sil`}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kategori başına aylık bütçe limiti (₺) belirleyin. Harcama %80'e ulaştığında sarı, aşıldığında kırmızı uyarı gösterilir.
              </p>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {categories.map((cat) => {
                  const currentLimit = budgets[cat.id] ?? "";
                  return (
                    <div key={cat.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: cat.color }}
                        >
                          <CategoryIcon icon={cat.icon} className="w-4 h-4" />
                        </span>
                        <label
                          htmlFor={`budget-${cat.id}`}
                          className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate"
                        >
                          {cat.name}
                        </label>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          id={`budget-${cat.id}`}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="50"
                          placeholder="Limitsiz"
                          value={currentLimit}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) {
                              onSetBudget(cat.id, null);
                            } else {
                              const num = Number(val);
                              if (!Number.isNaN(num) && num >= 0) {
                                onSetBudget(cat.id, num);
                              }
                            }
                          }}
                          className="w-28 min-h-[40px] px-2.5 text-right text-sm font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                        />
                        <span className="text-xs text-slate-500">₺</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
