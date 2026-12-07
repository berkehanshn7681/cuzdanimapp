import { useEffect, useMemo, useRef, useState } from "react";
import {
  Banknote,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  DollarSign,
  Edit2,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DEFAULT_FX_CURRENCIES, GOLD_TYPES } from "../constants/defaults";
import {
  AiClientError,
  fetchLiveRates,
  sanitizeTechnicalMessage,
  type AiErrorTechnicalDetails,
} from "../services/geminiClient";
import type {
  CashHolding,
  FetchedRatesResult,
  FxHolding,
  GoldHolding,
  GoldTypeId,
  SavingsState,
} from "../types/finance";
import { calculateSavingsSummary } from "../utils/calculations";
import {
  formatAmountCompact,
  formatCurrencyTry,
  formatDateTimeTr,
  formatDateTr,
} from "../utils/formatters";

interface SavingsTabProps {
  savings: SavingsState;
  onAddGold: (item: Omit<GoldHolding, "id" | "updatedAt">) => void;
  onUpdateGold: (id: string, patch: Partial<Omit<GoldHolding, "id">>) => void;
  onDeleteGold: (id: string) => void;
  onAddFx: (item: Omit<FxHolding, "id" | "updatedAt">) => void;
  onUpdateFx: (id: string, patch: Partial<Omit<FxHolding, "id">>) => void;
  onDeleteFx: (id: string) => void;
  onAddCash: (item: Omit<CashHolding, "id" | "updatedAt">) => void;
  onUpdateCash: (id: string, patch: Partial<Omit<CashHolding, "id">>) => void;
  onDeleteCash: (id: string) => void;
  onApplyFetchedRates: (
    goldRates: Partial<Record<string, number>>,
    fxRates: Record<string, number>
  ) => void;
}

type ModalKind =
  | { kind: "gold"; editing?: GoldHolding }
  | { kind: "fx"; editing?: FxHolding }
  | { kind: "cash"; editing?: CashHolding }
  | null;

export function SavingsTab({
  savings,
  onAddGold,
  onUpdateGold,
  onDeleteGold,
  onAddFx,
  onUpdateFx,
  onDeleteFx,
  onAddCash,
  onUpdateCash,
  onDeleteCash,
  onApplyFetchedRates,
}: SavingsTabProps) {
  const [modal, setModal] = useState<ModalKind>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Gold form fields
  const [goldType, setGoldType] = useState<GoldTypeId>("gram");
  const [goldAmount, setGoldAmount] = useState("");
  const [goldUnitPrice, setGoldUnitPrice] = useState("");

  // FX form fields
  const [fxCurrencySelect, setFxCurrencySelect] = useState("USD");
  const [fxCustomCurrency, setFxCustomCurrency] = useState("");
  const [fxAmount, setFxAmount] = useState("");
  const [fxRate, setFxRate] = useState("");

  // Cash form fields
  const [cashLabel, setCashLabel] = useState("");
  const [cashAmount, setCashAmount] = useState("");

  // Live rate fetching via Gemini Google Search grounding
  const fetchingRatesRef = useRef(false);
  const [fetchingRates, setFetchingRates] = useState(false);
  const [ratesCooldownSec, setRatesCooldownSec] = useState(0);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [ratesErrorDetails, setRatesErrorDetails] = useState<AiErrorTechnicalDetails | null>(null);
  const [showRatesTechDetails, setShowRatesTechDetails] = useState(false);
  const [fetchedProposal, setFetchedProposal] = useState<FetchedRatesResult | null>(null);
  const [draftGoldRates, setDraftGoldRates] = useState<Record<string, string>>({});
  const [draftFxRates, setDraftFxRates] = useState<Record<string, string>>({});

  useEffect(() => {
    if (ratesCooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setRatesCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [ratesCooldownSec]);

  const summary = useMemo(() => calculateSavingsSummary(savings), [savings]);

  const goldLabelMap = useMemo(
    () => new Map(GOLD_TYPES.map((g) => [g.id, g])),
    []
  );

  const nonZeroDistribution = useMemo(
    () => summary.distribution.filter((d) => d.value > 0),
    [summary.distribution]
  );

  const historyChartData = useMemo(
    () =>
      savings.history.map((h) => ({
        dateLabel: formatDateTr(h.date.slice(0, 10)),
        total: h.totalTry,
        note: h.note,
      })),
    [savings.history]
  );

  const openGoldModal = (editing?: GoldHolding) => {
    setFormError(null);
    if (editing) {
      setGoldType(editing.type);
      setGoldAmount(String(editing.amount));
      setGoldUnitPrice(String(editing.unitPriceTry));
    } else {
      setGoldType("gram");
      setGoldAmount("");
      setGoldUnitPrice("");
    }
    setModal({ kind: "gold", editing });
  };

  const openFxModal = (editing?: FxHolding) => {
    setFormError(null);
    if (editing) {
      const isDefault = DEFAULT_FX_CURRENCIES.includes(editing.currency);
      setFxCurrencySelect(isDefault ? editing.currency : "CUSTOM");
      setFxCustomCurrency(isDefault ? "" : editing.currency);
      setFxAmount(String(editing.amount));
      setFxRate(String(editing.rateTry));
    } else {
      setFxCurrencySelect("USD");
      setFxCustomCurrency("");
      setFxAmount("");
      setFxRate("");
    }
    setModal({ kind: "fx", editing });
  };

  const openCashModal = (editing?: CashHolding) => {
    setFormError(null);
    if (editing) {
      setCashLabel(editing.label);
      setCashAmount(String(editing.amountTry));
    } else {
      setCashLabel("");
      setCashAmount("");
    }
    setModal({ kind: "cash", editing });
  };

  const handleSaveGold = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(goldAmount.replace(",", "."));
    const price = Number(goldUnitPrice.replace(",", "."));
    if (!goldAmount.trim() || Number.isNaN(amt) || amt <= 0) {
      setFormError("Lütfen sıfırdan büyük bir miktar girin.");
      return;
    }
    if (!goldUnitPrice.trim() || Number.isNaN(price) || price <= 0) {
      setFormError("Lütfen sıfırdan büyük güncel birim fiyat (₺) girin.");
      return;
    }
    if (modal?.kind === "gold" && modal.editing) {
      onUpdateGold(modal.editing.id, {
        type: goldType,
        amount: amt,
        unitPriceTry: price,
      });
    } else {
      onAddGold({ type: goldType, amount: amt, unitPriceTry: price });
    }
    setModal(null);
  };

  const handleSaveFx = (e: React.FormEvent) => {
    e.preventDefault();
    const code =
      fxCurrencySelect === "CUSTOM"
        ? fxCustomCurrency.trim().toUpperCase()
        : fxCurrencySelect;
    const amt = Number(fxAmount.replace(",", "."));
    const rate = Number(fxRate.replace(",", "."));

    if (!code || code.length < 2 || code.length > 6) {
      setFormError("Lütfen geçerli bir döviz kodu girin (örn. USD, CHF).");
      return;
    }
    if (!fxAmount.trim() || Number.isNaN(amt) || amt <= 0) {
      setFormError("Lütfen sıfırdan büyük bir döviz miktarı girin.");
      return;
    }
    if (!fxRate.trim() || Number.isNaN(rate) || rate <= 0) {
      setFormError("Lütfen sıfırdan büyük güncel kur (₺) girin.");
      return;
    }

    if (modal?.kind === "fx" && modal.editing) {
      onUpdateFx(modal.editing.id, { currency: code, amount: amt, rateTry: rate });
    } else {
      onAddFx({ currency: code, amount: amt, rateTry: rate });
    }
    setModal(null);
  };

  const handleSaveCash = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(cashAmount.replace(",", "."));
    if (!cashLabel.trim()) {
      setFormError("Lütfen bir nakit kalem adı girin (örn. Cüzdan, Banka hesabı).");
      return;
    }
    if (!cashAmount.trim() || Number.isNaN(amt) || amt < 0) {
      setFormError("Lütfen geçerli bir TL tutarı girin (negatif olamaz).");
      return;
    }
    if (modal?.kind === "cash" && modal.editing) {
      onUpdateCash(modal.editing.id, { label: cashLabel.trim(), amountTry: amt });
    } else {
      onAddCash({ label: cashLabel.trim(), amountTry: amt });
    }
    setModal(null);
  };

  const handleFetchRates = async () => {
    if (fetchingRatesRef.current || fetchingRates || ratesCooldownSec > 0) return;
    fetchingRatesRef.current = true;
    setFetchingRates(true);
    setRatesError(null);
    setRatesErrorDetails(null);
    setShowRatesTechDetails(false);
    try {
      const fxCodes = Array.from(
        new Set([...DEFAULT_FX_CURRENCIES, ...savings.fx.map((f) => f.currency)])
      );
      const result = await fetchLiveRates(fxCodes);
      setFetchedProposal(result);
      setRatesCooldownSec(0);

      const gDraft: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.gold)) {
        if (v) gDraft[k] = String(v);
      }
      setDraftGoldRates(gDraft);

      const fDraft: Record<string, string> = {};
      for (const [k, v] of Object.entries(result.fx)) {
        if (v) fDraft[k] = String(v);
      }
      setDraftFxRates(fDraft);
    } catch (err) {
      if (err instanceof AiClientError) {
        setRatesError(err.message);
        setRatesErrorDetails(err.technicalDetails);
        if (err.retryAfterSeconds && err.retryAfterSeconds > 0) {
          setRatesCooldownSec(err.retryAfterSeconds);
        }
      } else {
        const details: AiErrorTechnicalDetails = {
          code: "client/rates-error",
          message: sanitizeTechnicalMessage(
            err instanceof Error ? err.message : String(err || "Bilinmeyen hata")
          ),
          model: "—",
        };
        console.error("[Cüzdanım Kur Hatası]", details);
        setRatesError(
          err instanceof Error
            ? err.message
            : "Güncel fiyatlar çekilemedi. Fiyatları manuel olarak güncelleyebilirsiniz."
        );
        setRatesErrorDetails(details);
      }
    } finally {
      fetchingRatesRef.current = false;
      setFetchingRates(false);
    }
  };

  const handleApproveRates = () => {
    const parsedGold: Record<string, number> = {};
    for (const [k, v] of Object.entries(draftGoldRates)) {
      const n = Number(v.replace(",", "."));
      if (Number.isFinite(n) && n > 0) parsedGold[k] = n;
    }
    const parsedFx: Record<string, number> = {};
    for (const [k, v] of Object.entries(draftFxRates)) {
      const n = Number(v.replace(",", "."));
      if (Number.isFinite(n) && n > 0) parsedFx[k] = n;
    }
    onApplyFetchedRates(parsedGold, parsedFx);
    setFetchedProposal(null);
  };

  const hasAnyHoldings =
    savings.gold.length > 0 || savings.fx.length > 0 || savings.cash.length > 0;

  return (
    <section className="space-y-5">
      {/* Top Total Portfolio Card + Distribution Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm flex flex-col justify-between space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                Toplam Birikim Değeri
              </span>
              <p className="mt-1.5 text-3xl sm:text-4xl font-extrabold font-display tabular-nums tracking-tight text-slate-900 dark:text-slate-100">
                {formatCurrencyTry(summary.totalTry)}
              </p>
            </div>

            <button
              type="button"
              onClick={handleFetchRates}
              disabled={fetchingRates || ratesCooldownSec > 0}
              className="min-h-[44px] px-4 rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors shrink-0"
            >
              {fetchingRates ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>
                {fetchingRates
                  ? "Fiyatlar Çekiliyor..."
                  : ratesCooldownSec > 0
                  ? `Tekrar Dene (${ratesCooldownSec} sn)`
                  : "Güncel fiyatları getir"}
              </span>
            </button>
          </div>

          {ratesError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs sm:text-sm text-amber-800 dark:text-amber-300 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <span>{ratesError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setRatesError(null);
                    setRatesErrorDetails(null);
                  }}
                  aria-label="Uyarıyı kapat"
                  className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/50 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {ratesErrorDetails && (
                <div>
                  <button
                    type="button"
                    onClick={() => setShowRatesTechDetails((prev) => !prev)}
                    aria-expanded={showRatesTechDetails}
                    className="w-full min-h-[34px] px-3 py-1 rounded-lg border border-amber-200 dark:border-amber-800 bg-white/70 dark:bg-slate-900/60 text-xs font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2"
                  >
                    <span>Teknik ayrıntı</span>
                    {showRatesTechDetails ? (
                      <ChevronUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                  </button>
                  {showRatesTechDetails && (
                    <div className="mt-1.5 rounded-lg border border-amber-200 dark:border-amber-800 bg-white/90 dark:bg-slate-950/70 p-2.5 text-xs font-mono-num text-slate-700 dark:text-slate-300 space-y-1 break-words">
                      <p>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">Hata kodu:</span>{" "}
                        {ratesErrorDetails.code || "—"}
                      </p>
                      <p>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">Hata mesajı:</span>{" "}
                        {ratesErrorDetails.message || "—"}
                      </p>
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          Denenen modeller:
                        </span>
                        {ratesErrorDetails.attempts && ratesErrorDetails.attempts.length > 0 ? (
                          <ol className="mt-1 list-decimal list-inside space-y-1">
                            {ratesErrorDetails.attempts.map((att, idx) => (
                              <li key={`${att.model}-${idx}`}>
                                <span className="font-semibold">{att.model}</span> — {att.code}
                                {att.messageSummary ? `: ${att.messageSummary}` : ""}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <span> {ratesErrorDetails.model || "—"}</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            {summary.distribution.map((d) => (
              <div key={d.key} className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: d.color }}
                  />
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {d.name}
                  </span>
                </div>
                <p className="text-sm sm:text-base font-bold font-mono-num text-slate-900 dark:text-slate-100 truncate">
                  {formatCurrencyTry(d.value)}
                </p>
                <p className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                  %{d.percentage}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* Distribution Donut Chart */}
        <div className="lg:col-span-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-2">
            Varlık Dağılımı
          </h3>
          {!hasAnyHoldings || nonZeroDistribution.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-48 text-center text-sm text-slate-500 dark:text-slate-400">
              Altın, döviz veya nakit ekledikçe dağılım grafiği burada görünür.
            </div>
          ) : (
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={nonZeroDistribution}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {nonZeroDistribution.map((entry) => (
                      <Cell key={entry.key} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const item = payload[0];
                      return (
                        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 shadow-lg text-xs">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{String(item.name)}</p>
                          <p className="font-mono-num text-teal-600 dark:text-teal-400 font-bold">
                            {formatCurrencyTry(Number(item.value))}
                          </p>
                        </div>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Fetched Rates Approval Panel */}
      {fetchedProposal && (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-teal-300 dark:border-teal-800 p-5 shadow-sm space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Güncel Piyasa Fiyatları Önizlemesi
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fiyatları onaylamadan önce dilediğiniz gibi düzenleyebilirsiniz.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setFetchedProposal(null)}
              aria-label="Fiyat önizlemesini kapat"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-amber-700 dark:text-amber-400">
                Altın Birim Fiyatları (₺)
              </h4>
              <div className="space-y-2">
                {GOLD_TYPES.map((gt) => (
                  <div key={gt.id} className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`rate-gold-${gt.id}`}
                      className="text-xs sm:text-sm text-slate-700 dark:text-slate-300"
                    >
                      {gt.label}
                    </label>
                    <input
                      id={`rate-gold-${gt.id}`}
                      type="number"
                      step="0.01"
                      value={draftGoldRates[gt.id] ?? ""}
                      onChange={(e) =>
                        setDraftGoldRates((p) => ({ ...p, [gt.id]: e.target.value }))
                      }
                      className="w-28 min-h-[38px] px-2.5 text-right text-sm font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-blue-700 dark:text-blue-400">
                Döviz Kurları (₺)
              </h4>
              <div className="space-y-2">
                {Object.keys(draftFxRates).map((code) => (
                  <div key={code} className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`rate-fx-${code}`}
                      className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-300"
                    >
                      1 {code}
                    </label>
                    <input
                      id={`rate-fx-${code}`}
                      type="number"
                      step="0.0001"
                      value={draftFxRates[code] ?? ""}
                      onChange={(e) =>
                        setDraftFxRates((p) => ({ ...p, [code]: e.target.value }))
                      }
                      className="w-28 min-h-[38px] px-2.5 text-right text-sm font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {fetchedProposal.sources && fetchedProposal.sources.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span>Kaynaklar:</span>
              {fetchedProposal.sources.map((src, i) => (
                <a
                  key={`${src.uri}-${i}`}
                  href={src.uri}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline"
                >
                  <span className="truncate max-w-[160px]">{src.title}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          )}

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFetchedProposal(null)}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
            >
              İptal
            </button>
            <button
              type="button"
              onClick={handleApproveRates}
              className="flex-1 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>Onayla ve Portföye Uygula</span>
            </button>
          </div>
        </div>
      )}

      {/* 3 Sections: ALTIN, DÖVİZ, NAKİT */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* ALTIN */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                <Coins className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">ALTIN</h3>
                <p className="text-xs font-mono-num font-semibold text-amber-700 dark:text-amber-400">
                  {formatCurrencyTry(summary.goldTry)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openGoldModal()}
              aria-label="Altın varlığı ekle"
              className="min-w-[40px] min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>Ekle</span>
            </button>
          </div>

          {savings.gold.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              Henüz altın birikimi eklenmedi.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savings.gold.map((g) => {
                const meta = goldLabelMap.get(g.type);
                const total = g.amount * g.unitPriceTry;
                return (
                  <div key={g.id} className="py-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {meta?.label ?? g.type}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                        {formatAmountCompact(g.amount)} {meta?.unitLabel ?? "adet"} ×{" "}
                        {formatCurrencyTry(g.unitPriceTry)}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Güncelleme: {formatDateTimeTr(g.updatedAt)}
                        {g.createdByName ? ` · ${g.createdByName.split(" ")[0]}` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <p className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
                        {formatCurrencyTry(total)}
                      </p>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openGoldModal(g)}
                          aria-label={`${meta?.label ?? g.type} düzenle`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteGold(g.id)}
                          aria-label={`${meta?.label ?? g.type} sil`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* DÖVİZ */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <DollarSign className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">DÖVİZ</h3>
                <p className="text-xs font-mono-num font-semibold text-blue-700 dark:text-blue-400">
                  {formatCurrencyTry(summary.fxTry)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openFxModal()}
              aria-label="Döviz varlığı ekle"
              className="min-w-[40px] min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>Ekle</span>
            </button>
          </div>

          {savings.fx.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              Henüz döviz birikimi eklenmedi.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savings.fx.map((f) => {
                const total = f.amount * f.rateTry;
                return (
                  <div key={f.id} className="py-3 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {f.currency}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num mt-0.5">
                        {formatAmountCompact(f.amount)} {f.currency} ×{" "}
                        {formatCurrencyTry(f.rateTry)}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        Güncelleme: {formatDateTimeTr(f.updatedAt)}
                        {f.createdByName ? ` · ${f.createdByName.split(" ")[0]}` : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-1">
                      <p className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
                        {formatCurrencyTry(total)}
                      </p>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openFxModal(f)}
                          aria-label={`${f.currency} düzenle`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFx(f.id)}
                          aria-label={`${f.currency} sil`}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* NAKİT */}
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                <Banknote className="w-5 h-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">NAKİT</h3>
                <p className="text-xs font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                  {formatCurrencyTry(summary.cashTry)}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => openCashModal()}
              aria-label="Nakit kalemi ekle"
              className="min-w-[40px] min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>Ekle</span>
            </button>
          </div>

          {savings.cash.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              Henüz TL nakit kalemi eklenmedi.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savings.cash.map((c) => (
                <div key={c.id} className="py-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {c.label}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Güncelleme: {formatDateTimeTr(c.updatedAt)}
                      {c.createdByName ? ` · ${c.createdByName.split(" ")[0]}` : ""}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-1">
                    <p className="text-sm font-bold font-mono-num text-slate-900 dark:text-slate-100">
                      {formatCurrencyTry(c.amountTry)}
                    </p>
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openCashModal(c)}
                        aria-label={`${c.label} düzenle`}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCash(c.id)}
                        aria-label={`${c.label} sil`}
                        className="min-w-[34px] min-h-[34px] flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Savings History Line Chart */}
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <TrendingUp className="w-5 h-5 text-teal-600" aria-hidden="true" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Birikim Gelişim Geçmişi
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Her ekleme, güncelleme ve kur değişiminde toplam birikim değişimi kaydedilir.
            </p>
          </div>
        </div>

        {historyChartData.length === 0 ? (
          <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Henüz birikim hareket geçmişi oluşmadı.
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={historyChartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" className="dark:opacity-20" />
                <XAxis
                  dataKey="dateLabel"
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: "#64748b" }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => formatAmountCompact(Number(v))}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const p = payload[0].payload as { dateLabel?: string; total?: number; note?: string };
                    return (
                      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2 shadow-lg text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {p.dateLabel}
                          {p.note ? ` · ${p.note}` : ""}
                        </p>
                        <p className="font-mono-num text-teal-600 dark:text-teal-400 font-bold">
                          {formatCurrencyTry(Number(p.total ?? 0))}
                        </p>
                      </div>
                    );
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="total"
                  stroke="#0D9488"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#0D9488" }}
                  activeDot={{ r: 6 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Add / Edit Modal for Gold / FX / Cash */}
      {modal && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="savings-modal-title"
        >
          <div className="w-full sm:max-w-md bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="savings-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {modal.kind === "gold"
                  ? modal.editing
                    ? "Altın Düzenle"
                    : "Altın Ekle"
                  : modal.kind === "fx"
                  ? modal.editing
                    ? "Döviz Düzenle"
                    : "Döviz Ekle"
                  : modal.editing
                  ? "Nakit Düzenle"
                  : "Nakit Kalemi Ekle"}
              </h3>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="Kapat"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
              >
                {formError}
              </div>
            )}

            {modal.kind === "gold" && (
              <form onSubmit={handleSaveGold} className="space-y-4">
                <div>
                  <label htmlFor="gold-type" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Altın Türü
                  </label>
                  <select
                    id="gold-type"
                    value={goldType}
                    onChange={(e) => setGoldType(e.target.value as GoldTypeId)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  >
                    {GOLD_TYPES.map((gt) => (
                      <option key={gt.id} value={gt.id}>
                        {gt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="gold-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Miktar ({goldLabelMap.get(goldType)?.unitLabel ?? "adet"})
                    </label>
                    <input
                      id="gold-amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      value={goldAmount}
                      onChange={(e) => setGoldAmount(e.target.value)}
                      placeholder="Örn. 5"
                      className="w-full min-h-[44px] px-3 font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="gold-price" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Birim Fiyat (₺)
                    </label>
                    <input
                      id="gold-price"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      value={goldUnitPrice}
                      onChange={(e) => setGoldUnitPrice(e.target.value)}
                      placeholder="Örn. 3150"
                      className="w-full min-h-[44px] px-3 font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                >
                  Kaydet
                </button>
              </form>
            )}

            {modal.kind === "fx" && (
              <form onSubmit={handleSaveFx} className="space-y-4">
                <div>
                  <label htmlFor="fx-currency" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Para Birimi
                  </label>
                  <select
                    id="fx-currency"
                    value={fxCurrencySelect}
                    onChange={(e) => setFxCurrencySelect(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  >
                    {DEFAULT_FX_CURRENCIES.map((code) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                    <option value="CUSTOM">Diğer (Özel para birimi)</option>
                  </select>
                </div>
                {fxCurrencySelect === "CUSTOM" && (
                  <div>
                    <label htmlFor="fx-custom" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Para Birimi Kodu (Örn. CHF, JPY)
                    </label>
                    <input
                      id="fx-custom"
                      type="text"
                      maxLength={6}
                      value={fxCustomCurrency}
                      onChange={(e) => setFxCustomCurrency(e.target.value.toUpperCase())}
                      placeholder="CHF"
                      className="w-full min-h-[44px] px-3 uppercase rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="fx-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Miktar
                    </label>
                    <input
                      id="fx-amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.01"
                      value={fxAmount}
                      onChange={(e) => setFxAmount(e.target.value)}
                      placeholder="Örn. 500"
                      className="w-full min-h-[44px] px-3 font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label htmlFor="fx-rate" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Güncel Kur (₺)
                    </label>
                    <input
                      id="fx-rate"
                      type="number"
                      inputMode="decimal"
                      step="0.0001"
                      min="0.0001"
                      value={fxRate}
                      onChange={(e) => setFxRate(e.target.value)}
                      placeholder="Örn. 35,10"
                      className="w-full min-h-[44px] px-3 font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                >
                  Kaydet
                </button>
              </form>
            )}

            {modal.kind === "cash" && (
              <form onSubmit={handleSaveCash} className="space-y-4">
                <div>
                  <label htmlFor="cash-label" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Nakit Kalemi Adı
                  </label>
                  <input
                    id="cash-label"
                    type="text"
                    value={cashLabel}
                    onChange={(e) => setCashLabel(e.target.value)}
                    placeholder="Örn. Cüzdan, Banka hesabı, Yastık altı"
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label htmlFor="cash-amount" className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Tutar (₺)
                  </label>
                  <input
                    id="cash-amount"
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={cashAmount}
                    onChange={(e) => setCashAmount(e.target.value)}
                    placeholder="Örn. 12500"
                    className="w-full min-h-[44px] px-3 font-mono-num rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[48px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                >
                  Kaydet
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
