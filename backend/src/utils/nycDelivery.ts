/**
 * NYC same-day ZIPs. Tri-state next-day delivery is closed.
 */

import { NEXT_DAY_ZIPS } from '../data/nextDayMetroZips';

const NYC_RANGES: Array<{ start: number; end: number }> = [
  { start: 10001, end: 10282 }, // Manhattan
  { start: 10301, end: 10314 }, // Staten Island
  { start: 10451, end: 10475 }, // Bronx
  { start: 11004, end: 11005 }, // Queens (Glen Oaks)
  { start: 11101, end: 11109 }, // Queens (Astoria / LIC)
  { start: 11201, end: 11256 }, // Brooklyn
  // Queens. Split at the Nassau County line: 115xx is ALL Nassau (Hempstead, Garden City,
  // Mineola, Valley Stream, Great Neck...) and is not a borough. 11690 is Rockaway Park (Queens).
  { start: 11351, end: 11499 }, // Queens (Flushing, Jamaica, Hollis, Springfield Gardens)
  { start: 11690, end: 11697 }, // Queens (Rockaway Park / Far Rockaway)
];

export function normalizeZip(input: string): string {
  return String(input || '').replace(/[^0-9]/g, '').substring(0, 5);
}

export function isNycDeliveryZip(input: string): boolean {
  const zip = normalizeZip(input);
  if (!/^\d{5}$/.test(zip)) return false;
  const zipNum = Number(zip);
  return NYC_RANGES.some((range) => zipNum >= range.start && zipNum <= range.end);
}

export function isNextDayDeliveryZip(input: string): boolean {
  const zip = normalizeZip(input);
  return /^\d{5}$/.test(zip) && Boolean(NEXT_DAY_ZIPS[zip]);
}

function normalizeStateName(state: string): string {
  return String(state || '')
    .trim()
    .toUpperCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ');
}

/** Accept NY, N.Y., New York, and New York State. */
export function isNewYorkState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'NY' || normalized === 'NEW YORK' || normalized === 'NEW YORK STATE';
}

export function isNewJerseyState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'NJ' || normalized === 'NEW JERSEY';
}

export function isConnecticutState(state: string): boolean {
  const normalized = normalizeStateName(state);
  return normalized === 'CT' || normalized === 'CONNECTICUT';
}

export function normalizeShippingState(state: string): string {
  const trimmed = String(state || '').trim();
  if (isNewYorkState(trimmed)) return 'NY';
  if (isNewJerseyState(trimmed)) return 'NJ';
  if (isConnecticutState(trimmed)) return 'CT';
  return trimmed;
}

export function isNycShippingAddress(state: string, zipCode: string): boolean {
  return isNewYorkState(state) && isNycDeliveryZip(zipCode);
}

/** NYC five-borough addresses only. Tri-state next-day is closed. */
export function isDeliverableShippingAddress(state: string, zipCode: string): boolean {
  return isNewYorkState(state) && isNycDeliveryZip(zipCode);
}

/** Alaska 99501–99950 and Hawaii 96701–96898. */
export function isAlaskaOrHawaiiAddress(state?: string, zipCode?: string): boolean {
  const normalized = normalizeStateName(state || '');
  if (normalized === 'AK' || normalized === 'ALASKA' || normalized === 'HI' || normalized === 'HAWAII') {
    return true;
  }
  const zip = normalizeZip(zipCode || '');
  if (!/^\d{5}$/.test(zip)) return false;
  const zipNum = Number(zip);
  return (zipNum >= 99501 && zipNum <= 99950) || (zipNum >= 96701 && zipNum <= 96898);
}

export const OUT_OF_AREA_DELIVERY_MESSAGE = 'Not available for this address yet';
