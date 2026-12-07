import type { Category, Expense } from "../types/finance";

const tryNumberFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactNumberFormatter = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

const turkishMonths = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

export const TURKISH_SHORT_MONTHS = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
];

export const TURKISH_WEEKDAYS_SHORT = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export function formatCurrencyTry(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${tryNumberFormatter.format(safe)} ₺`;
}

export function formatAmountCompact(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return compactNumberFormatter.format(safe);
}

export function formatDateTr(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const parsed = new Date(isoDate);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    const dd = String(parsed.getDate()).padStart(2, "0");
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const yyyy = parsed.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }
  const [yyyy, mm, dd] = isoDate.split("-");
  return `${dd}.${mm}.${yyyy}`;
}

export function formatDateTimeTr(isoDateTime: string): string {
  const d = new Date(isoDateTime);
  if (Number.isNaN(d.getTime())) return isoDateTime;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}.${yyyy} ${hh}:${min}`;
}

export function toIsoDateString(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseIsoDateLocal(isoDate: string): Date {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatMonthYearTr(year: number, monthIndex: number): string {
  return `${turkishMonths[monthIndex] ?? ""} ${year}`;
}

export function formatLongDateTr(isoDate: string): string {
  const d = parseIsoDateLocal(isoDate);
  return `${d.getDate()} ${turkishMonths[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDayGroupLabel(isoDate: string, referenceDate: Date = new Date()): string {
  const todayIso = toIsoDateString(referenceDate);
  const yesterdayDate = new Date(referenceDate);
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterdayIso = toIsoDateString(yesterdayDate);

  if (isoDate === todayIso) return "Bugün";
  if (isoDate === yesterdayIso) return "Dün";
  return formatLongDateTr(isoDate);
}

export function expensesToCsv(expenses: Expense[], categories: Category[]): string {
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const header = ["Tarih", "Mağaza / Açıklama", "Kategori", "Ödeme Yöntemi", "Tutar (TRY)", "Not"].join(";");
  const rows = expenses.map((e) =>
    [
      formatDateTr(e.date),
      escape(e.merchant),
      escape(categoryMap.get(e.categoryId) ?? "Diğer"),
      escape(e.paymentMethod),
      e.amount.toFixed(2).replace(".", ","),
      escape(e.note ?? ""),
    ].join(";")
  );
  return "\uFEFF" + [header, ...rows].join("\n");
}
