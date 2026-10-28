import Product from '../../../models/Product';
import { calculateTrustedOrderPricing } from '../../../services/orderPricingService';
import {
  EXCLUDED_SHIPPING_MESSAGE,
  INTERNATIONAL_DELIVERY_MESSAGE,
  NYC_ONLY_DELIVERY_MESSAGE,
  quoteCartDelivery,
  shippingLaneForCart,
} from '../../../utils/deliveryLane';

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

  test('addresses outside the five boroughs are rejected with the NYC-only message', async () => {
    const topDawgItem = [{ tags: ['topdawg'], name: 'Dropship toy', price: 80, quantity: 1 }];
    const quote = quoteCartDelivery({
      state: 'CA',
      zipCode: '94105',
      country: 'USA',
      items: topDawgItem,
    });
    expect(quote.status).toBe(400);
    if (quote.status === 400) expect(quote.message).toBe(NYC_ONLY_DELIVERY_MESSAGE);

    expect(() =>
      shippingLaneForCart({ state: 'CA', zipCode: '94105', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);
    expect(() =>
      shippingLaneForCart({ state: 'NY', zipCode: '14220', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);
    expect(() =>
      shippingLaneForCart({ state: 'NJ', zipCode: '07030', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);
    expect(() =>
      shippingLaneForCart({ state: '', zipCode: '', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);
    expect(() =>
      shippingLaneForCart({ state: 'NY', zipCode: '', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);
    expect(() =>
      shippingLaneForCart({ state: '', zipCode: '11372', country: 'USA', items: topDawgItem })
    ).toThrow(NYC_ONLY_DELIVERY_MESSAGE);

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
    ).rejects.toThrow(NYC_ONLY_DELIVERY_MESSAGE);
  });

  test('a non-NYC cart is rejected even when it mixes a local item', async () => {
    const quote = quoteCartDelivery({
      state: 'NJ',
      zipCode: '07030',
      country: 'USA',
      items: [
        { tags: ['topdawg'], name: 'Dropship toy', price: 20, quantity: 1 },
        { tags: ['dog'], name: 'Queens kibble', price: 30, quantity: 1 },
      ],
    });
    expect(quote.status).toBe(400);
    if (quote.status === 400) expect(quote.message).toBe(NYC_ONLY_DELIVERY_MESSAGE);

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
        'NJ',
        '07030',
        'USA'
      )
    ).rejects.toThrow(NYC_ONLY_DELIVERY_MESSAGE);
  });

  test('NYC mixed cart keeps the $6 / free-over-$49 rule', async () => {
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
    if (under.status === 200) expect(under.shippingPrice).toBe(6);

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
    expect(pricing.shippingPrice).toBe(6);
    expect(pricing.items.map((item) => item.product)).toEqual([topDawg._id, local._id]);

    const queensOnly = shippingLaneForCart({
      state: 'NY',
      zipCode: '11372',
      country: 'USA',
      items: [{ tags: ['dog'], name: 'Queens kibble' }],
    });
    expect(queensOnly).toBe('nyc');

    const topDawgQueens = quoteCartDelivery({
      state: 'NY',
      zipCode: '11372',
      country: 'USA',
      items: [{ tags: ['topdawg'], name: 'Dropship toy', price: 20, quantity: 1 }],
    });
    expect(topDawgQueens.status).toBe(200);
    if (topDawgQueens.status === 200) {
      expect(topDawgQueens.lane).toBe('nyc');
      expect(topDawgQueens.shippingPrice).toBe(6);
    }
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
      if (quote.status === 400) expect(quote.message).toBe(EXCLUDED_SHIPPING_MESSAGE);
    }

    const california = quoteCartDelivery({
      state: 'CA',
      zipCode: '94105',
      country: 'USA',
      items: item,
    });
    expect(california.status).toBe(400);
    if (california.status === 400) expect(california.message).toBe(NYC_ONLY_DELIVERY_MESSAGE);
  });

  test('international addresses stay rejected', () => {
    const quote = quoteCartDelivery({
      state: 'ON',
      zipCode: '94105',
      country: 'Canada',
      items: [{ tags: ['topdawg'], name: 'Dropship toy', price: 20, quantity: 1 }],
    });
    expect(quote.status).toBe(400);
    if (quote.status === 400) expect(quote.message).toBe(INTERNATIONAL_DELIVERY_MESSAGE);
  });
});
