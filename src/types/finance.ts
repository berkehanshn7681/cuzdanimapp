export type TabKey = "overview" | "expenses" | "scan" | "savings";

export type ThemeMode = "light" | "dark";

export type PeriodType = "daily" | "weekly" | "monthly" | "yearly";

export type PaymentMethod = "Nakit" | "Kredi Kartı" | "Banka Kartı";

export type CategoryIconKey =
  | "Utensils"
  | "ShoppingBasket"
  | "Coffee"
  | "Dumbbell"
  | "Car"
  | "Sparkles"
  | "Shirt"
  | "HeartPulse"
  | "Home"
  | "GraduationCap"
  | "Laptop"
  | "Package"
  | "Plane"
  | "Gift"
  | "Music"
  | "PawPrint";

export interface Category {
  id: string;
  name: string;
  color: string;
  icon: CategoryIconKey;
  isDefault?: boolean;
}

export type SyncStatus = "synced" | "syncing" | "offline";

export interface Expense {
  id: string;
  amount: number;
  categoryId: string;
  date: string; // YYYY-MM-DD
  merchant: string;
  paymentMethod: PaymentMethod;
  note?: string;
  receiptThumbnail?: string; // compressed base64 data URL (<= 200px, <= ~40KB)
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
  createdByEmail?: string;
  updatedAt?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export type BudgetMap = Record<string, number>;

export type GoldTypeId =
  | "gram"
  | "ceyrek"
  | "yarim"
  | "tam"
  | "cumhuriyet"
  | "bilezik22";

export interface GoldHolding {
  id: string;
  type: GoldTypeId;
  amount: number;
  unitPriceTry: number;
  updatedAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface FxHolding {
  id: string;
  currency: string;
  amount: number;
  rateTry: number;
  updatedAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface CashHolding {
  id: string;
  label: string;
  amountTry: number;
  updatedAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface SavingsHistoryPoint {
  id: string;
  date: string; // ISO string or YYYY-MM-DD HH:mm
  totalTry: number;
  goldTry: number;
  fxTry: number;
  cashTry: number;
  note: string;
  createdByUid?: string;
  createdByName?: string;
  createdAt?: string;
}

export interface SavingsState {
  gold: GoldHolding[];
  fx: FxHolding[];
  cash: CashHolding[];
  history: SavingsHistoryPoint[];
}

export interface MonthlyBalanceConfig {
  monthKey: string; // "YYYY-MM", örn. "2026-12"
  startingBalance: number;
  carryOverFromPrev: boolean;
  note?: string;
  updatedAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedByUid?: string;
  updatedByName?: string;
}

export interface ExtraIncome {
  id: string;
  amount: number;
  date: string; // "YYYY-MM-DD"
  description: string;
  createdAt: string;
  createdByUid?: string;
  createdByName?: string;
  updatedAt?: string;
}

export interface FinanceDataState {
  version: number;
  theme: ThemeMode;
  balanceStartDay: number;
  useCustomPeriodForMonthlyViews: boolean;
  hasSeenCustomPeriodNotice: boolean;
  categories: Category[];
  expenses: Expense[];
  budgets: BudgetMap;
  monthlyBalances: Record<string, MonthlyBalanceConfig>;
  extraIncomes: ExtraIncome[];
  savings: SavingsState;
}

export interface ReceiptScannedItem {
  name: string;
  price: number;
  suggestedCategory: string;
}

export interface ReceiptAnalysisResult {
  merchant: string;
  date: string;
  totalAmount: number;
  currency: string;
  suggestedCategory: string;
  items: ReceiptScannedItem[];
}

export interface FetchedRatesResult {
  gold: Partial<Record<GoldTypeId, number>>;
  fx: Record<string, number>;
  fetchedAt: string;
  sources: Array<{ title: string; uri: string }>;
}
