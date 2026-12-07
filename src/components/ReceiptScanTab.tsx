import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Loader2,
  PenLine,
  RotateCcw,
  Split,
  Trash2,
} from "lucide-react";
import { getAppCheckStatus } from "../firebase";
import {
  AiClientError,
  analyzeReceiptImage,
  sanitizeTechnicalMessage,
  type AiErrorTechnicalDetails,
} from "../services/geminiClient";
import type { Category, Expense, PaymentMethod } from "../types/finance";
import {
  type SplitReceiptDraftItem,
  aggregateReceiptItemsByCategory,
} from "../utils/calculations";
import {
  DEFAULT_BALANCE_START_DAY,
  getPeriodRange,
} from "../utils/balancePeriod";
import { formatCurrencyTry, toIsoDateString } from "../utils/formatters";
import { processReceiptImage } from "../utils/image";

interface ReceiptScanTabProps {
  categories: Category[];
  balanceStartDay?: number;
  onSaveSingleExpense: (expense: Omit<Expense, "id" | "createdAt">) => void;
  onSaveSplitExpenses: (expenses: Array<Omit<Expense, "id" | "createdAt">>) => void;
  onOpenManualEntry: (prefill?: { merchant?: string; date?: string; totalAmount?: number }) => void;
  onDoneNavigateToExpenses: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ["Kredi Kartı", "Banka Kartı", "Nakit"];

export function ReceiptScanTab({
  categories,
  balanceStartDay = DEFAULT_BALANCE_START_DAY,
  onSaveSingleExpense,
  onSaveSplitExpenses,
  onOpenManualEntry,
  onDoneNavigateToExpenses,
}: ReceiptScanTabProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const scanInFlightRef = useRef(false);

  const [phase, setPhase] = useState<"idle" | "loading" | "confirm" | "error">("idle");
  const [isScanning, setIsScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [errorDetails, setErrorDetails] = useState<AiErrorTechnicalDetails | null>(null);
  const [retryCooldownSec, setRetryCooldownSec] = useState(0);
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [showAppCheckTechDetails, setShowAppCheckTechDetails] = useState(false);
  const [thumbnail, setThumbnail] = useState<string>("");

  useEffect(() => {
    if (retryCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setRetryCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryCooldownSec]);

  // Editable confirmation fields
  const [merchant, setMerchant] = useState("");
  const [date, setDate] = useState(toIsoDateString(new Date()));
  const [totalStr, setTotalStr] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "cat_diger");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("Kredi Kartı");
  const [note, setNote] = useState("");

  // Split by items mode
  const [splitByCategory, setSplitByCategory] = useState(false);
  const [items, setItems] = useState<SplitReceiptDraftItem[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const findCategoryIdByName = (name: string): string => {
    const normalized = name.trim().toLocaleLowerCase("tr-TR");
    const exact = categories.find(
      (c) => c.name.toLocaleLowerCase("tr-TR") === normalized
    );
    if (exact) return exact.id;
    const partial = categories.find((c) =>
      c.name.toLocaleLowerCase("tr-TR").includes(normalized)
    );
    return partial?.id ?? categories[categories.length - 1]?.id ?? "cat_diger";
  };

  const handleFileSelected = async (file?: File) => {
    if (!file || scanInFlightRef.current || retryCooldownSec > 0) return;
    scanInFlightRef.current = true;
    setIsScanning(true);
    setPhase("loading");
    setErrorMsg("");
    setErrorDetails(null);
    setShowTechDetails(false);
    setValidationError(null);

    try {
      const processed = await processReceiptImage(file);
      setThumbnail(processed.thumbnailDataUrl);

      const result = await analyzeReceiptImage({
        imageBase64: processed.uploadBase64,
        mimeType: processed.uploadMimeType,
        categories: categories.map((c) => c.name),
      });

      setMerchant(result.merchant || "");
      setDate(result.date || toIsoDateString(new Date()));
      setTotalStr(result.totalAmount > 0 ? String(result.totalAmount) : "");
      setCategoryId(findCategoryIdByName(result.suggestedCategory));
      setPaymentMethod("Kredi Kartı");
      setNote("");

      const mappedItems: SplitReceiptDraftItem[] = (result.items ?? []).map((it) => ({
        ...it,
        categoryId: findCategoryIdByName(it.suggestedCategory || result.suggestedCategory),
      }));
      setItems(mappedItems);
      setSplitByCategory(false);
      setRetryCooldownSec(0);
      setPhase("confirm");
    } catch (err) {
      if (err instanceof AiClientError) {
        setErrorMsg(err.message);
        setErrorDetails(err.technicalDetails);
        if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
          setRetryCooldownSec(err.retryAfterSeconds);
        }
      } else {
        const errObj =
          err && typeof err === "object"
            ? (err as { code?: unknown; message?: unknown })
            : null;
        const details: AiErrorTechnicalDetails = {
          code:
            errObj && typeof errObj.code === "string" && errObj.code
              ? errObj.code
              : "client/scan-error",
          message: sanitizeTechnicalMessage(
            err instanceof Error ? err.message : String(err || "Bilinmeyen hata")
          ),
          model: "—",
        };
        console.error("[Cüzdanım Fiş Okuma Hatası]", details);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : "Fiş okunamadı. Lütfen daha net bir fotoğraf deneyin veya manuel girin."
        );
        setErrorDetails(details);
      }
      setPhase("error");
    } finally {
      scanInFlightRef.current = false;
      setIsScanning(false);
    }
  };

  const resetScanner = () => {
    setPhase("idle");
    setErrorMsg("");
    setErrorDetails(null);
    setShowTechDetails(false);
    setValidationError(null);
    setThumbnail("");
    setItems([]);
    setSplitByCategory(false);
  };

  const appCheckStatus = getAppCheckStatus();

  const handleConfirmSave = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTotal = Number(totalStr.replace(",", "."));
    if (!totalStr.trim() || Number.isNaN(parsedTotal) || parsedTotal <= 0) {
      setValidationError("Lütfen sıfırdan büyük geçerli bir toplam tutar girin.");
      return;
    }
    if (!merchant.trim()) {
      setValidationError("Lütfen mağaza veya işletme adı girin.");
      return;
    }

    if (splitByCategory && items.length > 0) {
      const groups = aggregateReceiptItemsByCategory(items, parsedTotal, categoryId);
      const payloads = groups.map((g) => {
        const itemsSummary = g.itemNames.slice(0, 4).join(", ");
        const suffix = g.itemNames.length > 4 ? ` +${g.itemNames.length - 4} ürün` : "";
        return {
          amount: g.amount,
          categoryId: g.categoryId,
          date,
          merchant: merchant.trim(),
          paymentMethod,
          note: note.trim() || (itemsSummary ? `Kalemler: ${itemsSummary}${suffix}` : undefined),
          receiptThumbnail: thumbnail || undefined,
        };
      });
      onSaveSplitExpenses(payloads);
    } else {
      const itemsSummary = items
        .map((i) => i.name)
        .filter(Boolean)
        .slice(0, 4)
        .join(", ");
      onSaveSingleExpense({
        amount: Math.round(parsedTotal * 100) / 100,
        categoryId,
        date,
        merchant: merchant.trim(),
        paymentMethod,
        note: note.trim() || (itemsSummary ? `Ürünler: ${itemsSummary}` : undefined),
        receiptThumbnail: thumbnail || undefined,
      });
    }

    resetScanner();
    onDoneNavigateToExpenses();
  };

  return (
    <section className="space-y-5">
      {/* Hidden file inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        disabled={isScanning || retryCooldownSec > 0}
        className="hidden"
        aria-label="Kamera ile fiş çek"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        disabled={isScanning || retryCooldownSec > 0}
        className="hidden"
        aria-label="Galeriden fiş fotoğrafı yükle"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      {appCheckStatus.error && phase !== "error" && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-4 space-y-2.5 text-left"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-1 min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Güvenlik doğrulaması (App Check) başlatılamadı
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300">
                Fiş okuma özelliği çalışmayabilir. Sayfayı yenileyebilir veya harcamayı manuel girebilirsiniz.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowAppCheckTechDetails((prev) => !prev)}
            aria-expanded={showAppCheckTechDetails}
            className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-amber-200 dark:border-amber-800 bg-white/80 dark:bg-slate-900/70 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2 hover:bg-white dark:hover:bg-slate-900 transition-colors"
          >
            <span>Teknik ayrıntı</span>
            {showAppCheckTechDetails ? (
              <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          {showAppCheckTechDetails && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-white/90 dark:bg-slate-950/70 p-3 text-xs font-mono-num text-slate-700 dark:text-slate-300 space-y-1.5 break-words">
              <p>
                <span className="font-semibold text-slate-900 dark:text-slate-100">Hata kodu:</span>{" "}
                {appCheckStatus.errorCode || "app-check/init-failed"}
              </p>
              <p>
                <span className="font-semibold text-slate-900 dark:text-slate-100">Hata mesajı:</span>{" "}
                {sanitizeTechnicalMessage(appCheckStatus.error)}
              </p>
              <p>
                <span className="font-semibold text-slate-900 dark:text-slate-100">Denenen model:</span>{" "}
                —
              </p>
            </div>
          )}
        </div>
      )}

      {phase === "idle" && (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-10 shadow-sm text-center space-y-6">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center">
            <Camera className="w-8 h-8" aria-hidden="true" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              Fiş Fotoğrafından Otomatik Okuma
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Alışveriş fişinizi çekin veya galeriden seçin. Mağaza, tarih, toplam tutar ve ürün kalemleri yapay zeka ile okunup onayınıza sunulur.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-md mx-auto">
            <button
              type="button"
              disabled={isScanning || retryCooldownSec > 0}
              onClick={() => {
                if (!isScanning && retryCooldownSec <= 0) {
                  cameraInputRef.current?.click();
                }
              }}
              className="w-full sm:flex-1 min-h-[52px] px-5 rounded-2xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              <Camera className="w-5 h-5" />
              <span>Kamera ile Çek</span>
            </button>
            <button
              type="button"
              disabled={isScanning || retryCooldownSec > 0}
              onClick={() => {
                if (!isScanning && retryCooldownSec <= 0) {
                  galleryInputRef.current?.click();
                }
              }}
              className="w-full sm:flex-1 min-h-[52px] px-5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 dark:text-slate-100 font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <ImagePlus className="w-5 h-5" />
              <span>Galeriden Yükle</span>
            </button>
          </div>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onOpenManualEntry()}
              className="min-h-[44px] px-4 text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-teal-600 dark:hover:text-teal-400 inline-flex items-center gap-1.5"
            >
              <PenLine className="w-4 h-4" />
              <span>Fişsiz manuel harcama gir</span>
            </button>
          </div>
        </div>
      )}

      {phase === "loading" && (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 sm:p-12 shadow-sm text-center space-y-4">
          <Loader2 className="w-10 h-10 mx-auto text-teal-600 animate-spin" aria-hidden="true" />
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Fiş Analiz Ediliyor...
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Mağaza adı, tarih, tutar ve ürün kalemleri çıkarılıyor.
            </p>
          </div>
        </div>
      )}

      {phase === "error" && (
        <div
          role="alert"
          className="rounded-3xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800 p-6 sm:p-8 shadow-sm text-center space-y-5"
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <AlertCircle className="w-7 h-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Fiş Okunamadı
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">{errorMsg}</p>
          </div>

          {errorDetails && (
            <div className="max-w-md mx-auto text-left">
              <button
                type="button"
                onClick={() => setShowTechDetails((prev) => !prev)}
                aria-expanded={showTechDetails}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-xs font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <span>Teknik ayrıntı</span>
                {showTechDetails ? (
                  <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
              </button>
              {showTechDetails && (
                <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 p-3 text-xs font-mono-num text-slate-700 dark:text-slate-300 space-y-1.5 break-words">
                  <p>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Hata kodu:</span>{" "}
                    {errorDetails.code || "—"}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">Hata mesajı:</span>{" "}
                    {errorDetails.message || "—"}
                  </p>
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Denenen modeller:
                    </span>
                    {errorDetails.attempts && errorDetails.attempts.length > 0 ? (
                      <ol className="mt-1 list-decimal list-inside space-y-1">
                        {errorDetails.attempts.map((att, idx) => (
                          <li key={`${att.model}-${idx}`}>
                            <span className="font-semibold">{att.model}</span> — {att.code}
                            {att.messageSummary ? `: ${att.messageSummary}` : ""}
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <span> {errorDetails.model || "—"}</span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 max-w-md mx-auto">
            <button
              type="button"
              disabled={retryCooldownSec > 0}
              onClick={resetScanner}
              className="w-full sm:flex-1 min-h-[48px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              <span>
                {retryCooldownSec > 0
                  ? `Tekrar Dene (${retryCooldownSec} sn)`
                  : "Tekrar Dene"}
              </span>
            </button>
            <button
              type="button"
              onClick={() => {
                resetScanner();
                onOpenManualEntry();
              }}
              className="w-full sm:flex-1 min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 font-semibold flex items-center justify-center gap-2"
            >
              <PenLine className="w-4 h-4" />
              <span>Manuel gir</span>
            </button>
          </div>
        </div>
      )}

      {phase === "confirm" && (
        <form
          onSubmit={handleConfirmSave}
          className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Fiş Onay Ekranı
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Okunan bilgileri kontrol edip düzenledikten sonra kaydedin.
              </p>
            </div>
            <button
              type="button"
              onClick={resetScanner}
              className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Yeni Fiş
            </button>
          </div>

          {validationError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-sm text-rose-700 dark:text-rose-300"
            >
              {validationError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
            {/* Thumbnail preview */}
            {thumbnail && (
              <div className="md:col-span-4">
                <img
                  src={thumbnail}
                  alt="Taranan fiş önizlemesi"
                  className="w-full max-h-64 object-contain rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
            )}

            <div className={thumbnail ? "md:col-span-8 space-y-4" : "md:col-span-12 space-y-4"}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="scan-merchant" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Mağaza / İşletme Adı
                  </label>
                  <input
                    id="scan-merchant"
                    type="text"
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="scan-date" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tarih
                  </label>
                  <input
                    id="scan-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  {date && (
                    <p className="mt-1 text-xs text-teal-700 dark:text-teal-400 font-medium">
                      Bu kayıt {getPeriodRange(date, balanceStartDay).shortLabel} dönemine eklenecek.
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="scan-total" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Toplam Tutar (₺)
                  </label>
                  <input
                    id="scan-total"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    value={totalStr}
                    onChange={(e) => setTotalStr(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 font-bold font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>

                {!splitByCategory && (
                  <div>
                    <label htmlFor="scan-category" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Kategori
                    </label>
                    <select
                      id="scan-category"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="scan-payment" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Ödeme Yöntemi
                  </label>
                  <select
                    id="scan-payment"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="scan-note" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Not (İsteğe bağlı)
                  </label>
                  <input
                    id="scan-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Özel not..."
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Line items & split toggle */}
          {items.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Tespit Edilen Kalemler ({items.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Farklı kategorilerdeki ürünleri ayrı harcamalar olarak kaydetmek için bölme seçeneğini açabilirsiniz.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={splitByCategory}
                  onClick={() => setSplitByCategory((s) => !s)}
                  className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-2 shrink-0 transition-colors ${
                    splitByCategory
                      ? "border-teal-600 bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300"
                      : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  }`}
                >
                  <Split className="w-4 h-4" />
                  <span>Kalemleri kategorilere böl: {splitByCategory ? "Açık" : "Kapalı"}</span>
                </button>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                {items.map((item, idx) => (
                  <div
                    key={`${item.name}-${idx}`}
                    className="p-3 bg-slate-50/50 dark:bg-slate-800/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="flex items-center justify-between sm:justify-start gap-2 flex-1 min-w-0">
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.name}
                      </span>
                      <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100 shrink-0">
                        {formatCurrencyTry(item.price)}
                      </span>
                    </div>

                    {splitByCategory && (
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          aria-label={`${item.name} kategorisi`}
                          value={item.categoryId}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setItems((prev) =>
                              prev.map((p, i) => (i === idx ? { ...p, categoryId: nextVal } : p))
                            );
                          }}
                          className="min-h-[38px] px-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
                        >
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setItems((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label={`${item.name} kalemini kaldır`}
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={resetScanner}
              className="flex-1 min-h-[48px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-medium"
            >
              İptal
            </button>
            <button
              type="submit"
              className="flex-1 min-h-[48px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold flex items-center justify-center gap-2 shadow-sm"
            >
              <Check className="w-5 h-5" />
              <span>Kaydet</span>
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
