import Product from '../../../models/Product';
import { calculateTrustedOrderPricing } from '../../../services/orderPricingService';
import { quoteCartDelivery } from '../../../utils/deliveryLane';

jest.mock('../../../models/Product', () => ({
  __esModule: true,
  default: { findById: jest.fn() },
}));

const findById = Product.findById as jest.Mock;

function product(id: string, tags: string[], price: number, name: string) {
  return {
    _id: id,
    name,
    inStock: true,
    totalStock: 20,
    basePrice: price,
    variants: [],
    tags,
    images: ['https://example.com/item.jpg'],
  };
}

describe('two delivery lanes', () => {
  const topDawg = product('64b000000000000000000001', ['topdawg', 'td-category'], 20, 'Dropship toy');
  const local = product('64b000000000000000000002', ['dog'], 15, 'Queens kibble');

  beforeEach(() => {
    findById.mockReset();
  });

  test('NYC + all-TopDawg cart is allowed with the $7 fee under $49', async () => {
    const quote = quoteCartDelivery({
      state: 'NY',
      zipCode: '11372',
      country: 'USA',
      items: [{ tags: ['topdawg'], name: 'Dropship toy', price: 40, quantity: 1 }],
    });
    expect(quote.status).toBe(200);
    if (quote.status === 200) {
      expect(quote.lane).toBe('nationwide');
      expect(quote.shippingPrice).toBe(7);
    }

    findById.mockResolvedValue(topDawg);
    const pricing = await calculateTrustedOrderPricing(
      [{ product: topDawg._id, quantity: 2 }],
      undefined,
      0,
      undefined,
      'NY',
      '11372',
      'USA'
    );
    expect(pricing.shippingPrice).toBe(7);
    expect(pricing.items[0].product).toBe(topDawg._id);
  });

  test('addresses outside the five boroughs are refused with the NYC-only message', async () => {
    const quote = quoteCartDelivery({
      state: 'CA',
      zipCode: '94105',
      country: 'USA',
      items: [{ tags: ['topdawg'], name: 'Dropship toy', price: 40, quantity: 1 }],
    });
    expect(quote.status).toBe(400);
    if (quote.status === 400) expect(quote.message).toMatch(/not available in your area/i);

    findById.mockResolvedValue(topDawg);
    await expect(
      calculateTrustedOrderPricing(
        [{ product: topDawg._id, quantity: 2 }],
        undefined,
        0,
        undefined,
        'CA',
        '94105',
        'USA'
      )
    ).rejects.toThrow(/not available in your area/i);
  });

  test('a mixed non-NYC cart is refused with the NYC-only message', async () => {
    const quote = quoteCartDelivery({
      state: 'CA',
      zipCode: '90001',
      country: 'USA',
      items: [
        { tags: ['topdawg'], name: 'Dropship toy', price: 10, quantity: 1 },
        { tags: ['dog'], name: 'Queens kibble', price: 15, quantity: 1 },
      ],
    });
    expect(quote.status).toBe(400);
    if (quote.status === 400) expect(quote.message).toMatch(/not available in your area/i);

    findById.mockImplementation((id: string) => Promise.resolve(id === local._id ? local : topDawg));
    await expect(
      calculateTrustedOrderPricing(
        [
          { product: topDawg._id, quantity: 1 },
          { product: local._id, quantity: 1 },
        ],
        undefined,
        0,
        undefined,
        'CA',
        '90001',
        'USA'
      )
    ).rejects.toThrow(/not available in your area/i);
  });

  test('NYC mixed cart adds the TopDawg flat fee to the same-day fee', async () => {
    const under = quoteCartDelivery({
      state: 'NY',
      zipCode: '11372',
      country: 'USA',
      items: [
        { tags: ['topdawg'], name: 'Dropship toy', price: 10, quantity: 1 },
        { tags: [], name: 'Queens kibble', price: 20, quantity: 1 },
      ],
    });
    expect(under.status).toBe(200);
    if (under.status === 200) expect(under.shippingPrice).toBe(7);

    const free = quoteCartDelivery({
      state: 'New York',
      zipCode: '10001',
      items: [
        { tags: ['topdawg'], name: 'Dropship toy', price: 40, quantity: 1 },
        { tags: ['dog'], name: 'Queens kibble', price: 9, quantity: 1 },
      ],
    });
    expect(free.status).toBe(200);
    if (free.status === 200) expect(free.shippingPrice).toBe(0);

    findById.mockImplementation((id: string) => Promise.resolve(id === local._id ? local : topDawg));
    const pricing = await calculateTrustedOrderPricing(
      [
        { product: topDawg._id, quantity: 1 },
        { product: local._id, quantity: 1 },
      ],
      undefined,
      0,
      undefined,
      'NY',
      '11372',
      'USA'
    );
    expect(pricing.shippingPrice).toBe(7);
    expect(pricing.items.map((item) => item.product)).toEqual([topDawg._id, local._id]);
  });

  test('Alaska and Hawaii are refused for a TopDawg cart', () => {
    const item = [{ tags: ['topdawg'], name: 'Dropship toy', price: 20, quantity: 1 }];
    for (const address of [
      { state: 'AK', zipCode: '99501' },
      { state: 'Alaska', zipCode: '99501' },
      { state: 'HI', zipCode: '96813' },
      { state: 'Hawaii', zipCode: '96815' },
      { state: 'CA', zipCode: '96813' },
    ]) {
      const quote = quoteCartDelivery({ ...address, country: 'USA', items: item });
      expect(quote.status).toBe(400);
      if (quote.status === 400) expect(quote.message).toMatch(/Alaska or Hawaii/);
    }

    const california = quoteCartDelivery({
      state: 'CA',
      zipCode: '94105',
      country: 'USA',
      items: item,
    });
    expect(california.status).toBe(400);
    if (california.status === 400) expect(california.message).toMatch(/not available in your area/i);
  });

  test('NYC carts are $7 delivery under $49 and free at $49', () => {
    const nycLocal = quoteCartDelivery({
      state: 'NY',
      zipCode: '10001',
      country: 'USA',
      items: [{ tags: ['dog'], name: 'Queens kibble', price: 20, quantity: 1 }],
    });
    expect(nycLocal.status).toBe(200);
    if (nycLocal.status === 200) expect(nycLocal.shippingPrice).toBe(7);

    const nycFree = quoteCartDelivery({
      state: 'NY',
      zipCode: '10001',
      country: 'USA',
      items: [{ tags: ['dog'], name: 'Queens kibble', price: 49, quantity: 1 }],
    });
    expect(nycFree.status).toBe(200);
    if (nycFree.status === 200) expect(nycFree.shippingPrice).toBe(0);

    const nycMixed = quoteCartDelivery({
      state: 'NY',
      zipCode: '11372',
      country: 'USA',
      items: [
        { tags: ['dog'], name: 'Queens kibble', price: 20, quantity: 1 },
        { tags: ['topdawg'], name: 'Dropship toy', price: 10, quantity: 1 },
      ],
    });
    expect(nycMixed.status).toBe(200);
    if (nycMixed.status === 200) expect(nycMixed.shippingPrice).toBe(7);
  });

  test('tri-state, out-of-state and NY-non-NYC addresses are refused with the NYC-only message', () => {
    for (const address of [
      { state: 'NJ', zipCode: '07030' },
      { state: 'CT', zipCode: '06103' },
      { state: 'CA', zipCode: '90001' },
      { state: 'NY', zipCode: '14220' },
      { state: '', zipCode: '' },
    ]) {
      const quote = quoteCartDelivery({
        ...address,
        country: 'USA',
        items: [{ tags: ['dog'], name: 'Queens kibble', price: 30, quantity: 1 }],
      });
      expect(quote.status).toBe(400);
      if (quote.status === 400) expect(quote.message).toMatch(/not available in your area/i);
    }
  });

  test('international addresses stay rejected', () => {
    const quote = quoteCartDelivery({
      state: 'ON',
      zipCode: '94105',
      country: 'Canada',
      items: [{ tags: ['topdawg'], name: 'Dropship toy', price: 20, quantity: 1 }],
    });
    expect(quote.status).toBe(400);
  });
});
