import type {
  Category,
  CategoryIconKey,
  FinanceDataState,
  GoldTypeId,
} from "../types/finance";
import {
  DEFAULT_BALANCE_START_DAY,
  getCurrentPeriodKey,
  normalizeStartDay,
  shiftPeriod,
} from "../utils/balancePeriod";

export const STORAGE_KEY = "cuzdanim_finance_v1";

export const OTHER_CATEGORY_ID = "cat_diger";

export const CATEGORY_ICON_OPTIONS: Array<{ key: CategoryIconKey; label: string }> = [
  { key: "Utensils", label: "Yemek" },
  { key: "ShoppingBasket", label: "Market" },
  { key: "Coffee", label: "Sosyal" },
  { key: "Dumbbell", label: "Spor" },
  { key: "Car", label: "Ulaşım" },
  { key: "Sparkles", label: "Bakım" },
  { key: "Shirt", label: "Giyim" },
  { key: "HeartPulse", label: "Sağlık" },
  { key: "Home", label: "Konut" },
  { key: "GraduationCap", label: "Eğitim" },
  { key: "Laptop", label: "Teknoloji" },
  { key: "Package", label: "Diğer" },
  { key: "Plane", label: "Seyahat" },
  { key: "Gift", label: "Hediye" },
  { key: "Music", label: "Müzik" },
  { key: "PawPrint", label: "Evcil" },
];

export const CATEGORY_COLOR_PALETTE = [
  "#0D9488", // Teal
  "#EA580C", // Orange
  "#E11D48", // Rose
  "#2563EB", // Blue
  "#7C3AED", // Violet
  "#D97706", // Amber
  "#059669", // Emerald
  "#DB2777", // Pink
  "#4F46E5", // Indigo
  "#0284C7", // Sky
  "#65A30D", // Lime
  "#64748B", // Slate
];

export const DEFAULT_CATEGORIES: Category[] = [
  { id: "cat_gida", name: "Gıda", color: "#EA580C", icon: "Utensils", isDefault: true },
  { id: "cat_market", name: "Market", color: "#059669", icon: "ShoppingBasket", isDefault: true },
  { id: "cat_sosyal", name: "Sosyal", color: "#DB2777", icon: "Coffee", isDefault: true },
  { id: "cat_spor", name: "Spor", color: "#0D9488", icon: "Dumbbell", isDefault: true },
  { id: "cat_ulasim", name: "Ulaşım", color: "#2563EB", icon: "Car", isDefault: true },
  { id: "cat_bakim", name: "Kişisel Bakım", color: "#7C3AED", icon: "Sparkles", isDefault: true },
  { id: "cat_giyim", name: "Giyim", color: "#E11D48", icon: "Shirt", isDefault: true },
  { id: "cat_saglik", name: "Sağlık", color: "#DC2626", icon: "HeartPulse", isDefault: true },
  { id: "cat_fatura", name: "Fatura & Konut", color: "#4F46E5", icon: "Home", isDefault: true },
  { id: "cat_egitim", name: "Eğitim", color: "#D97706", icon: "GraduationCap", isDefault: true },
  { id: "cat_teknoloji", name: "Teknoloji", color: "#0284C7", icon: "Laptop", isDefault: true },
  { id: OTHER_CATEGORY_ID, name: "Diğer", color: "#64748B", icon: "Package", isDefault: true },
];

export const GOLD_TYPES: Array<{ id: GoldTypeId; label: string; unitLabel: string }> = [
  { id: "gram", label: "Gram Altın", unitLabel: "gr" },
  { id: "ceyrek", label: "Çeyrek Altın", unitLabel: "adet" },
  { id: "yarim", label: "Yarım Altın", unitLabel: "adet" },
  { id: "tam", label: "Tam Altın", unitLabel: "adet" },
  { id: "cumhuriyet", label: "Cumhuriyet Altını", unitLabel: "adet" },
  { id: "bilezik22", label: "22 Ayar Bilezik (Gram)", unitLabel: "gr" },
];

export const DEFAULT_FX_CURRENCIES = ["USD", "EUR", "GBP"];

export function createEmptyState(
  theme: "light" | "dark" = "light",
  balanceStartDay: number = DEFAULT_BALANCE_START_DAY,
  useCustomPeriodForMonthlyViews: boolean = true,
  hasSeenCustomPeriodNotice: boolean = false
): FinanceDataState {
  return {
    version: 3,
    theme,
    balanceStartDay: normalizeStartDay(balanceStartDay),
    useCustomPeriodForMonthlyViews,
    hasSeenCustomPeriodNotice,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    expenses: [],
    budgets: {},
    monthlyBalances: {},
    extraIncomes: [],
    savings: {
      gold: [],
      fx: [],
      cash: [],
      history: [],
    },
  };
}

function isoDateDaysAgo(baseDate: Date, daysAgo: number): string {
  const d = new Date(baseDate);
  d.setDate(d.getDate() - daysAgo);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function createSampleData(
  referenceDate: Date = new Date(),
  theme: "light" | "dark" = "light",
  balanceStartDay: number = DEFAULT_BALANCE_START_DAY,
  useCustomPeriodForMonthlyViews: boolean = true,
  hasSeenCustomPeriodNotice: boolean = true
): FinanceDataState {
  const safeStartDay = normalizeStartDay(balanceStartDay);
  const today = isoDateDaysAgo(referenceDate, 0);
  const yesterday = isoDateDaysAgo(referenceDate, 1);

  const expenses = [
    {
      id: "exp_s1",
      amount: 1285.5,
      categoryId: "cat_market",
      date: today,
      merchant: "Migros Jet",
      paymentMethod: "Kredi Kartı" as const,
      note: "Haftalık mutfak alışverişi",
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 2).toISOString(),
    },
    {
      id: "exp_s2",
      amount: 245.0,
      categoryId: "cat_sosyal",
      date: today,
      merchant: "Kronotrop Kahve",
      paymentMethod: "Banka Kartı" as const,
      note: "Arkadaşlarla kahve & tatlı",
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 5).toISOString(),
    },
    {
      id: "exp_s3",
      amount: 680.0,
      categoryId: "cat_ulasim",
      date: yesterday,
      merchant: "Shell Akaryakıt",
      paymentMethod: "Kredi Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 24).toISOString(),
    },
    {
      id: "exp_s4",
      amount: 540.0,
      categoryId: "cat_gida",
      date: yesterday,
      merchant: "Köfteci Yusuf",
      paymentMethod: "Nakit" as const,
      note: "Akşam yemeği",
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 27).toISOString(),
    },
    {
      id: "exp_s5",
      amount: 1950.0,
      categoryId: "cat_fatura",
      date: isoDateDaysAgo(referenceDate, 3),
      merchant: "İGDAŞ & Elektrik",
      paymentMethod: "Banka Kartı" as const,
      note: "Aylık fatura ödemeleri",
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 72).toISOString(),
    },
    {
      id: "exp_s6",
      amount: 1450.0,
      categoryId: "cat_spor",
      date: isoDateDaysAgo(referenceDate, 5),
      merchant: "MACFit Üyelik",
      paymentMethod: "Kredi Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 120).toISOString(),
    },
    {
      id: "exp_s7",
      amount: 890.0,
      categoryId: "cat_market",
      date: isoDateDaysAgo(referenceDate, 8),
      merchant: "BİM Market",
      paymentMethod: "Banka Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 192).toISOString(),
    },
    {
      id: "exp_s8",
      amount: 1620.0,
      categoryId: "cat_giyim",
      date: isoDateDaysAgo(referenceDate, 11),
      merchant: "Mavi Mağaza",
      paymentMethod: "Kredi Kartı" as const,
      note: "Kışlık kazak",
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 264).toISOString(),
    },
    {
      id: "exp_s9",
      amount: 430.0,
      categoryId: "cat_bakim",
      date: isoDateDaysAgo(referenceDate, 14),
      merchant: "Gratis",
      paymentMethod: "Banka Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 336).toISOString(),
    },
    {
      id: "exp_s10",
      amount: 1100.0,
      categoryId: "cat_market",
      date: isoDateDaysAgo(referenceDate, 32),
      merchant: "CarrefourSA",
      paymentMethod: "Kredi Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 768).toISOString(),
    },
    {
      id: "exp_s11",
      amount: 720.0,
      categoryId: "cat_sosyal",
      date: isoDateDaysAgo(referenceDate, 34),
      merchant: "Paribu Cineverse & Yemek",
      paymentMethod: "Kredi Kartı" as const,
      createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 816).toISOString(),
    },
  ];

  const nowIso = referenceDate.toISOString();
  const activePeriodKey = getCurrentPeriodKey(safeStartDay, referenceDate);
  const prevPeriodKey = shiftPeriod(activePeriodKey, -1);

  return {
    version: 3,
    theme,
    balanceStartDay: safeStartDay,
    useCustomPeriodForMonthlyViews,
    hasSeenCustomPeriodNotice,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    expenses,
    budgets: {
      cat_market: 2500, // 2175.50 / 2500 = 87% -> sarı uyarı!
      cat_sosyal: 1200,
      cat_fatura: 1800, // 1950 / 1800 = 108% -> kırmızı uyarı!
      cat_ulasim: 1500,
    },
    monthlyBalances: {
      [prevPeriodKey]: {
        monthKey: prevPeriodKey,
        startingBalance: 6500,
        carryOverFromPrev: false,
        note: "Önceki dönem bütçesi",
        updatedAt: nowIso,
      },
      [activePeriodKey]: {
        monthKey: activePeriodKey,
        startingBalance: 18500,
        carryOverFromPrev: true,
        note: "Maaş",
        updatedAt: nowIso,
      },
    },
    extraIncomes: [
      {
        id: "inc_s1",
        amount: 3200,
        date: isoDateDaysAgo(referenceDate, 1),
        description: "Serbest proje ödemesi",
        createdAt: new Date(referenceDate.getTime() - 1000 * 60 * 60 * 24).toISOString(),
      },
    ],
    savings: {
      gold: [
        { id: "gold_1", type: "gram", amount: 12.5, unitPriceTry: 3150, updatedAt: nowIso },
        { id: "gold_2", type: "ceyrek", amount: 4, unitPriceTry: 5250, updatedAt: nowIso },
      ],
      fx: [
        { id: "fx_1", currency: "USD", amount: 850, rateTry: 35.1, updatedAt: nowIso },
        { id: "fx_2", currency: "EUR", amount: 400, rateTry: 37.2, updatedAt: nowIso },
      ],
      cash: [
        { id: "cash_1", label: "Banka Vadesiz Hesap", amountTry: 24500, updatedAt: nowIso },
        { id: "cash_2", label: "Cüzdan", amountTry: 2800, updatedAt: nowIso },
      ],
      history: [
        {
          id: "hist_1",
          date: isoDateDaysAgo(referenceDate, 60),
          totalTry: 108400,
          goldTry: 46000,
          fxTry: 40400,
          cashTry: 22000,
          note: "Başlangıç birikimi",
        },
        {
          id: "hist_2",
          date: isoDateDaysAgo(referenceDate, 30),
          totalTry: 119850,
          goldTry: 52500,
          fxTry: 42350,
          cashTry: 25000,
          note: "Aylık düzenli ekleme",
        },
        {
          id: "hist_3",
          date: today,
          totalTry: 132390,
          goldTry: 60375,
          fxTry: 44715,
          cashTry: 27300,
          note: "Güncel portföy",
        },
      ],
    },
  };
}
