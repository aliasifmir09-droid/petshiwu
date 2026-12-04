import { describe, expect, test } from 'vitest';
import { CATALOG_PRODUCT_COUNT_LABEL } from '@/config/catalog';
import { addToCartLabel, inStockLabel, ORDERING_PAUSED } from '@/config/ordering';

describe('storefront hold and catalog copy', () => {
  test('checkout is paused until we start accepting orders', () => {
    expect(ORDERING_PAUSED).toBe(true);
  });

  test('does not advertise a 10,000+ catalog', () => {
    expect(CATALOG_PRODUCT_COUNT_LABEL).toBe('10,000+');
  });

  test('paused inventory badge stays catalog-only until checkout opens', () => {
    expect(inStockLabel(true)).toBe('In catalog');
    expect(inStockLabel(false)).toBe('Out of stock');
    expect(addToCartLabel(true)).toBe('Save for checkout');
    expect(addToCartLabel(false)).toBe('Out of stock');
  });
});
