import express, { Request, Response } from 'express';
import CouponUsage from '../models/CouponUsage';
import logger from '../utils/logger';
import { COUPONS, getCouponDiscount, isCouponExpired, isFreeShippingCoupon, isReusableCoupon, isTaxWaivingCoupon, normalizeCouponCode } from '../services/couponService';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_COST } from '../services/orderPricingService';

const router = express.Router();

// POST /api/v1/coupons/validate
// Body: { code, subtotal, email }
// Returns: { valid, discountAmount, message, code }
router.post('/validate', async (req: Request, res: Response) => {
  try {
    const { code, subtotal = 0, email } = req.body;

    if (!code || typeof code !== 'string') {
      return res.status(400).json({ valid: false, message: 'Please enter a coupon code.' });
    }

    const normalized = normalizeCouponCode(code);
    const coupon = COUPONS[normalized];

    if (!coupon) {
      return res.status(200).json({ valid: false, message: 'Invalid coupon code. Please check and try again.' });
    }

    if (isCouponExpired(coupon)) {
      return res.status(200).json({ valid: false, message: 'This coupon code has expired.' });
    }

    // One-use-per-email lock — skip reusable private codes (FAMILY15)
    if (email && typeof email === 'string' && email.trim() && !isReusableCoupon(normalized)) {
      const lowerEmail = email.trim().toLowerCase();
      const alreadyUsed = await CouponUsage.findOne({ email: lowerEmail, code: normalized });
      if (alreadyUsed) {
        return res.status(200).json({
          valid: false,
          message: 'This coupon has already been used on your account.',
        });
      }
    }

    const numericSubtotal = Number(subtotal) || 0;
    const discountAmount = getCouponDiscount(normalized, numericSubtotal);
    const freeShipping = isFreeShippingCoupon(normalized);
    const waivesTax = isTaxWaivingCoupon(normalized);
    const shippingWouldHaveBeen = numericSubtotal >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_COST;
    const shippingSaved = freeShipping ? shippingWouldHaveBeen : 0;
    const message = waivesTax
      ? '✓ Test order — delivery fee and tax waived'
      : freeShipping
      ? (shippingSaved > 0
        ? `✓ Delivery fee waived — $0 shipping (saving $${shippingSaved.toFixed(2)})`
        : '✓ Delivery fee waived — shipping is already free on this order')
      : `✓ ${coupon.description} — saving $${discountAmount.toFixed(2)}`;

    logger.info(`[coupons] Code ${normalized} validated for ${email || 'unknown'} — discount: $${discountAmount} freeShipping: ${freeShipping} waivesTax: ${waivesTax}`);

    return res.json({
      valid: true,
      code: normalized,
      type: coupon.type,
      value: coupon.value,
      discountAmount,
      freeShipping,
      waivesTax,
      description: coupon.description,
      message,
    });

  } catch (err: any) {
    logger.error(`[coupons] Validate error: ${err?.message}`);
    return res.status(500).json({ valid: false, message: 'Something went wrong. Please try again.' });
  }
});

// POST /api/v1/coupons/use
// Called after order is confirmed to lock in the usage
// Body: { code, email, orderId }
router.post('/use', async (req: Request, res: Response) => {
  try {
    const { code, email, orderId } = req.body;

    if (!code || !email) {
      return res.status(400).json({ success: false, message: 'Missing required fields.' });
    }

    const normalized = normalizeCouponCode(code);
    const lowerEmail = email.trim().toLowerCase();

    if (isReusableCoupon(normalized)) {
      logger.info(`[coupons] Reusable code ${normalized} left unlocked for ${lowerEmail}`);
      return res.json({ success: true, reusable: true });
    }

    // Upsert — if somehow called twice, just update orderId (no duplicate error)
    await CouponUsage.findOneAndUpdate(
      { email: lowerEmail, code: normalized },
      { email: lowerEmail, code: normalized, orderId: orderId || '', usedAt: new Date() },
      { upsert: true, new: true }
    );

    logger.info(`[coupons] Code ${normalized} marked used for ${lowerEmail}, order: ${orderId}`);
    return res.json({ success: true });

  } catch (err: any) {
    // Duplicate key = already recorded, not a real error
    if (err?.code === 11000) {
      return res.json({ success: true });
    }
    logger.error(`[coupons] Use error: ${err?.message}`);
    return res.status(500).json({ success: false, message: 'Could not record coupon usage.' });
  }
});

export default router;
