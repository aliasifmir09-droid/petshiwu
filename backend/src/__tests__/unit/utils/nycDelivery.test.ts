import {
  isConnecticutState,
  isDeliverableShippingAddress,
  isNewJerseyState,
  isNewYorkState,
  isNextDayDeliveryZip,
  isNycDeliveryZip,
  isNycShippingAddress,
  normalizeShippingState,
  normalizeZip,
  OUT_OF_AREA_DELIVERY_MESSAGE,
} from '../../../utils/nycDelivery';
import { NEXT_DAY_ZIPS, NEXT_DAY_RADIUS_MILES } from '../../../data/nextDayMetroZips';

describe('nycDelivery', () => {
  test('normalizeZip keeps the first five digits', () => {
    expect(normalizeZip('11101-1234')).toBe('11101');
  });

  test('accepts Astoria / LIC 11101', () => {
    expect(isNycDeliveryZip('11101')).toBe(true);
  });

  test('accepts Jackson Heights 11372 and Manhattan 10001', () => {
    expect(isNycDeliveryZip('11372')).toBe(true);
    expect(isNycDeliveryZip('10001')).toBe(true);
  });

  test('rejects Hoboken and incomplete zips', () => {
    expect(isNycDeliveryZip('07030')).toBe(false);
    expect(isNycDeliveryZip('1137')).toBe(false);
  });

  test('isNycShippingAddress requires NY state', () => {
    expect(isNycShippingAddress('NY', '11101')).toBe(true);
    expect(isNycShippingAddress('NJ', '11101')).toBe(false);
  });

  test('accepts New York spelled out, which checkout users type for Queens', () => {
    expect(isNewYorkState('new york')).toBe(true);
    expect(isNewYorkState('New York')).toBe(true);
    expect(isNewYorkState('N.Y.')).toBe(true);
    expect(isNewYorkState('NY')).toBe(true);
    expect(isNewYorkState('NJ')).toBe(false);
    expect(normalizeShippingState('new york')).toBe('NY');
    expect(isNycShippingAddress('new york', '11372')).toBe(true);
    expect(isNycShippingAddress('New York', '11372')).toBe(true);
  });

  test('tri-state next-day ZIPs stay closed at checkout', () => {
    expect(NEXT_DAY_RADIUS_MILES).toBe(50);
    expect(Object.keys(NEXT_DAY_ZIPS).length).toBeGreaterThan(500);
    expect(isNycDeliveryZip('11801')).toBe(false);
    expect(isNextDayDeliveryZip('11801')).toBe(true);
    expect(isNextDayDeliveryZip('11803')).toBe(true);
    expect(isNextDayDeliveryZip('07205')).toBe(true);
    expect(isNextDayDeliveryZip('06830')).toBe(true);
    expect(isNextDayDeliveryZip('11706')).toBe(true);
    expect(isNycShippingAddress('NY', '11801')).toBe(false);
    expect(isDeliverableShippingAddress('NY', '11801')).toBe(false);
    expect(isDeliverableShippingAddress('New York', '11804')).toBe(false);
    expect(isDeliverableShippingAddress('NJ', '07205')).toBe(false);
    expect(isDeliverableShippingAddress('New Jersey', '07030')).toBe(false);
    expect(isDeliverableShippingAddress('CT', '06830')).toBe(false);
    expect(isConnecticutState('Connecticut')).toBe(true);
    expect(normalizeShippingState('connecticut')).toBe('CT');
    expect(isNewJerseyState('NJ')).toBe(true);
    expect(isDeliverableShippingAddress('NJ', '11801')).toBe(false);
    expect(isDeliverableShippingAddress('CT', '06511')).toBe(false);
    expect(isDeliverableShippingAddress('CA', '94105')).toBe(false);
    expect(OUT_OF_AREA_DELIVERY_MESSAGE).toMatch(/not available for this address yet/i);
    expect(OUT_OF_AREA_DELIVERY_MESSAGE).not.toMatch(/50 miles/);
  });

  test('Queens Hillside 11432 stays NYC same-day', () => {
    expect(isNycDeliveryZip('11432')).toBe(true);
    expect(isNycDeliveryZip('11423')).toBe(true);
    expect(isDeliverableShippingAddress('NY', '11432')).toBe(true);
    expect(isNextDayDeliveryZip('11432')).toBe(false);
  });

  // The NYC-only gate must not leak Nassau County. 11500-11599 is ALL Nassau
  // (Hempstead, Garden City, Mineola, Valley Stream, Great Neck, Long Beach...)
  // and is not one of the five boroughs.
  test('rejects Nassau County 115xx, which is not a borough', () => {
    const nassau = ['11501', '11510', '11530', '11550', '11552', '11572', '11580', '11590'];
    for (const zip of nassau) {
      expect(isNycDeliveryZip(zip)).toBe(false);
      expect(isNycShippingAddress('NY', zip)).toBe(false);
      expect(isDeliverableShippingAddress('NY', zip)).toBe(false);
    }
  });

  test('every borough ZIP survives the Nassau split, including Rockaway Park 11690', () => {
    const boroughZips = [
      '10001', '10036', '10282', // Manhattan
      '10301', '10314', // Staten Island
      '10451', '10460', '10475', // Bronx
      '11201', '11215', '11256', // Brooklyn
      '11004', '11005', '11101', '11109', // Queens west
      '11351', '11354', '11372', '11385', // Queens central
      '11411', '11423', '11432', '11435', '11451', // Queens Jamaica / Hollis
      '11690', '11691', '11693', '11697', // Queens Rockaway
    ];
    for (const zip of boroughZips) {
      expect(isNycDeliveryZip(zip)).toBe(true);
    }
  });
});
