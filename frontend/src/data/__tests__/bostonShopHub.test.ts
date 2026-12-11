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
  test('locks the three Boston money hubs and ten neighborhood paths', () => {
    expect([...BOSTON_HUB_PATHS]).toEqual([
      '/dog-food-delivery-boston',
      '/cat-food-delivery-boston',
      '/pet-supplies-delivery-boston',
    ]);
    expect(BOSTON_NEIGHBORHOOD_PATHS).toHaveLength(10);
    expect(BOSTON_INDEXABLE_PATHS).toHaveLength(13);
    expect(BOSTON_NEIGHBORHOOD_PAGES).toHaveLength(10);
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

  test('isBostonHubPath only matches the three hubs', () => {
    expect(isBostonHubPath('/dog-food-delivery-boston')).toBe(true);
    expect(isBostonHubPath('/pet-supplies-cambridge-ma')).toBe(false);
    expect(isBostonHubPath('/dog-food-delivery-nyc')).toBe(false);
  });
});
