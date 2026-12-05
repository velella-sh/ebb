// Matches dates in common human-written and ISO formats for source verification.

const MONTHS: readonly { long: string; short: string }[] = [
  { long: "January", short: "Jan" },
  { long: "February", short: "Feb" },
  { long: "March", short: "Mar" },
  { long: "April", short: "Apr" },
  { long: "May", short: "May" },
  { long: "June", short: "Jun" },
  { long: "July", short: "Jul" },
  { long: "August", short: "Aug" },
  { long: "September", short: "Sep" },
  { long: "October", short: "Oct" },
  { long: "November", short: "Nov" },
  { long: "December", short: "Dec" },
];

/** Builds regex patterns for a YYYY-MM-DD date across ISO, long-month, short-month, and day-first forms. */
export function buildDatePatterns(isoDate: string): RegExp[] {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return [];
  const year = parts[0]!;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (monthIdx < 0 || monthIdx > 11 || Number.isNaN(day)) return [];

  const month = MONTHS[monthIdx]!;
  const shortMonth = month.short === "Sep" ? "Sept?" : month.short;
  const monthNum = String(monthIdx + 1);
  const monthNumPadded = parts[1]!;
  const dayStr = String(day);
  const dayPadded = parts[2]!;
  const monthNameDay = day < 10 ? `0?${dayStr}` : dayStr;

  const patterns: RegExp[] = [
    // 1. ISO variants: 2026-04-30, 2026/04/30, 2026.04.30
    new RegExp(`\\b${year}[-/.]${monthNumPadded}[-/.]${dayPadded}\\b`),

    // 2. Long month: "April 30, 2026", "April 30th, 2026", "30 April 2026", "30th April 2026"
    new RegExp(`\\b${month.long}\\s+${monthNameDay}(?:st|nd|rd|th)?,?\\s+${year}\\b`, "i"),
    new RegExp(`\\b${monthNameDay}(?:st|nd|rd|th)?\\s+${month.long},?\\s+${year}\\b`, "i"),

    // 3. Short month: "Apr 30, 2026", "Apr. 30, 2026", "30 Apr 2026", "30-Apr-2026", "30th Apr 2026"
    new RegExp(`\\b${shortMonth}\\.?\\s+${monthNameDay}(?:st|nd|rd|th)?,?\\s+${year}\\b`, "i"),
    new RegExp(`\\b${monthNameDay}(?:st|nd|rd|th)?\\s+${shortMonth}\\.?,?\\s+${year}\\b`, "i"),
    new RegExp(`\\b${dayStr}-${shortMonth}-${year}\\b`, "i"),
    new RegExp(`\\b${dayPadded}-${shortMonth}-${year}\\b`, "i"),

    // 4. Day first numeric: "30/04/2026", "30-04-2026", "30.04.2026", "30/4/2026"
    new RegExp(`\\b${dayPadded}[-/.]${monthNumPadded}[-/.]${year}\\b`),
    new RegExp(`\\b${dayStr}[-/.]${monthNum}[-/.]${year}\\b`),
  ];

  return patterns;
}

/** Returns true if text (HTML or plain text) contains the target ISO date in any common format. */
export function containsDate(text: string, isoDate: string): boolean {
  if (!text || !isoDate) return false;
  const patterns = buildDatePatterns(isoDate);
  if (patterns.length === 0) return false;

  // Check raw text first
  for (const pattern of patterns) {
    if (pattern.test(text)) return true;
  }

  // Strip HTML tags and normalize whitespace for tags breaking up dates
  const stripped = text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  for (const pattern of patterns) {
    if (pattern.test(stripped)) return true;
  }

  return false;
}

export interface EvidenceDate {
  year: number;
  month?: number;
  day?: number;
  precision: "year" | "month" | "day";
  iso: string;
  text: string;
}

function monthNumber(text: string): number {
  return MONTHS.findIndex((month) => month.short.toLowerCase() === text.slice(0, 3).toLowerCase()) + 1;
}

const MONTH_NAMES = MONTHS.map(({ long, short }) => `(?:${long}|${short === "Sep" ? "Sept?" : short}\\.?)`).join("|");
const MONTH_FIRST = `(?<monthFirst>${MONTH_NAMES}) +(?<daySecond>\\d{1,2})(?:st|nd|rd|th)?,? +(?<yearLast>\\d{4})`;
const DAY_FIRST = `(?<dayFirst>\\d{1,2})(?:st|nd|rd|th)?(?: of)?[ -](?<monthSecond>${MONTH_NAMES}),?[ -](?<yearThird>\\d{4})`;
const MONTH_YEAR = `(?<monthOnly>${MONTH_NAMES}),? +(?<yearAfter>\\d{4})`;
const DAY_NUMERIC = "(?<numericDay>\\d{1,2})[-/.](?<numericMonth>\\d{1,2})[-/.](?<numericYear>\\d{4})";
const ISO = "(?<isoYear>\\d{4})[-/.](?<isoMonth>\\d{2})(?:[-/.](?<isoDay>\\d{2}))?(?![-/.]\\d)";
const DATE_TOKEN = new RegExp(`\\b(?:${MONTH_FIRST}|${DAY_FIRST}|${MONTH_YEAR}|${DAY_NUMERIC}|${ISO})\\b`, "gi");

/** Returns every valid date candidate. A bare year counts only when it is the entire value. */
export function evidenceDates(value: string): EvidenceDate[] {
  const text = value.replace(/\s+/gu, " ").trim();
  if (/^\d{4}$/.test(text)) return [{ year: Number(text), precision: "year", iso: text, text }];
  const dates: EvidenceDate[] = [];
  for (const match of text.matchAll(DATE_TOKEN)) {
    const groups = match.groups!;
    const yearText = groups.yearLast ?? groups.yearThird ?? groups.yearAfter ?? groups.numericYear ?? groups.isoYear!;
    const monthName = groups.monthFirst ?? groups.monthSecond ?? groups.monthOnly;
    const month = monthName ? monthNumber(monthName) : Number(groups.numericMonth ?? groups.isoMonth);
    const dayText = groups.daySecond ?? groups.dayFirst ?? groups.numericDay ?? groups.isoDay;
    const year = Number(yearText);
    if (year < 1 || month < 1 || month > 12) continue;
    const monthIso = `${yearText}-${String(month).padStart(2, "0")}`;
    if (!dayText) {
      dates.push({ year, month, precision: "month", iso: monthIso, text: match[0] });
      continue;
    }
    const day = Number(dayText);
    const iso = `${monthIso}-${String(day).padStart(2, "0")}`;
    const parsed = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== iso) continue;
    dates.push({ year, month, day, precision: "day", iso, text: match[0] });
  }
  return dates;
}
