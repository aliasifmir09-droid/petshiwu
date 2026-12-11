import { calculateTrustedOrderPricing } from '../../services/orderPricingService';

export const NYC_SHIPPING_ADDRESS = {
  firstName: 'John',
  lastName: 'Doe',
  street: '350 5th Ave',
  city: 'New York',
  state: 'NY',
  zipCode: '10001',
  country: 'USA',
  phone: '+12125550100',
} as const;

type OrderItemInput = {
  product: string;
  name?: string;
  image?: string;
  quantity: number;
  price?: number;
};

/**
 * Build a create-order body whose totals match calculateTrustedOrderPricing
 * for a NYC shipping address (required by the live delivery-zone gate).
 */
export async function nycOrderPayload(
  items: OrderItemInput[],
  extras: Record<string, unknown> = {}
) {
  const donationAmount = Number(extras.donationAmount) || 0;
  const couponCode = typeof extras.couponCode === 'string' ? extras.couponCode : undefined;
  const pricing = await calculateTrustedOrderPricing(
    items.map((item) => ({
      product: item.product,
      quantity: item.quantity,
      name: item.name,
      image: item.image,
    })),
    couponCode,
    donationAmount,
    undefined,
    'NY',
    '10001',
    'USA'
  );

  const shippingAddress = {
    ...NYC_SHIPPING_ADDRESS,
    ...(typeof extras.shippingAddress === 'object' && extras.shippingAddress
      ? (extras.shippingAddress as Record<string, unknown>)
      : {}),
  };

  const {
    shippingAddress: _ignoredAddress,
    itemsPrice: _i,
    shippingPrice: _s,
    taxPrice: _t,
    totalPrice: _tot,
    donationAmount: _d,
    ...rest
  } = extras;

  return {
    ...rest,
    items: pricing.items.map((item) => ({
      product: item.product,
      name: item.name,
      image: item.image,
      quantity: item.quantity,
      price: item.price,
      variant: item.variant,
    })),
    shippingAddress,
    paymentMethod: rest.paymentMethod || 'credit_card',
    paymentIntentId: rest.paymentIntentId || `pi_test_${Date.now()}`,
    itemsPrice: pricing.itemsPrice,
    shippingPrice: pricing.shippingPrice,
    taxPrice: pricing.taxPrice,
    donationAmount: pricing.donationAmount,
    totalPrice: pricing.totalPrice,
    ...(couponCode ? { couponCode } : {}),
  };
}
