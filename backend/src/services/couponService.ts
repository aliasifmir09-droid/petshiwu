export type Coupon = {
  type: 'percent' | 'fixed' | 'free_shipping';
  value: number;
  /** Optional dollar cap for percent codes (FREEDOM20 is 20% off, max $10). */
  maxDiscount?: number;
  description: string;
  /** When true, the same email may apply this code on every order. */
  reusable?: boolean;
  /** When true, never list or advertise this code on public pages. */
  hidden?: boolean;
  /** When true, sales tax on the order is waived (private test codes only). */
  waivesTax?: boolean;
  /** Optional ISO timestamp after which the code stops working. */
  expiresAt?: string;
};

export const COUPONS: Record<string, Coupon> = {
  WELCOME10: { type: 'percent', value: 10, description: '10% off your first order' },
  WELCOME15: { type: 'percent', value: 15, description: '15% off your next order' },
  NYC10: { type: 'percent', value: 10, description: '10% off for NYC pet parents' },
  PETDAY10: { type: 'percent', value: 10, description: '10% off — National Pet Day' },
  WORLDCUP: { type: 'percent', value: 10, description: '10% off — World Cup 2026 🇺🇸⚽' },
  FREEDOM20: { type: 'percent', value: 20, maxDiscount: 10, description: '20% off first order (max $10, no autoship)' },
  BDAYGIFT: { type: 'percent', value: 15, description: "15% off on your pet's birthday" },
  RESCUE10: { type: 'percent', value: 10, description: '10% off for rescue and shelter adopters' },
  // Private family code: 15% off every product, reusable, never advertised.
  FAMILY15: {
    type: 'percent',
    value: 15,
    description: '15% off',
    reusable: true,
    hidden: true,
  },
  // Private customer-care code: 15% off for a specific customer (issued after an out-of-stock
  // cancellation). One use, expires 30 days after issue (Nov 13 2026).
  ARI15: {
    type: 'percent',
    value: 15,
    description: '15% off your next order',
    hidden: true,
    expiresAt: '2026-11-13T23:59:59Z',
  },
  // Private customer-care code: 15% off for a specific customer (issued after an item-unavailable
  // cancellation). One use, expires 30 days after issue (Nov 15 2026).
  LISA15: {
    type: 'percent',
    value: 15,
    description: '15% off your next order',
    hidden: true,
    expiresAt: '2026-11-15T23:59:59Z',
  },
  IRYNA15: {
    type: 'percent',
    value: 15,
    description: '15% off your next order',
    hidden: true,
    expiresAt: '2026-11-30T23:59:59Z',
  },
  // Oct 22: apology for the Oct 20-22 checkout payment outage. One-time use,
  // tied to the affected customer's email at finalize. Sent by email Oct 23.
  WENNY15: {
    type: 'percent',
    value: 15,
    description: '15% off your order — sorry for the checkout trouble',
    hidden: true,
    expiresAt: '2026-11-30T23:59:59Z',
  },
  // Ask first / reorder: 10% off, max $10. Autoship stays 7% off, max $10, unadvertised on checkout.
  RESTOCK5: {
    type: 'percent',
    value: 10,
    maxDiscount: 10,
    description: '10% off a reorder (max $10, no autoship)',
    reusable: true,
  },
  RESTOCK7: {
    type: 'percent',
    value: 7,
    maxDiscount: 10,
    description: '7% off Autoship restock (max $10)',
    reusable: true,
  },
  // Private test code: $0 delivery. Reusable, never advertised on the storefront.
  TESTSHIP: {
    type: 'free_shipping',
    value: 0,
    description: 'Delivery fee waived',
    reusable: true,
    hidden: true,
  },
  // Private test code: $0 delivery AND $0 tax, for test orders. Reusable, never advertised.
  TESTORDER: {
    type: 'free_shipping',
    value: 0,
    description: 'Test order — delivery fee and tax waived',
    reusable: true,
    hidden: true,
    waivesTax: true,
  },
};

export const ASK_COUPON_CODE = 'RESTOCK5';
export const AUTOSHIP_COUPON_CODE = 'RESTOCK7';
export const RESTOCK_COUPON_CODE = 'RESTOCK5';

export const normalizeCouponCode = (code: string | undefined): string =>
  (code || '').trim().toUpperCase();

export const isReusableCoupon = (code: string | undefined): boolean => {
  const coupon = COUPONS[normalizeCouponCode(code)];
  return Boolean(coupon?.reusable);
};

export const isFreeShippingCoupon = (code: string | undefined): boolean => {
  const coupon = COUPONS[normalizeCouponCode(code)];
  return coupon?.type === 'free_shipping';
};

export const isTaxWaivingCoupon = (code: string | undefined): boolean => {
  const coupon = COUPONS[normalizeCouponCode(code)];
  return Boolean(coupon?.waivesTax) && !isCouponExpired(coupon);
};

export const isCouponExpired = (coupon: Coupon | undefined): boolean =>
  Boolean(coupon?.expiresAt && new Date(coupon.expiresAt).getTime() <= Date.now());

export const getCouponDiscount = (code: string | undefined, subtotal: number): number => {
  if (!code) return 0;
  const coupon = COUPONS[normalizeCouponCode(code)];
  if (!coupon || coupon.type === 'free_shipping') return 0;
  if (isCouponExpired(coupon)) return 0;

  const amount = Number(subtotal) || 0;
  if (amount <= 0) return 0;

  if (coupon.type === 'percent') {
    const raw = (amount * coupon.value) / 100;
    const capped = coupon.maxDiscount != null ? Math.min(raw, coupon.maxDiscount) : raw;
    return Number(Math.max(0, capped).toFixed(2));
  }

  return Number(Math.min(coupon.value, amount).toFixed(2));
};
