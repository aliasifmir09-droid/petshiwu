/**
 * Instant delivery lookup for NYC ZIP codes.
 * Same-day cutoff matches ShippingPolicy: 3 PM EST weekdays, 1 PM EST weekends.
 */

import { NEXT_DAY_ZIPS } from '@/data/nextDayMetroZips';
import { DEFAULT_TAX_RATE, TAX_RATES_BY_STATE } from '@/config/constants';
import { canonicalStateCode } from '@/utils/usStates';

export type DeliverySpeed = 'same-day' | 'next-day' | 'standard';

export interface ZipLookupResult {
  zip: string;
  area: string;
  speed: DeliverySpeed;
  headline: string;
  detail: string;
  cutoffPassed: boolean;
}

export interface CutoffCountdown {
  hours: number;
  minutes: number;
  seconds: number;
  passed: boolean;
  cutoffHour: number;
  cutoffLabel: string;
  isWeekend: boolean;
}

const NYC_RANGES: Array<{ start: number; end: number; area: string }> = [
  { start: 10001, end: 10282, area: 'Manhattan' },
  { start: 10301, end: 10314, area: 'Staten Island' },
  { start: 10451, end: 10475, area: 'the Bronx' },
  { start: 11004, end: 11005, area: 'Queens' },
  { start: 11101, end: 11109, area: 'Queens' },
  { start: 11201, end: 11256, area: 'Brooklyn' },
  // Queens. Split at the Nassau County line: 115xx is ALL Nassau (Hempstead, Garden City,
  // Mineola, Valley Stream, Great Neck...) and is not a borough. 11690 is Rockaway Park (Queens).
  { start: 11351, end: 11499, area: 'Queens' }, // Flushing, Jamaica, Hollis, Springfield Gardens
  { start: 11690, end: 11697, area: 'Queens' }, // Rockaway Park / Far Rockaway
];

const NYC_BOUNDS = {
  minLat: 40.49,
  maxLat: 40.92,
  minLng: -74.26,
  maxLng: -73.7,
};

export function normalizeZip(input: string): string {
  return input.replace(/\D/g, '').slice(0, 5);
}

export function isValidZip(zip: string): boolean {
  return /^\d{5}$/.test(zip);
}

export function getNyDateParts(now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '0';

  const weekday = get('weekday');
  const isWeekend = weekday === 'Sat' || weekday === 'Sun';
  return {
    weekday,
    isWeekend,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

export function getSameDayCutoffHour(now: Date = new Date()): number {
  return getNyDateParts(now).isWeekend ? 13 : 15;
}

export function getCutoffCountdown(now: Date = new Date()): CutoffCountdown {
  const { isWeekend, hour, minute, second } = getNyDateParts(now);
  const cutoffHour = getSameDayCutoffHour(now);
  const remaining =
    cutoffHour * 3600 - (hour * 3600 + minute * 60 + second);
  const passed = remaining <= 0;
  const abs = Math.abs(remaining);

  return {
    hours: Math.floor(abs / 3600),
    minutes: Math.floor((abs % 3600) / 60),
    seconds: abs % 60,
    passed,
    cutoffHour,
    cutoffLabel: isWeekend ? '1:00 PM EST' : '3:00 PM EST',
    isWeekend,
  };
}

function findNycArea(zipNum: number): string | null {
  const match = NYC_RANGES.find((range) => zipNum >= range.start && zipNum <= range.end);
  return match?.area ?? null;
}

export function isNycDeliveryZip(input: string): boolean {
  const zip = normalizeZip(input);
  if (!isValidZip(zip)) return false;
  return findNycArea(Number(zip)) !== null;
}

function normalizeStateName(state: string): string {
  return String(state || '')
    .trim()
    .toUpperCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
}

/** Accept NJ, N.J., New Jersey. */
export function isNewJerseyState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'NJ' || normalized === 'NEW JERSEY';
}

/** Accept CT, C.T., Connecticut. */
export function isConnecticutState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'CT' || normalized === 'CONNECTICUT';
}

export function isNextDayDeliveryZip(input: string): boolean {
  const zip = normalizeZip(input);
  return isValidZip(zip) && Boolean(NEXT_DAY_ZIPS[zip]);
}

/** NYC five-borough same-day addresses. Nationwide 3–5 day delivery is a separate zone. */
export function isDeliverableShippingAddress(state: string, zipCode: string): boolean {
  return isNewYorkState(state) && isNycDeliveryZip(zipCode);
}

/** Accept NY, N.Y., New York, and New York State. */
export function isNewYorkState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'NY' || normalized === 'NEW YORK' || normalized === 'NEW YORK STATE';
}

export function normalizeShippingState(state: string): string {
  const code = canonicalStateCode(state);
  if (code === 'NY' || code === 'NJ' || code === 'CT' || /^[A-Z]{2}$/.test(code)) return code;
  return String(state || '').trim();
}

/**
 * Destination-based sales tax: the rate follows the SHIPPING address state.
 * Must stay in sync with backend orderPricingService.ts.
 * NY 8.875% (4% state + 4.5% city + 0.375% MCTD), NJ 6.625%, CT 6.35%, 0% elsewhere.
 */
export function getTaxRateForState(state?: string): number {
  if (!state) return DEFAULT_TAX_RATE;
  return TAX_RATES_BY_STATE[normalizeShippingState(state)] ?? DEFAULT_TAX_RATE;
}

export function lookupZip(input: string, now: Date = new Date()): ZipLookupResult | null {
  const zip = normalizeZip(input);
  if (!isValidZip(zip)) return null;

  const countdown = getCutoffCountdown(now);
  const nycArea = findNycArea(Number(zip));

  if (nycArea) {
    if (!countdown.passed) {
      return {
        zip,
        area: nycArea,
        speed: 'same-day',
        headline: `Same-day delivery in ${nycArea}`,
        detail: `Order by ${countdown.cutoffLabel} and we deliver before 11 PM tonight.`,
        cutoffPassed: false,
      };
    }
    return {
      zip,
      area: nycArea,
      speed: 'next-day',
      headline: `You're in ${nycArea} — next-day delivery`,
      detail: `Today's same-day cutoff (${countdown.cutoffLabel}) has passed. Order now for delivery tomorrow.`,
      cutoffPassed: true,
    };
  }

  const nearby = NEXT_DAY_ZIPS[zip];
  const place = nearby?.area;
  if (isAlaskaOrHawaiiAddress(undefined, zip)) {
    return {
      zip,
      area: place || 'Alaska or Hawaii',
      speed: 'standard',
      headline: 'Does not ship to Alaska or Hawaii.',
      detail: 'We ship to the rest of the United States.',
      cutoffPassed: countdown.passed,
    };
  }
  return {
    zip,
    area: place || 'the US',
    speed: 'standard',
    headline: 'Arrives in 2-5 business days',
    detail: '$7 delivery under $49, Free shipping on orders $49+.',
    cutoffPassed: countdown.passed,
  };
}

export function isCoordinateInNyc(lat: number, lng: number): boolean {
  return (
    lat >= NYC_BOUNDS.minLat &&
    lat <= NYC_BOUNDS.maxLat &&
    lng >= NYC_BOUNDS.minLng &&
    lng <= NYC_BOUNDS.maxLng
  );
}

export const OUT_OF_AREA_DELIVERY_MESSAGE = 'Not available for this address yet';

/** Alaska 99501–99950 and Hawaii 96701–96898. */
export function isAlaskaOrHawaiiAddress(state?: string, zipCode?: string): boolean {
  const normalized = String(state || '')
    .trim()
    .toUpperCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
  if (normalized === 'AK' || normalized === 'ALASKA' || normalized === 'HI' || normalized === 'HAWAII') {
    return true;
  }
  const zip = String(zipCode || '').replace(/\D/g, '').slice(0, 5);
  if (!/^\d{5}$/.test(zip)) return false;
  const zipNum = Number(zip);
  return (zipNum >= 99501 && zipNum <= 99950) || (zipNum >= 96701 && zipNum <= 96898);
}

/** Shown on an in-stock local product when the shopper's ZIP is in NYC or still unknown. */
export const SAME_DAY_PRODUCT_ELIGIBILITY = 'Same-day delivery in NYC on locally stocked items';

export const LAST_ZIP_STORAGE_KEY = 'petshiwu_last_zip';
export const LAST_ZIP_EVENT = 'petshiwu:zip';

export function saveLastZip(zip: string): void {
  if (!isValidZip(zip)) return;
  try {
    localStorage.setItem(LAST_ZIP_STORAGE_KEY, zip);
  } catch {
    // Ignore private-mode storage failures
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(LAST_ZIP_EVENT, { detail: zip }));
  }
}

export function padTime(value: number): string {
  return String(value).padStart(2, '0');
}

/** Compact remaining-time label for the sticky tonight bar. */
export function formatCountdownShort(countdown: CutoffCountdown): string {
  if (countdown.passed) return 'cutoff passed';
  if (countdown.hours > 0) {
    return `${countdown.hours}h ${padTime(countdown.minutes)}m left`;
  }
  return `${countdown.minutes}m ${padTime(countdown.seconds)}s left`;
}

/** One line for photo-search results: tonight ETA from a saved ZIP. */
export function tonightStatusLine(zip: string | null, now: Date = new Date()): string {
  const countdown = getCutoffCountdown(now);
  if (zip && isValidZip(zip)) {
    const result = lookupZip(zip, now);
    if (result?.speed === 'same-day' && !countdown.passed) {
      return `${result.headline} · ${formatCountdownShort(countdown)}`;
    }
    if (result) return result.headline;
  }
  if (!countdown.passed) {
    return `Enter ZIP to check delivery · ${formatCountdownShort(countdown)}`;
  }
  return 'Enter ZIP to check delivery';
}
