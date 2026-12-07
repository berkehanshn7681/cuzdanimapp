import {
  TURKISH_SHORT_MONTHS,
  formatMonthYearTr,
  parseIsoDateLocal,
  toIsoDateString,
} from "./formatters";

export const DEFAULT_BALANCE_START_DAY = 15;
export const MIN_BALANCE_START_DAY = 1;
export const MAX_BALANCE_START_DAY = 28;

export interface BalancePeriodRange {
  key: string; // "YYYY-MM" (dönemin başladığı ay)
  startDay: number;
  startIso: string; // "YYYY-MM-DD"
  endIso: string; // "YYYY-MM-DD"
  label: string; // örn. "15 Kas 2026 – 14 Ara 2026"
  shortLabel: string; // örn. "15 Kas – 14 Ara"
  dayCount: number;
}

export function normalizeStartDay(startDay?: number): number {
  if (typeof startDay !== "number" || !Number.isFinite(startDay)) {
    return DEFAULT_BALANCE_START_DAY;
  }
  const rounded = Math.trunc(startDay);
  if (rounded < MIN_BALANCE_START_DAY) return MIN_BALANCE_START_DAY;
  if (rounded > MAX_BALANCE_START_DAY) return MAX_BALANCE_START_DAY;
  return rounded;
}

function toLocalDateOnly(input: Date | string): Date {
  if (typeof input === "string") {
    return parseIsoDateLocal(input.slice(0, 10));
  }
  return new Date(input.getFullYear(), input.getMonth(), input.getDate());
}

function isPeriodKey(input: string): boolean {
  return /^\d{4}-\d{2}$/.test(input);
}

/**
 * Verilen tarih (Date veya "YYYY-MM-DD") için dönem anahtarını ("YYYY-MM") döndürür.
 * Dönem, başladığı aya göre adlandırılır.
 */
export function getPeriodKey(
  dateInput: Date | string,
  startDay: number = DEFAULT_BALANCE_START_DAY
): string {
  const safeStartDay = normalizeStartDay(startDay);
  const d = toLocalDateOnly(dateInput);
  let year = d.getFullYear();
  let monthIndex = d.getMonth();

  if (d.getDate() < safeStartDay) {
    const prev = new Date(year, monthIndex - 1, 1);
    year = prev.getFullYear();
    monthIndex = prev.getMonth();
  }

  return `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
}

/**
 * Bugünün (veya verilen referans tarihin) aktif dönem anahtarını döndürür.
 */
export function getCurrentPeriodKey(
  startDay: number = DEFAULT_BALANCE_START_DAY,
  referenceDate: Date = new Date()
): string {
  return getPeriodKey(referenceDate, startDay);
}

/**
 * Bir dönem anahtarını ("YYYY-MM") verilen ay sayısı kadar ileri/geri kaydırır.
 */
export function shiftPeriod(key: string, offset: number): string {
  const [yStr, mStr] = key.split("-");
  const y = Number(yStr);
  const mIdx = Number(mStr) - 1;
  const shifted = new Date(y, mIdx + offset, 1);
  return `${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`;
}

/**
 * Kısa veya tam dönem aralığı etiketi üretir.
 */
export function formatPeriodRangeLabel(
  startIso: string,
  endIso: string,
  includeYear: boolean = true
): string {
  const start = parseIsoDateLocal(startIso);
  const end = parseIsoDateLocal(endIso);
  const startMonth = TURKISH_SHORT_MONTHS[start.getMonth()] ?? "";
  const endMonth = TURKISH_SHORT_MONTHS[end.getMonth()] ?? "";
  if (includeYear) {
    return `${start.getDate()} ${startMonth} ${start.getFullYear()} – ${end.getDate()} ${endMonth} ${end.getFullYear()}`;
  }
  return `${start.getDate()} ${startMonth} – ${end.getDate()} ${endMonth}`;
}

/**
 * Tarih (Date | "YYYY-MM-DD") veya dönem anahtarı ("YYYY-MM") için dönem sınırlarını ve etiketlerini hesaplar.
 * startDay = 1 ise takvim ayı (1'i – ay sonu) ile birebir aynıdır.
 */
export function getPeriodRange(
  dateOrKey: Date | string,
  startDay: number = DEFAULT_BALANCE_START_DAY
): BalancePeriodRange {
  const safeStartDay = normalizeStartDay(startDay);
  const key =
    typeof dateOrKey === "string" && isPeriodKey(dateOrKey)
      ? dateOrKey
      : getPeriodKey(dateOrKey, safeStartDay);

  const [yStr, mStr] = key.split("-");
  const year = Number(yStr);
  const monthIndex = Number(mStr) - 1;

  let startDate: Date;
  let endDate: Date;

  if (safeStartDay === 1) {
    startDate = new Date(year, monthIndex, 1);
    endDate = new Date(year, monthIndex + 1, 0);
  } else {
    startDate = new Date(year, monthIndex, safeStartDay);
    endDate = new Date(year, monthIndex + 1, safeStartDay - 1);
  }

  const startIso = toIsoDateString(startDate);
  const endIso = toIsoDateString(endDate);

  const msPerDay = 24 * 60 * 60 * 1000;
  const startUtc = Date.UTC(
    startDate.getFullYear(),
    startDate.getMonth(),
    startDate.getDate()
  );
  const endUtc = Date.UTC(
    endDate.getFullYear(),
    endDate.getMonth(),
    endDate.getDate()
  );
  const dayCount = Math.round((endUtc - startUtc) / msPerDay) + 1;

  const label =
    safeStartDay === 1
      ? formatMonthYearTr(startDate.getFullYear(), startDate.getMonth())
      : formatPeriodRangeLabel(startIso, endIso, true);
  const shortLabel =
    safeStartDay === 1
      ? formatMonthYearTr(startDate.getFullYear(), startDate.getMonth())
      : formatPeriodRangeLabel(startIso, endIso, false);

  return {
    key,
    startDay: safeStartDay,
    startIso,
    endIso,
    label,
    shortLabel,
    dayCount,
  };
}

/**
 * Bir dönemdeki kalan gün sayısını hesaplar (bugün dahil).
 * Geçmiş dönemler için 0, gelecek dönemler için dönemin toplam gün sayısını döndürür.
 */
export function getDaysLeftInPeriod(
  key: string,
  startDay: number = DEFAULT_BALANCE_START_DAY,
  referenceDate: Date = new Date()
): number {
  const range = getPeriodRange(key, startDay);
  const todayIso = toIsoDateString(toLocalDateOnly(referenceDate));

  if (todayIso > range.endIso) {
    return 0;
  }
  if (todayIso < range.startIso) {
    return range.dayCount;
  }

  const today = toLocalDateOnly(referenceDate);
  const end = parseIsoDateLocal(range.endIso);
  const msPerDay = 24 * 60 * 60 * 1000;
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const endUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.max(1, Math.round((endUtc - todayUtc) / msPerDay) + 1);
}

/**
 * Bir ISO tarihinin ("YYYY-MM-DD") verilen dönem aralığında olup olmadığını metin karşılaştırmasıyla kontrol eder.
 */
export function isIsoDateInBalancePeriod(
  isoDate: string,
  range: Pick<BalancePeriodRange, "startIso" | "endIso">
): boolean {
  return isoDate >= range.startIso && isoDate <= range.endIso;
}
