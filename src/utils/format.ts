/**
 * Display formatting for money and dates.
 *
 * Both existed in several inconsistent forms across the app, and both are the
 * kind of inconsistency an agent reads as a data error rather than a styling
 * one:
 *
 *   MONEY — some screens showed `₹` (INDIAN Rupee) and others `Rs`. Those are
 *   different currencies with different values, shown on adjacent screens of a
 *   product that exists to track premiums. Grouping was `toLocaleString()` with
 *   no locale, so the same figure rendered as 500,000 on one phone and 5,00,000
 *   on another, depending on the device's language setting.
 *
 *   DATES — bare `toLocaleDateString()` is device-dependent too, so "06/07/2026"
 *   meant 6 July on one agent's phone and 7 June on another's. In a system built
 *   on commencement dates, due dates and maturity dates, that is a misreading
 *   waiting to happen.
 *
 * So: one symbol, one grouping, one date format, and a date format that is not
 * all-numeric so it cannot be read two ways.
 *
 * NOTE: these render the Gregorian (AD) date. Nepali policy documents and
 * receipts are in Bikram Sambat; converting is a larger piece of work and is
 * tracked separately.
 */

/** Nepali Rupee. Written "Rs" — NOT the Indian "₹". */
const CURRENCY_SYMBOL = 'Rs';

/**
 * South-Asian digit grouping (1,00,000 rather than 100,000), which is what
 * Nepali insurance paperwork uses. Pinned explicitly so it does not follow the
 * device's locale.
 */
const GROUPING_LOCALE = 'en-IN';

const toNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/**
 * "Rs 5,00,000" — or the fallback when there is no usable number.
 *
 * NaN is treated as no value rather than printed: a NaN reaching a money column
 * is a data bug (see the backend audits), and rendering "Rs NaN" to an agent
 * helps nobody.
 */
export const formatMoney = (value: unknown, fallback = '-'): string => {
  const n = toNumber(value);
  if (n === null) return fallback;
  return `${CURRENCY_SYMBOL} ${n.toLocaleString(GROUPING_LOCALE, { maximumFractionDigits: 2 })}`;
};

/** Grouped number with no currency symbol, for table columns that carry their own header. */
export const formatNumber = (value: unknown, fallback = '-'): string => {
  const n = toNumber(value);
  if (n === null) return fallback;
  return n.toLocaleString(GROUPING_LOCALE, { maximumFractionDigits: 2 });
};

/**
 * "13 Sep 2026".
 *
 * Deliberately NOT all-numeric: any DD/MM vs MM/DD format can be read two ways,
 * and an agent has no way to know which convention their phone chose.
 */
export const formatDate = (value: unknown, fallback = '-'): string => {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

/** "13 Sep 2026, 14:30" — for audit trails and timestamps. */
export const formatDateTime = (value: unknown, fallback = '-'): string => {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return fallback;
  return `${formatDate(date)}, ${date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};
