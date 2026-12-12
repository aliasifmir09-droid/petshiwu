import { describe, expect, test } from 'vitest';
import {
  BOSTON_HUB_PATHS,
  BOSTON_INDEXABLE_PATHS,
  BOSTON_NEIGHBORHOOD_PAGES,
  BOSTON_NEIGHBORHOOD_PATHS,
  BOSTON_SHIP_PROMISE,
  isBostonHubPath,
  withBostonHubFaqs,
} from '../bostonShopHub';

describe('bostonShopHub', () => {
  test('locks Boston money hubs and neighborhood paths through phase 2', () => {
    expect([...BOSTON_HUB_PATHS]).toEqual([
      '/dog-food-delivery-boston',
      '/cat-food-delivery-boston',
      '/pet-supplies-delivery-boston',
      '/organic-dog-food-boston',
      '/prescription-pet-food-boston',
      '/cat-litter-delivery-boston',
      '/online-pet-store-boston',
    ]);
    expect(BOSTON_NEIGHBORHOOD_PATHS).toHaveLength(16);
    expect(BOSTON_INDEXABLE_PATHS).toHaveLength(23);
    expect(BOSTON_NEIGHBORHOOD_PAGES).toHaveLength(16);
    expect(BOSTON_NEIGHBORHOOD_PATHS).toContain('/pet-supplies-east-boston');
  });

  test('neighborhood configs use unique keywords matching path list', () => {
    const keywords = BOSTON_NEIGHBORHOOD_PAGES.map((page) => `/${page.keyword}`);
    expect(new Set(keywords).size).toBe(keywords.length);
    expect(keywords.sort()).toEqual([...BOSTON_NEIGHBORHOOD_PATHS].sort());
  });

  test('never claims same-day Boston in shared promise or hub FAQs', () => {
    expect(BOSTON_SHIP_PROMISE.toLowerCase()).not.toMatch(/same-day boston|same day boston/);
    expect(BOSTON_SHIP_PROMISE.toLowerCase()).toMatch(/2–5 business days|2-5 business days/);
    const merged = withBostonHubFaqs([]);
    expect(merged.some((item) => /same-day pet delivery in boston/i.test(item.question))).toBe(true);
    expect(
      merged.every(
        (item) =>
          !/same-day.*boston.*(yes|we deliver)/i.test(`${item.question} ${item.answer}`) &&
          !/boston.*same-day delivery/i.test(item.answer)
      )
    ).toBe(true);
    expect(merged.some((item) => /not yet/i.test(item.answer))).toBe(true);
  });

  test('isBostonHubPath only matches the money hubs', () => {
    expect(isBostonHubPath('/dog-food-delivery-boston')).toBe(true);
    expect(isBostonHubPath('/online-pet-store-boston')).toBe(true);
    expect(isBostonHubPath('/pet-supplies-cambridge-ma')).toBe(false);
    expect(isBostonHubPath('/pet-supplies-east-boston')).toBe(false);
    expect(isBostonHubPath('/dog-food-delivery-nyc')).toBe(false);
  });
});
