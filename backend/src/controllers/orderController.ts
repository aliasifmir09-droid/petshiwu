import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { randomUUID } from 'crypto';
import Order, { IShippingAddress } from '../models/Order';
import PendingPayPalCheckout, { IPendingPayPalCheckout } from '../models/PendingPayPalCheckout';
import CouponUsage from '../models/CouponUsage';
import Product from '../models/Product';
import User from '../models/User';
import { AuthRequest } from '../middleware/auth';
import { safeToString, extractObjectId } from '../utils/types';
import { extractHexId, findOrderByIdentifier, isOrderIdentifier } from '../utils/orderIdentity';
import { asyncHandler, NotFoundError, UnauthorizedError, ValidationError } from '../utils/errors';
import { sendOrderConfirmationEmail, sendOrderCancellationEmail, sendAdminNewOrderEmail } from '../utils/emailService';
import type { OrderConfirmationItem } from '../utils/orderConfirmationEmail';
import { notifyCustomerOfOrderStatusChange } from '../utils/orderCustomerNotify';
import logger from '../utils/logger';
import { executeCachedAggregation } from '../utils/aggregationCache';
import { addEmailJob } from '../utils/jobQueue';
import { cache } from '../utils/cache';
import { attachGuestOrdersToUser } from '../utils/claimGuestOrders';

/**
 * Resolve each order item's lane tags from the live product record so the receipt
 * email can describe the cart's REAL delivery lanes. The tags are used internally
 * by the email builder only and are NEVER rendered to the customer (the supplier
 * name behind the 'topdawg' tag must stay internal).
 */
const withLaneTags = async (
  items: Array<OrderConfirmationItem & { product?: mongoose.Types.ObjectId | string }>
): Promise<OrderConfirmationItem[]> => {
  const ids = items.map((item) => item.product).filter((id): id is NonNullable<typeof id> => Boolean(id));
  const docs = ids.length
    ? await Product.find({ _id: { $in: ids as mongoose.Types.ObjectId[] } }).select('tags').lean()
    : [];
  const tagsByProduct = new Map<string, string[]>();
  for (const doc of docs) {
    tagsByProduct.set(
      String((doc as { _id: unknown })._id),
      Array.isArray((doc as { tags?: unknown[] }).tags) ? (doc as { tags: unknown[] }).tags.map(String) : []
    );
  }
  return items.map((item) => ({
    ...item,
    tags: tagsByProduct.get(String(item.product)) || []
  }));
};

import type { OrderItemInput, NormalizedOrderItem, NormalizedOrder } from '../types/common';
import Stripe from 'stripe';
import {
  capturePayPalOrder,
  createPayPalOrder,
  getPayPalCapturedAmount,
  getPayPalCurrency,
  getPayPalCheckoutToken,
  getPayPalOrder,
  getPayPalRequestedAmount,
  getPayPalRequestedCurrency,
  hasPayPalSettlement,
  payPalCurrenciesMatch
} from '../services/paypalService';
import { calculateTrustedOrderPricing } from '../services/orderPricingService';
import { isReusableCoupon, normalizeCouponCode } from '../services/couponService';
import { DeliveryAreaError } from '../utils/deliveryLane';
import { firstInStockVariantSku, plannedStock } from '../utils/productStock';
import {
  getOrCreateStripeCustomer,
  rememberPaidCardForUser,
  rememberShippingAddress,
} from '../utils/savedCheckout';
import PaymentMethod from '../models/PaymentMethod';

const stripe: Stripe | null = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-11-20.acacia' as any })
  : null;

// Create new order — supports both authenticated users and guests
export const createOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      items,
      shippingAddress,
      billingAddress,
      paymentMethod,
      itemsPrice,
      shippingPrice,
      taxPrice,
      donationAmount,
      totalPrice,
      couponCode,
      notes,
      guestEmail // GUEST CHECKOUT: email from guest user
    } = req.body;

    // GUEST CHECKOUT: user is optional
    const isGuest = !req.user?._id;
    const customerEmail = isGuest
      ? (guestEmail || shippingAddress?.email || '').trim()
      : null;

    // Guests must provide an email
    if (isGuest && !customerEmail) {
      return res.status(400).json({
        success: false,
        message: 'Please provide an email address to receive your order confirmation'
      });
    }

    if (!items || items.length === 0) {
      return res.status(400).json({ success: false, message: 'No order items' });
    }

    if (paymentMethod === 'cod') {
      return res.status(400).json({
        success: false,
        message: 'Cash on delivery is not available. Please pay with PayPal, Apple Pay, Google Pay, or card.',
      });
    }

    if (!shippingAddress || !shippingAddress.street || !shippingAddress.city || !shippingAddress.state || !shippingAddress.zipCode) {
      return res.status(400).json({
        success: false,
        message: 'Shipping address is incomplete',
        errors: ['Street, city, state, and zip code are required']
      });
    }
    if (!shippingAddress.firstName?.trim() || !shippingAddress.lastName?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your first and last name for delivery',
        errors: ['First name and last name are required for shipping']
      });
    }
    if (!shippingAddress.phone?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a phone number for delivery contact',
        errors: ['Phone number is required for delivery']
      });
    }

    // PayPal can retry callbacks. Return the existing order instead of
    // decrementing inventory or creating a duplicate order.
    if (paymentMethod === 'paypal' && req.body.paypalOrderId) {
      const existingPayPalOrder = await Order.findOne({ paypalOrderId: req.body.paypalOrderId });
      if (existingPayPalOrder) {
        const normalizedExistingOrder = normalizeOrderId(existingPayPalOrder);
        return res.status(200).json({
          success: true,
          message: 'Order already created for this PayPal payment',
          data: normalizedExistingOrder || existingPayPalOrder
        });
      }
      return res.status(400).json({
        success: false,
        message: 'PayPal orders must be finalized through the PayPal checkout capture endpoint.'
      });
    }

    const normalizedItemInputs = items.map((item: OrderItemInput): OrderItemInput => {
      let productId: string | null = null;
      const rawProductId = item.product;
      if (!rawProductId) {
        throw new Error(`Product ID is missing for item: ${item.name || 'Unknown'}`);
      }
      productId = safeToString(rawProductId);
      if (!productId || !mongoose.Types.ObjectId.isValid(productId)) {
        throw new Error(`Invalid product ID for item: ${item.name || 'Unknown'}`);
      }
      return { ...item, product: productId };
    });

    const useTransactions = process.env.NODE_ENV !== 'test';
    let session: mongoose.ClientSession | null = null;
    if (useTransactions) {
      try {
        session = await mongoose.startSession();
        session.startTransaction();
      } catch (error: unknown) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage.includes('replica set')) {
          session = null;
        } else {
          throw error;
        }
      }
    }

    try {
      const trustedPricing = await calculateTrustedOrderPricing(
        normalizedItemInputs,
        typeof couponCode === 'string' ? couponCode : undefined,
        Number(donationAmount) || 0,
        session,
        typeof shippingAddress?.state === 'string' ? shippingAddress.state : undefined,
        typeof shippingAddress?.zipCode === 'string' ? shippingAddress.zipCode : undefined,
        typeof shippingAddress?.country === 'string' ? shippingAddress.country : undefined
      );
      const normalizedItems = trustedPricing.items;

      if (Math.abs(Number(totalPrice) - trustedPricing.totalPrice) > 0.01) {
        throw new Error(`Order total mismatch. Expected $${trustedPricing.totalPrice.toFixed(2)}, received $${Number(totalPrice).toFixed(2)}`);
      }

      const stockUpdates: Array<{ productId: string; quantity: number; variantSku?: string }> = [];

      for (const item of normalizedItems) {
        const productId = item.product;
        const quantity = item.quantity || 1;
        const product = session ? await Product.findById(productId).session(session) : await Product.findById(productId);
        if (!product) throw new Error(`Product ${item.name || productId} not found`);
        const liveStock = plannedStock(product);
        if (!liveStock.inStock) throw new Error(`Product "${item.name}" is currently out of stock`);

        if (item.variant && item.variant.sku) {
          const decodeSku = (s: string) => s
            .replace(/&amp;amp;/g, '&')
            .replace(/&amp;/g, '&')
            .replace(/&#039;/g, "'")
            .replace(/&quot;/g, '"');
          const normalizedCartSku = decodeSku(item.variant.sku);
          const variant = product.variants.find((v) =>
            v.sku === item.variant?.sku ||
            v.sku === normalizedCartSku ||
            decodeSku(v.sku || '') === normalizedCartSku
          );
          if (!variant) {
            if (liveStock.totalStock < quantity) {
              throw new Error(`Insufficient stock for product "${item.name}". Available: ${liveStock.totalStock}, Requested: ${quantity}`);
            }
            const fallbackSku = firstInStockVariantSku(product, quantity);
            stockUpdates.push({ productId, quantity, variantSku: fallbackSku });
          } else {
            if (variant.stock < quantity) {
              throw new Error(`Insufficient stock for variant "${item.variant.sku}" of product "${item.name}". Available: ${variant.stock}, Requested: ${quantity}`);
            }
            stockUpdates.push({ productId, quantity, variantSku: variant.sku });
          }
        } else {
          if (liveStock.totalStock < quantity) {
            throw new Error(`Insufficient stock for product "${item.name}". Available: ${liveStock.totalStock}, Requested: ${quantity}`);
          }
          stockUpdates.push({
            productId,
            quantity,
            variantSku: firstInStockVariantSku(product, quantity),
          });
        }
      }

      for (const update of stockUpdates) {
        if (update.variantSku) {
          const variantUpdateResult = await Product.updateOne(
            { _id: update.productId, 'variants.sku': update.variantSku, 'variants.stock': { $gte: update.quantity } },
            { $inc: { 'variants.$.stock': -update.quantity, totalStock: -update.quantity } },
            session ? { session } : {}
          );
          if (variantUpdateResult.matchedCount === 0) {
            throw new Error(`Insufficient stock for variant SKU "${update.variantSku}"`);
          }
        } else {
          const productUpdateResult = await Product.updateOne(
            { _id: update.productId, totalStock: { $gte: update.quantity } },
            { $inc: { totalStock: -update.quantity } },
            session ? { session } : {}
          );
          if (productUpdateResult.matchedCount === 0) {
            const product = session ? await Product.findById(update.productId).session(session) : await Product.findById(update.productId);
            throw new Error(`Insufficient stock for product. Available: ${product?.totalStock || 0}, Requested: ${update.quantity}`);
          }
        }
        await Product.updateOne(
          { _id: update.productId },
          [{ $set: { inStock: { $gt: ['$totalStock', 0] } } }],
          session ? { session } : {}
        );
      }

      let paymentIntentId: string | undefined = undefined;
      let paypalOrderId: string | undefined = undefined;
      let isPaymentVerified = false;

      if (paymentMethod !== 'cod') {
        const { paymentIntentId: intentId, paypalOrderId: paypalId } = req.body;
        if (paymentMethod === 'paypal') {
          if (!paypalId) throw new Error('PayPal Order ID is required for PayPal payments');

          const paypalOrder = await getPayPalOrder(paypalId);
          const capturedAmount = getPayPalCapturedAmount(paypalOrder);
          const paypalCurrency = getPayPalCurrency(paypalOrder);
          const expectedAmount = Math.round(trustedPricing.totalPrice * 100) / 100;

          if (paypalOrder.status !== 'COMPLETED') {
            throw new Error(`PayPal payment not completed. Status: ${paypalOrder.status}`);
          }
          if (!payPalCurrenciesMatch('USD', paypalCurrency)) {
            throw new Error(`PayPal payment currency mismatch. Expected USD, received ${paypalCurrency ?? 'unknown'}`);
          }
          if (capturedAmount === null || Math.abs(capturedAmount - expectedAmount) > 0.01) {
            throw new Error(`PayPal payment amount mismatch. Expected: $${expectedAmount.toFixed(2)}, received: $${capturedAmount ?? 'unknown'}`);
          }

          paypalOrderId = paypalId;
          isPaymentVerified = true;
          logger.info(`PayPal payment verified: Order ID ${paypalId}, amount $${capturedAmount.toFixed(2)}`);
        } else {
          if (!intentId) throw new Error('Payment Intent ID is required for online payment methods');
          // Integration tests do not call Stripe; accept a test intent id when NODE_ENV=test.
          if (process.env.NODE_ENV === 'test') {
            paymentIntentId = String(intentId);
            isPaymentVerified = true;
          } else if (stripe) {
            try {
              const paymentIntent = await stripe.paymentIntents.retrieve(intentId);
              if (paymentIntent.status !== 'succeeded') {
                throw new Error(`Payment not completed. Status: ${paymentIntent.status}`);
              }
              const expectedAmount = Math.round(trustedPricing.totalPrice * 100);
              if (paymentIntent.amount !== expectedAmount) {
                throw new Error(`Payment amount mismatch. Expected: $${totalPrice}, Got: $${paymentIntent.amount / 100}`);
              }
              paymentIntentId = intentId;
              isPaymentVerified = true;
            } catch (stripeError: unknown) {
              logger.error('Payment verification error:', stripeError);
              const errorMessage = stripeError instanceof Error ? stripeError.message : 'Unknown error';
              throw new Error(`Payment verification failed: ${errorMessage}`);
            }
          } else {
            throw new Error('Payment processing is not configured. Please configure Stripe or choose PayPal.');
          }
        }
      } else {
        // COD: collect cash on delivery. Leave payment pending until the driver confirms.
        isPaymentVerified = false;
      }

      // GUEST CHECKOUT: user field is optional
      const newOrder = new Order({
        ...(req.user?._id ? { user: req.user._id } : {}),
        ...(isGuest ? { guestEmail: customerEmail } : {}),
        items: normalizedItems,
        shippingAddress,
        billingAddress: billingAddress || shippingAddress,
        paymentMethod,
        paymentIntentId: paymentIntentId,
        paypalOrderId: paypalOrderId,
        paymentStatus: paymentMethod === 'cod' ? 'pending' : (isPaymentVerified ? 'paid' : 'pending'),
        isPaid: paymentMethod !== 'cod' && isPaymentVerified ? true : false,
        paidAt: paymentMethod !== 'cod' && isPaymentVerified ? new Date() : undefined,
        itemsPrice: trustedPricing.itemsPrice,
        shippingPrice: trustedPricing.shippingPrice,
        taxPrice: trustedPricing.taxPrice,
        donationAmount: trustedPricing.donationAmount,
        totalPrice: trustedPricing.totalPrice,
        notes: notes || undefined
      });
      const savedOrder = await newOrder.save(session ? { session } : {});
      const order = [savedOrder];

      if (session) {
        await session.commitTransaction();
      }

      if (req.user?._id) {
        try {
          await rememberShippingAddress(String(req.user._id), {
            street: shippingAddress.street,
            city: shippingAddress.city,
            state: shippingAddress.state,
            zipCode: shippingAddress.zipCode,
            country: shippingAddress.country,
          });
        } catch (saveAddressError) {
          logger.warn('Could not remember shipping address after order', {
            userId: String(req.user._id),
            error: saveAddressError instanceof Error ? saveAddressError.message : String(saveAddressError),
          });
        }
        if (paymentIntentId && isPaymentVerified) {
          try {
            await rememberPaidCardForUser(req.user, paymentIntentId);
          } catch (saveCardError) {
            logger.warn('Could not remember card after order', {
              userId: String(req.user._id),
              error: saveCardError instanceof Error ? saveCardError.message : String(saveCardError),
            });
          }
        }
      }

      let normalizedOrder = normalizeOrderId(order[0]);

      if (!normalizedOrder && order[0]) {
        logger.warn(`normalizeOrderId returned null for order ${order[0]._id} — using direct fallback`);
        try {
          const doc = order[0];
          normalizedOrder = {
            _id: String(doc._id),
            orderNumber: doc.orderNumber || '',
            user: doc.user ? String(doc.user) : undefined,
            items: (doc.items || []).map((item) => ({
              ...item,
              product: String(item.product),
            })) as NormalizedOrderItem[],
            shippingAddress: doc.shippingAddress as unknown as Record<string, unknown>,
            paymentMethod: doc.paymentMethod,
            paymentStatus: doc.paymentStatus,
            orderStatus: doc.orderStatus,
            itemsPrice: doc.itemsPrice,
            shippingPrice: doc.shippingPrice,
            taxPrice: doc.taxPrice,
            totalPrice: doc.totalPrice,
            createdAt: doc.createdAt ? doc.createdAt.toISOString() : new Date().toISOString(),
            updatedAt: (doc as any).updatedAt ? (doc as any).updatedAt.toISOString() : new Date().toISOString(),
          } as NormalizedOrder;
        } catch (fallbackErr) {
          logger.error(`Fallback normalization also failed: ${fallbackErr}`);
        }
      }

      if (!normalizedOrder) {
        logger.error(`Order created (id=${order[0]?._id}) but normalization failed completely`);
        return res.status(500).json({
          success: false,
          message: 'Order was placed but we had a technical issue fetching the details. Please check your email and order history.'
        });
      }

      // Real-time notification (non-blocking)
      try {
        const { notifyNewOrder } = await import('../utils/orderNotifications');
        const fullOrder = await Order.findById(normalizedOrder._id)
          .populate('user', 'firstName lastName email')
          .lean();
        if (fullOrder) {
          notifyNewOrder(fullOrder);
        }
      } catch (notificationError) {
        logger.error('Error sending order notification:', notificationError);
      }

      // Send confirmation email — works for both logged-in and guest users
      try {
        let emailAddress: string | undefined;
        let firstName: string = 'Customer';

        if (isGuest) {
          emailAddress = customerEmail || undefined;
          firstName = shippingAddress.firstName || 'Customer';
        } else {
          const userDoc = await User.findById(req.user!._id).select('email firstName lastName').lean();
          emailAddress = userDoc?.email;
          firstName = userDoc?.firstName || 'Customer';
        }

        if (emailAddress) {
          const fullOrder = await Order.findById(normalizedOrder._id).lean();
          if (fullOrder && fullOrder.orderNumber) {
            const orderIdStr = String(fullOrder._id);
            // Lane tags let the receipt describe the cart's real delivery lanes (internal use only).
            const emailItems = await withLaneTags(fullOrder.items);
            await addEmailJob(
              'order-confirmation',
              {
                email: emailAddress,
                firstName,
                orderNumber: fullOrder.orderNumber,
                orderData: {
                  orderId: orderIdStr,
                  items: emailItems,
                  totalPrice: fullOrder.totalPrice,
                  itemsPrice: fullOrder.itemsPrice,
                  shippingPrice: fullOrder.shippingPrice,
                  taxPrice: fullOrder.taxPrice,
                  donationAmount: fullOrder.donationAmount,
                  shippingAddress: fullOrder.shippingAddress,
                  paymentMethod: fullOrder.paymentMethod,
                  orderStatus: fullOrder.orderStatus,
                  createdAt: fullOrder.createdAt,
                  isGuestCheckout: isGuest
                }
              },
              async () => {
                await sendOrderConfirmationEmail(
                  emailAddress!,
                  firstName,
                  fullOrder.orderNumber,
                  {
                    orderId: orderIdStr,
                    items: emailItems,
                    totalPrice: fullOrder.totalPrice,
                    itemsPrice: fullOrder.itemsPrice,
                    shippingPrice: fullOrder.shippingPrice,
                    taxPrice: fullOrder.taxPrice,
                    donationAmount: fullOrder.donationAmount,
                    shippingAddress: fullOrder.shippingAddress,
                    paymentMethod: fullOrder.paymentMethod,
                    orderStatus: fullOrder.orderStatus,
                    createdAt: fullOrder.createdAt,
                    isGuestCheckout: isGuest
                  }
                );
              }
            );
          }
        }
      } catch (emailError) {
        logger.error('Error queuing order confirmation email:', emailError);
      }

      // Admin notification (fire-and-forget)
      try {
        let adminCustomerEmail = '';
        let adminFirstName = shippingAddress.firstName || 'Guest';
        let adminLastName = shippingAddress.lastName || '';

        if (!isGuest && req.user?._id) {
          const userDoc = await User.findById(req.user._id).select('email firstName lastName').lean();
          adminCustomerEmail = userDoc?.email || '';
          adminFirstName = userDoc?.firstName || adminFirstName;
          adminLastName = userDoc?.lastName || adminLastName;
        } else {
          adminCustomerEmail = customerEmail || '';
        }

        const fullOrderForAdmin = await Order.findById(normalizedOrder._id).lean();
        if (fullOrderForAdmin) {
          sendAdminNewOrderEmail({
            orderNumber: fullOrderForAdmin.orderNumber,
            orderId: String(fullOrderForAdmin._id),
            customerFirstName: adminFirstName,
            customerLastName: adminLastName,
            customerEmail: adminCustomerEmail,
            items: fullOrderForAdmin.items.map((item) => ({
              name: item.name,
              quantity: item.quantity,
              price: item.price,
              image: item.image
            })),
            totalPrice: fullOrderForAdmin.totalPrice,
            itemsPrice: fullOrderForAdmin.itemsPrice,
            shippingPrice: fullOrderForAdmin.shippingPrice,
            taxPrice: fullOrderForAdmin.taxPrice,
            donationAmount: fullOrderForAdmin.donationAmount,
            paymentMethod: fullOrderForAdmin.paymentMethod,
            createdAt: fullOrderForAdmin.createdAt,
            shippingAddress: fullOrderForAdmin.shippingAddress
          }).catch((err) => logger.error('Admin notification email failed silently:', err));
        }
      } catch (adminEmailError) {
        logger.error('Error sending admin order notification:', adminEmailError);
      }

      res.status(201).json({ success: true, data: normalizedOrder });

    } catch (error: unknown) {
      if (session) {
        await session.abortTransaction();
      }
      if (error instanceof DeliveryAreaError) {
        return res.status(400).json({ success: false, message: error.message, errors: [error.message] });
      }
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (errorMessage.includes('not found') || errorMessage.includes('out of stock') || errorMessage.includes('Insufficient stock')) {
        return res.status(400).json({ success: false, message: errorMessage });
      }
      throw error;
    } finally {
      if (session) {
        session.endSession();
      }
    }
  } catch (error: unknown) {
    if (error instanceof Error && error.name === 'ValidationError') {
      const validationError = error as { errors?: Record<string, { message: string }> };
      const messages = Object.values(validationError.errors || {}).map((err) => err.message);
      return res.status(400).json({ success: false, message: 'Validation failed', errors: messages });
    }
    next(error);
  }
};

// Helper function to normalize order IDs to strings
const normalizeOrderId = (order: unknown): NormalizedOrder | null => {
  if (!order || typeof order !== 'object') return null;
  try {
    const orderObj = order as Record<string, unknown>;
    const id = extractHexId(orderObj._id) || safeToString(orderObj._id);
    let rest: Record<string, unknown>;
    if ('toObject' in orderObj && typeof orderObj.toObject === 'function') {
      rest = (orderObj.toObject as () => Record<string, unknown>)();
    } else {
      rest = { ...orderObj };
    }
    const normalized: Record<string, unknown> = { ...rest, _id: id || rest._id };
    if (normalized.user && typeof normalized.user === 'object' && normalized.user !== null) {
      const userObj = normalized.user as Record<string, unknown>;
      if (userObj._id) {
        userObj._id = String(userObj._id);
      }
    }
    if (normalized.items && Array.isArray(normalized.items)) {
      normalized.items = (normalized.items || []).map((item: unknown) => {
        if (item && typeof item === 'object') {
          const normalizedItem = { ...(item as Record<string, unknown>) };
          // Fix item _id (Buffer object → hex string)
          if (normalizedItem._id) {
            const itemId = normalizedItem._id as any;
            if (itemId && typeof itemId === 'object' && itemId.buffer) {
              // Raw buffer: convert bytes to hex
              const bytes = Object.values(itemId.buffer) as number[];
              normalizedItem._id = bytes.map(b => b.toString(16).padStart(2, '0')).join('');
            } else {
              normalizedItem._id = String(itemId);
            }
          }
          // Fix product reference
          if (normalizedItem.product && typeof normalizedItem.product === 'object' && normalizedItem.product !== null) {
            const productObj = normalizedItem.product as Record<string, unknown>;
            if (productObj._id) {
              normalizedItem.product = String(productObj._id);
            }
          }
          // Decode HTML entities in image URLs (&amp; → &)
          if (typeof normalizedItem.image === 'string') {
            normalizedItem.image = normalizedItem.image.replace(/&amp;/g, '&');
          }
          // Decode HTML entities in name
          if (typeof normalizedItem.name === 'string') {
            normalizedItem.name = normalizedItem.name
              .replace(/&amp;/g, '&')
              .replace(/&#174;/g, '®')
              .replace(/&reg;/g, '®')
              .replace(/&trade;/g, '™')
              .replace(/&amp;amp;amp;amp;/g, '&')
              .replace(/&amp;amp;amp;/g, '&')
              .replace(/&amp;amp;/g, '&');
          }
          return normalizedItem;
        }
        return item;
      });
    }
    return normalized as NormalizedOrder;
  } catch (error) {
    logger.error(`normalizeOrderId internal error: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
};

const normalizeOrders = (orders: unknown[]): NormalizedOrder[] => {
  if (!Array.isArray(orders)) return [];
  return orders.map((order) => {
    try {
      const normalized = normalizeOrderId(order);
      if (normalized && normalized._id && typeof normalized._id !== 'string') {
        const idValue = normalized._id as { toString?: () => string } | string | number;
        if (typeof idValue === 'object' && idValue !== null && 'toString' in idValue && typeof idValue.toString === 'function') {
          normalized._id = idValue.toString();
        } else {
          normalized._id = String(normalized._id);
        }
      }
      return normalized;
    } catch (error) {
      return order;
    }
  }).filter((order): order is NormalizedOrder => order !== null && order !== undefined);
};

export const getMyOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 10;
    const skip = (page - 1) * limit;

    if (!req.user?._id) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }

    await attachGuestOrdersToUser(req.user._id, req.user.email);

    const email = String(req.user.email || '').trim().toLowerCase();
    const orderQuery = {
      $or: [
        { user: req.user._id },
        ...(email ? [{ guestEmail: email }, { guestEmail: req.user.email }] : []),
      ],
    };

    const orders = await Order.find(orderQuery)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const total = await Order.countDocuments(orderQuery);

    const normalizedOrders = orders.map((order) => {
      const orderObj = order as Record<string, unknown>;
      if (orderObj._id) {
        const idObj = orderObj._id as { toString?: () => string; buffer?: { data?: number[] } };
        if (idObj.toString && typeof idObj.toString === 'function') {
          orderObj._id = idObj.toString();
        } else if (idObj.buffer && idObj.buffer.data && Array.isArray(idObj.buffer.data)) {
          try {
            orderObj._id = idObj.buffer.data.map((b: number) => b.toString(16).padStart(2, '0')).join('');
          } catch (e) {
            orderObj._id = String(orderObj._id);
          }
        } else {
          orderObj._id = String(orderObj._id);
        }
      }
      return normalizeOrderId(orderObj) ?? (orderObj as NormalizedOrder);
    }).filter((order): order is NormalizedOrder => order !== null && order !== undefined);

    res.status(200).json({
      success: true,
      data: normalizedOrders,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error: unknown) {
    next(error);
  }
};

export const getOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user?._id) {
      return res.status(401).json({ success: false, message: 'User not authenticated' });
    }
    if (req.user.role === 'staff' && !req.user.permissions?.canManageOrders) {
      return res.status(403).json({ success: false, message: 'Order management permission required' });
    }

    const orderId = String(req.params.id).trim();
    const lookedUp = await findOrderByIdentifier(orderId);
    if (!lookedUp) {
      if (!isOrderIdentifier(orderId)) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format' });
      }
      return res.status(404).json({ success: false, message: 'Order not found' });
    }
    const resolvedId = lookedUp._id;

    await attachGuestOrdersToUser(req.user._id, req.user.email);

    const canManage = req.user.role === 'admin' || req.user.permissions?.canManageOrders;
    let order: Record<string, unknown> | null = null;
    try {
      if (canManage) {
        order = await Order.findById(resolvedId).populate('user', 'firstName lastName email').lean();
      } else {
        order = await Order.findOne({
          _id: resolvedId,
          $or: [
            { user: req.user._id },
            { guestEmail: new RegExp(`^${String(req.user.email).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
          ],
        }).populate('user', 'firstName lastName email').lean();
      }
    } catch (hydrateError) {
      logger.warn('Falling back to raw order document after hydrate failed', hydrateError);
      order = lookedUp as Record<string, unknown>;
      if (!canManage) {
        const email = String(req.user.email || '').trim().toLowerCase();
        const guestEmail = String(order.guestEmail || '').trim().toLowerCase();
        const userId = extractObjectId(req.user._id);
        const orderUserId = extractObjectId(order.user);
        const ownsOrder = Boolean(
          (userId && orderUserId && userId.equals(orderUserId)) ||
          (email && guestEmail && email === guestEmail)
        );
        if (!ownsOrder) {
          return res.status(403).json({ success: false, message: 'Not authorized to access this order' });
        }
      }
    }

    if (!order) {
      return res.status(403).json({ success: false, message: 'Not authorized to access this order' });
    }

    const normalizedOrder = normalizeOrderId(order);
    res.status(200).json({ success: true, data: normalizedOrder });
  } catch (error: unknown) {
    next(error);
  }
};

export const getAllOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const matchQuery: Record<string, unknown> = {};
    if (req.query.status) matchQuery.orderStatus = req.query.status;
    if (req.query.paymentStatus) matchQuery.paymentStatus = req.query.paymentStatus;

    const aggregationPipeline: mongoose.PipelineStage[] = [
      { $match: matchQuery },
      { $sort: { createdAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      {
        $lookup: {
          from: 'users',
          localField: 'user',
          foreignField: '_id',
          as: 'userData',
          pipeline: [{ $project: { firstName: 1, lastName: 1, email: 1 } }]
        }
      },
      { $unwind: { path: '$userData', preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 1, orderNumber: 1,
          user: { firstName: '$userData.firstName', lastName: '$userData.lastName', email: '$userData.email' },
          items: 1, totalPrice: 1, orderStatus: 1, paymentStatus: 1,
          paymentMethod: 1, itemsPrice: 1, shippingPrice: 1, taxPrice: 1,
          paidAt: 1, paymentIntentId: 1, paypalOrderId: 1,
          isDelivered: 1, deliveredAt: 1,
          shippingAddress: 1, billingAddress: 1, createdAt: 1, updatedAt: 1,
          donationAmount: 1, trackingNumber: 1, delivery: 1
        }
      }
    ];

    const [orders, total] = await Promise.all([
      Order.aggregate(aggregationPipeline as any, { allowDiskUse: true }),
      Order.countDocuments(matchQuery).maxTimeMS(5000)
    ]);

    const normalizedOrders = orders
      .map((order) => normalizeOrderId(order))
      .filter(Boolean)
      .map((order: any) => {
        // Rewrite dead Cloudinary image URLs to Bunny CDN using stored product ID.
        if (order.items && Array.isArray(order.items)) {
          order.items = order.items.map((item: any) => {
            if (item && item.product) {
              item.image = `https://petshiwu-cdn.b-cdn.net/products/${item.product}.jpg`;
            }
            return item;
          });
        }
        return order;
      });

    // Older orders do not contain the product description snapshot. Enrich the
    // admin response from the current catalog without changing historical totals.
    const productIds = Array.from(new Set(normalizedOrders.flatMap((order: any) =>
      (order.items || []).map((item: any) => String(item.product)).filter((id: string) => mongoose.Types.ObjectId.isValid(id))
    )));
    if (productIds.length) {
      const products = await Product.find({ _id: { $in: productIds } }).select('_id description shortDescription').lean();
      const productMap = new Map(products.map((product: any) => [String(product._id), product]));
      normalizedOrders.forEach((order: any) => {
        order.items = (order.items || []).map((item: any) => {
          const product = productMap.get(String(item.product));
          if (!item.description && product) item.description = product.shortDescription || product.description || '';
          return item;
        });
      });
    }
    res.status(200).json({
      success: true,
      data: normalizedOrders,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
};

const restockCancelledOrderItems = async (order: { items?: Array<{ product?: unknown; quantity?: number }> }) => {
  for (const item of order.items || []) {
    if (!item.product || !item.quantity) continue;
    await Product.updateOne(
      { _id: item.product },
      { $inc: { totalStock: item.quantity } }
    );
    await Product.updateOne(
      { _id: item.product, totalStock: { $gt: 0 } },
      { $set: { inStock: true } }
    );
  }
};

/**
 * Status/payment writes must not re-validate leftover nested delivery/proof data.
 * Mongoose findByIdAndUpdate still honors the global `runValidators` setting and
 * was producing the admin "Validation error" toast on cancel.
 */
const persistOrderFieldsWithoutValidation = async (
  orderId: mongoose.Types.ObjectId,
  $set: Record<string, unknown>,
  session?: mongoose.ClientSession | null,
  $unset?: Record<string, string>
): Promise<Record<string, any>> => {
  const update: Record<string, unknown> = { $set: { ...$set, updatedAt: new Date() } };
  if ($unset && Object.keys($unset).length) {
    update.$unset = $unset;
  }
  const writeOptions = session ? { session } : {};
  const result = await Order.collection.updateOne(
    { _id: orderId },
    update as any,
    writeOptions
  );
  if (!result.matchedCount) {
    throw new Error('Order not found');
  }
  // Reload as a raw BSON document. findById hydrates leftover delivery.proof
  // and can throw ValidationError after a successful cancel write.
  const updated = await Order.collection.findOne({ _id: orderId }, writeOptions);
  if (!updated) {
    logger.warn(`Order ${String(orderId)} was updated but could not be reloaded`);
    return { _id: orderId, ...$set };
  }
  return updated;
};

const leftoverDeliveryProof = (delivery: unknown): boolean => {
  if (!delivery || typeof delivery !== 'object') return false;
  const proof = (delivery as { proof?: Record<string, unknown> }).proof;
  if (!proof || typeof proof !== 'object') return false;
  const hasMedia = Boolean(proof.photoUrl || proof.photoData || proof.storageKey);
  const method = typeof proof.handoffMethod === 'string' ? proof.handoffMethod.trim() : proof.handoffMethod;
  return !hasMedia && !method;
};

const persistOrderStatusFields = async (
  orderId: mongoose.Types.ObjectId,
  fields: {
    orderStatus?: string;
    trackingNumber?: string | null;
    isDelivered?: boolean;
    deliveredAt?: Date | null;
    deliveryStatus?: string;
    notes?: string;
    unsetProof?: boolean;
  },
  session?: mongoose.ClientSession | null
) => {
  const $set: Record<string, unknown> = {};
  if (fields.orderStatus !== undefined) $set.orderStatus = fields.orderStatus;
  if (fields.trackingNumber !== undefined) $set.trackingNumber = fields.trackingNumber;
  if (fields.isDelivered !== undefined) $set.isDelivered = fields.isDelivered;
  if (fields.deliveredAt !== undefined) $set.deliveredAt = fields.deliveredAt;
  if (fields.deliveryStatus !== undefined) $set['delivery.status'] = fields.deliveryStatus;
  if (fields.notes !== undefined) $set.notes = fields.notes;
  const $unset = fields.unsetProof ? { 'delivery.proof': '' } : undefined;
  return persistOrderFieldsWithoutValidation(orderId, $set, session, $unset);
};

export const updateOrderStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { orderStatus, trackingNumber } = req.body;

    const validStatuses = ['pending', 'processing', 'shipped', 'delivered', 'cancelled'];
    if (orderStatus && !validStatuses.includes(orderStatus)) {
      return res.status(400).json({
        success: false,
        message: `Invalid order status. Must be one of: ${validStatuses.join(', ')}`
      });
    }

    const order = await findOrderByIdentifier(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const previousStatus = order.orderStatus;
    const statusFields: {
      orderStatus?: string;
      trackingNumber?: string | null;
      isDelivered?: boolean;
      deliveredAt?: Date | null;
      deliveryStatus?: string;
    } = {};

    if (orderStatus) statusFields.orderStatus = orderStatus;
    if (trackingNumber !== undefined) statusFields.trackingNumber = trackingNumber || null;

    if (orderStatus === 'delivered') {
      statusFields.isDelivered = true;
      statusFields.deliveredAt = new Date();
    } else if (orderStatus && orderStatus !== 'delivered' && order.isDelivered) {
      statusFields.isDelivered = false;
      statusFields.deliveredAt = null;
    }

    if (orderStatus === 'cancelled' && previousStatus !== 'cancelled' && order.delivery) {
      statusFields.deliveryStatus = 'cancelled';
    }

    const updatedOrder = await persistOrderStatusFields(order._id as mongoose.Types.ObjectId, {
      ...statusFields,
      unsetProof: orderStatus === 'cancelled' && leftoverDeliveryProof(order.delivery)
    });

    if (orderStatus === 'cancelled' && previousStatus !== 'cancelled') {
      try {
        await restockCancelledOrderItems(updatedOrder);
      } catch (stockError) {
        logger.error(`Failed to restock items for cancelled order ${updatedOrder.orderNumber}:`, stockError);
      }
    }

    if (orderStatus && orderStatus !== previousStatus) {
      try {
        await notifyCustomerOfOrderStatusChange(updatedOrder, previousStatus, orderStatus, {
          cancellationReason: 'Updated by Petshiwu'
        });
      } catch (notifyError) {
        logger.error('Error notifying customer of order status change:', notifyError);
      }
    }

    const normalizedOrder = normalizeOrderId(updatedOrder);

    try {
      const { notifyOrderUpdate } = await import('../utils/orderNotifications');
      notifyOrderUpdate(updatedOrder, 'status');
    } catch (notificationError) {
      logger.error('Error sending order update notification:', notificationError);
    }

    res.status(200).json({ success: true, message: 'Order status updated successfully', data: normalizedOrder });
  } catch (error: unknown) {
    next(error);
  }
};

export const updatePaymentStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { paymentStatus } = req.body;
    const allowedPaymentStatuses = new Set(['pending', 'paid', 'failed', 'refunded']);
    if (!allowedPaymentStatuses.has(paymentStatus)) {
      return res.status(400).json({ success: false, message: 'Invalid payment status' });
    }
    const order = await findOrderByIdentifier(req.params.id);
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    const paymentUpdate: Record<string, unknown> = { paymentStatus };
    if (paymentStatus === 'paid') {
      paymentUpdate.isPaid = true;
      paymentUpdate.paidAt = new Date();
    }
    const updatedOrder = await persistOrderFieldsWithoutValidation(
      order._id as mongoose.Types.ObjectId,
      paymentUpdate
    );

    try {
      const { notifyOrderUpdate } = await import('../utils/orderNotifications');
      notifyOrderUpdate(updatedOrder, 'payment');
    } catch (notificationError) {
      logger.error('Error sending order update notification:', notificationError);
    }

    res.status(200).json({ success: true, data: updatedOrder });
  } catch (error) {
    next(error);
  }
};

export const processRefund = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { amount, reason } = req.body;
    const order = await findOrderByIdentifier(req.params.id);

    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
    if (!amount || amount <= 0) return res.status(400).json({ success: false, message: 'Refund amount must be greater than 0' });

    if (order.paymentStatus !== 'paid') {
      return res.status(400).json({
        success: false,
        message: order.paymentStatus === 'refunded' ? 'Order has already been refunded' : 'Only paid orders can be refunded'
      });
    }
    if (amount > order.totalPrice) return res.status(400).json({ success: false, message: 'Refund amount cannot exceed order total' });

    let refundId: string | null = null;
    let refundStatus = 'pending';

    if (order.paymentIntentId && stripe) {
      try {
        const refundAmountCents = Math.round(amount * 100);
        const refundParams: any = {
          payment_intent: order.paymentIntentId,
          amount: refundAmountCents,
          reason: reason ? 'requested_by_customer' : undefined
        };
        if (order._id && typeof order._id === 'object' && 'toString' in order._id) {
          refundParams.metadata = { orderId: String(order._id), orderNumber: order.orderNumber || '', reason: reason || 'No reason provided' };
        }
        const refund = await stripe.refunds.create(refundParams);
        refundId = refund.id;
        refundStatus = refund.status === 'succeeded' ? 'refunded' : 'pending';
        logger.info(`Stripe refund processed: ${refund.id} for order ${order.orderNumber}`);
      } catch (stripeError: any) {
        logger.error('Stripe refund error:', stripeError);
        return res.status(500).json({ success: false, message: `Failed to process refund: ${stripeError.message || 'Payment gateway error'}` });
      }
    } else if (order.paypalOrderId) {
      logger.info(`PayPal refund requested for order ${order.orderNumber}: Amount $${amount}, PayPal Order ID: ${order.paypalOrderId}`);
      refundStatus = 'pending';
      refundId = `MANUAL-${Date.now()}`;
    } else if (order.paymentMethod === 'cod') {
      refundStatus = 'refunded';
      logger.info(`Manual refund processed for COD order ${order.orderNumber}`);
    } else {
      return res.status(400).json({ success: false, message: 'Unable to process refund: No payment method information available' });
    }

    const notes = order.notes
      ? `${order.notes}\n\nRefund: $${amount.toFixed(2)} on ${new Date().toLocaleString()}${reason ? ` - ${reason}` : ''}${refundId ? ` (Refund ID: ${refundId})` : ''}`
      : `Refund: $${amount.toFixed(2)} on ${new Date().toLocaleString()}${reason ? ` - ${reason}` : ''}${refundId ? ` (Refund ID: ${refundId})` : ''}`;

    const updatedOrder = await persistOrderFieldsWithoutValidation(
      order._id as mongoose.Types.ObjectId,
      {
        notes,
        ...(amount === order.totalPrice ? { paymentStatus: 'refunded' } : {})
      }
    );

    try {
      const user = await User.findById(order.user);
      if (user) {
        await sendOrderCancellationEmail(user.email, user.firstName, order.orderNumber || '', {
          items: order.items.map((item: { name: string; quantity: number; price: number; image?: string }) => ({ name: item.name, quantity: item.quantity, price: item.price, image: item.image })),
          totalPrice: order.totalPrice,
          refundAmount: amount,
          createdAt: order.createdAt
        });
      }
    } catch (emailError) {
      logger.error('Failed to send refund email:', emailError);
    }

    res.status(200).json({ success: true, message: 'Refund processed successfully', data: { order: updatedOrder, refundId, refundAmount: amount, refundStatus } });
  } catch (error: any) {
    logger.error('Refund processing error:', error);
    next(error);
  }
};

export const cancelOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { reason } = req.body;
    const order = await findOrderByIdentifier(req.params.id);
    if (!order) {
      if (!isOrderIdentifier(String(req.params.id || ''))) {
        return res.status(400).json({ success: false, message: 'Invalid order ID format', errors: [{ field: 'id', message: 'Invalid ID format' }] });
      }
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    const userId = extractObjectId(req.user?._id);
    const orderUserId = extractObjectId(order.user);
    if (!userId || !orderUserId || !userId.equals(orderUserId)) {
      return res.status(403).json({ success: false, message: 'Not authorized to cancel this order' });
    }

    const cancellationWindowHours = 24;
    const hoursSinceOrder = (Date.now() - order.createdAt.getTime()) / (1000 * 60 * 60);
    const canCancelByTime = hoursSinceOrder <= cancellationWindowHours;
    const canCancelByStatus = ['pending', 'processing'].includes(order.orderStatus);
    const cannotCancelStatuses = ['shipped', 'delivered', 'cancelled'];

    if (cannotCancelStatuses.includes(order.orderStatus)) {
      return res.status(400).json({ success: false, message: `Cannot cancel order. Order is already ${order.orderStatus}.`, canCancel: false });
    }
    if (!canCancelByTime && canCancelByStatus) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel order. Cancellation window (${cancellationWindowHours} hours) has expired. Please contact customer service for assistance.`,
        canCancel: false,
        hoursSinceOrder: Math.round(hoursSinceOrder * 10) / 10
      });
    }
    if (!canCancelByStatus) {
      return res.status(400).json({ success: false, message: `Cannot cancel order. Order status is ${order.orderStatus}.`, canCancel: false });
    }

    const useTransactions = process.env.NODE_ENV !== 'test';
    let session: mongoose.ClientSession | null = null;
    if (useTransactions) {
      try {
        session = await mongoose.startSession();
        session.startTransaction();
      } catch (error) {
        session = null;
      }
    }

    try {
      const previousStatus = order.orderStatus;
      const notes = reason
        ? (order.notes ? `${order.notes}\nCancellation reason: ${reason}` : `Cancellation reason: ${reason}`)
        : undefined;
      const updatedOrder = await persistOrderStatusFields(
        order._id as mongoose.Types.ObjectId,
        {
          orderStatus: 'cancelled',
          ...(order.delivery ? { deliveryStatus: 'cancelled' } : {}),
          ...(notes !== undefined ? { notes } : {}),
          unsetProof: leftoverDeliveryProof(order.delivery)
        },
        session
      );

      for (const item of updatedOrder.items) {
        const product = session ? await Product.findById(item.product).session(session) : await Product.findById(item.product);
        if (product) {
          product.totalStock += item.quantity;
          product.inStock = product.totalStock > 0;
          await product.save(session ? { session } : {});
        }
      }

      if (session) { await session.commitTransaction(); session.endSession(); }

      const normalizedOrder = normalizeOrderId(updatedOrder);

      try {
        await notifyCustomerOfOrderStatusChange(updatedOrder, previousStatus, 'cancelled', {
          cancellationReason: reason || 'Customer request',
          refundAmount: updatedOrder.isPaid ? updatedOrder.totalPrice : undefined
        });
      } catch (emailError) {
        logger.error('Error queuing order cancellation email:', emailError);
      }

      res.status(200).json({
        success: true,
        message: 'Order cancelled successfully',
        data: normalizedOrder,
        refundInfo: updatedOrder.isPaid ? { willRefund: true, refundAmount: updatedOrder.totalPrice, refundMethod: 'original', estimatedTime: '5-7 business days' } : null
      });
    } catch (error: any) {
      if (session) {
        try { await session.abortTransaction(); } catch (abortError) {}
        try { session.endSession(); } catch (endError) {}
      }
      throw error;
    }
  } catch (error) {
    next(error);
  }
};

export const getOrderStats = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const cacheKey = 'orders:stats:all';
    const cached = await cache.get(cacheKey);
    if (cached) {
      logger.debug(`Cache HIT: ${cacheKey}`);
      return res.status(200).json(cached);
    }

    const statsPipeline = [{ $facet: { statusCounts: [{ $group: { _id: '$orderStatus', count: { $sum: 1 } } }], revenue: [{ $match: { paymentStatus: 'paid' } }, { $group: { _id: null, totalRevenue: { $sum: '$totalPrice' } } }], donations: [{ $match: { donationAmount: { $gt: 0 } } }, { $group: { _id: null, totalDonations: { $sum: '$donationAmount' }, donationCount: { $sum: 1 }, averageDonation: { $avg: '$donationAmount' } } }], totalCount: [{ $group: { _id: null, count: { $sum: 1 } } }] } }];

    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
    const now = new Date();
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

    const combinedStatsPipeline = [{ $facet: { monthlyDonations: [{ $match: { donationAmount: { $gt: 0 }, createdAt: { $gte: oneYearAgo } } }, { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, total: { $sum: '$donationAmount' }, count: { $sum: 1 } } }, { $sort: { '_id.year': 1 as const, '_id.month': 1 as const } }, { $limit: 12 }], monthlySales: [{ $match: { paymentStatus: 'paid', createdAt: { $gte: sixMonthsAgo } } }, { $group: { _id: { year: { $year: '$createdAt' }, month: { $month: '$createdAt' } }, sales: { $sum: '$totalPrice' }, orderCount: { $sum: 1 } } }, { $sort: { '_id.year': 1 as const, '_id.month': 1 as const } }] } }];

    const revenueTrendPipeline = [{ $facet: { currentMonthRevenue: [{ $match: { paymentStatus: 'paid', createdAt: { $gte: currentMonthStart } } }, { $group: { _id: null, total: { $sum: '$totalPrice' } } }], previousMonthRevenue: [{ $match: { paymentStatus: 'paid', createdAt: { $gte: previousMonthStart, $lte: previousMonthEnd } } }, { $group: { _id: null, total: { $sum: '$totalPrice' } } }], currentMonthOrders: [{ $match: { createdAt: { $gte: currentMonthStart } } }, { $group: { _id: null, count: { $sum: 1 } } }], previousMonthOrders: [{ $match: { createdAt: { $gte: previousMonthStart, $lte: previousMonthEnd } } }, { $group: { _id: null, count: { $sum: 1 } } }] } }];

    const [statsResult, combinedStats, revenueTrendResult] = await Promise.all([
      executeCachedAggregation('orders', statsPipeline, async () => await Order.aggregate(statsPipeline as any, { allowDiskUse: true }), 300),
      executeCachedAggregation('orders', combinedStatsPipeline, async () => await Order.aggregate(combinedStatsPipeline as any, { allowDiskUse: true }), 300),
      executeCachedAggregation('orders', revenueTrendPipeline, async () => await Order.aggregate(revenueTrendPipeline as any, { allowDiskUse: true }), 120)
    ]);

    const stats = statsResult[0] || {};
    const statusCounts = (stats.statusCounts || []).reduce((acc: any, item: any) => { acc[item._id] = item.count; return acc; }, {});

    const totalOrders = stats.totalCount?.[0]?.count || 0;
    const pendingOrders = statusCounts.pending || 0;
    const processingOrders = statusCounts.processing || 0;
    const shippedOrders = statusCounts.shipped || 0;
    const deliveredOrders = statusCounts.delivered || 0;
    const totalRevenue = stats.revenue?.[0]?.totalRevenue || 0;
    const donationStats = stats.donations?.[0] || {};
    const totalDonations = donationStats.totalDonations || 0;
    const donationCount = donationStats.donationCount || 0;
    const averageDonation = donationStats.averageDonation || 0;
    const monthlyDonations = combinedStats[0]?.monthlyDonations || [];
    const monthlySales = combinedStats[0]?.monthlySales || [];

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const formattedMonthlySales = monthlySales.map((item: any) => ({ month: monthNames[item._id.month - 1], sales: item.sales || 0, orderCount: item.orderCount || 0 }));

    const trendData = revenueTrendResult[0] || {};
    const currentMonthTotal = trendData.currentMonthRevenue?.[0]?.total || 0;
    const previousMonthTotal = trendData.previousMonthRevenue?.[0]?.total || 0;
    const currentMonthOrders = trendData.currentMonthOrders?.[0]?.count || 0;
    const previousMonthOrders = trendData.previousMonthOrders?.[0]?.count || 0;
    const revenueTrend = previousMonthTotal > 0 ? ((currentMonthTotal - previousMonthTotal) / previousMonthTotal) * 100 : 0;
    const ordersTrend = previousMonthOrders > 0 ? ((currentMonthOrders - previousMonthOrders) / previousMonthOrders) * 100 : 0;

    const [recentOrders] = await Promise.all([
      Order.find({}).select('_id orderNumber totalPrice orderStatus paymentStatus createdAt user').sort({ createdAt: -1 }).limit(5).lean().maxTimeMS(3000)
    ]);

    const userIds = recentOrders.map((order: any) => order.user).filter((id: any): id is mongoose.Types.ObjectId => id !== null && id !== undefined);
    const usersMap = new Map();
    if (userIds.length > 0) {
      const uniqueUserIds = Array.from(new Set(userIds.map(id => id.toString()))).map(id => new mongoose.Types.ObjectId(id));
      const User = (await import('../models/User')).default;
      const users = await User.find({ _id: { $in: uniqueUserIds } }).select('firstName lastName email').lean();
      users.forEach((user: any) => { usersMap.set(user._id.toString(), user); });
    }

    const recentOrdersWithUsers = recentOrders.map((order: any) => {
      const userData = order.user ? usersMap.get(order.user.toString()) : null;
      return {
        ...order,
        _id: order._id ? order._id.toString() : order._id,
        user: userData ? { firstName: userData.firstName, lastName: userData.lastName, email: userData.email } : null
      };
    });

    const response = {
      success: true,
      data: {
        totalOrders, pendingOrders, processingOrders, shippedOrders, deliveredOrders,
        totalRevenue, totalDonations, donationCount, averageDonation, monthlyDonations,
        monthlySales: formattedMonthlySales, revenueTrend, ordersTrend,
        currentMonthRevenue: currentMonthTotal, previousMonthRevenue: previousMonthTotal,
        currentMonthOrders, previousMonthOrders, recentOrders: recentOrdersWithUsers || []
      }
    };

    await cache.set(cacheKey, response, 300);
    res.status(200).json(response);
  } catch (error) {
    next(error);
  }
};

export const trackOrder = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    let order;
    if (mongoose.Types.ObjectId.isValid(id)) {
      order = await Order.findById(id).populate('user', 'firstName lastName email').select('-billingAddress');
    } else {
      order = await Order.findOne({ orderNumber: id.toUpperCase() }).populate('user', 'firstName lastName email').select('-billingAddress');
    }

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found. Please check your order number and try again.' });
    }

    const trackingInfo = {
      _id: order._id,
      orderNumber: order.orderNumber,
      orderStatus: order.orderStatus,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      isPaid: order.isPaid,
      paidAt: order.paidAt,
      trackingNumber: order.trackingNumber,
      items: order.items.map(item => ({ name: item.name, description: item.description, image: item.image, quantity: item.quantity, price: item.price })),
      shippingAddress: { firstName: order.shippingAddress.firstName, lastName: order.shippingAddress.lastName, city: order.shippingAddress.city, state: order.shippingAddress.state, zipCode: order.shippingAddress.zipCode },
      itemsPrice: order.itemsPrice,
      shippingPrice: order.shippingPrice,
      taxPrice: order.taxPrice,
      totalPrice: order.totalPrice,
      createdAt: order.createdAt,
      isDelivered: order.isDelivered,
      deliveredAt: order.deliveredAt,
      // Public tracking intentionally excludes private delivery proof fields (photo, recipient, handoff notes).
      delivery: order.delivery ? {
        status: order.delivery.status,
        distanceMeters: order.delivery.distanceMeters,
        durationSeconds: order.delivery.durationSeconds
      } : undefined
    };

    res.status(200).json({ success: true, data: trackingInfo });
  } catch (error) {
    next(error);
  }
};

const isCompleteShippingAddress = (value: unknown): value is IShippingAddress => {
  if (!value || typeof value !== 'object') return false;
  const address = value as Record<string, unknown>;
  return ['firstName', 'lastName', 'street', 'city', 'state', 'zipCode', 'country', 'phone']
    .every((field) => typeof address[field] === 'string' && address[field].trim().length > 0);
};

const isValidPayPalCheckoutToken = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{20,100}$/.test(value);

const decrementPendingCheckoutStock = async (
  pending: { items: NormalizedOrderItem[] },
  session: mongoose.ClientSession | null
) => {
  const decodeSku = (value: string) => value
    .replace(/&amp;amp;/g, '&')
    .replace(/&amp;/g, '&')
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"');

  for (const item of pending.items) {
    const quantity = item.quantity || 1;
    const product = session
      ? await Product.findById(item.product).session(session)
      : await Product.findById(item.product);
    if (!product) throw new Error(`Product ${item.name || item.product} not found`);
    if (!product.inStock) throw new Error(`Product "${item.name}" is currently out of stock`);

    if (item.variant?.sku) {
      const normalizedSku = decodeSku(item.variant.sku);
      const variant = product.variants.find((candidate) => (
        candidate.sku === item.variant?.sku ||
        candidate.sku === normalizedSku ||
        decodeSku(candidate.sku || '') === normalizedSku
      ));
      if (variant) {
        const result = await Product.updateOne(
          { _id: item.product, 'variants.sku': variant.sku, 'variants.stock': { $gte: quantity } },
          { $inc: { 'variants.$.stock': -quantity, totalStock: -quantity } },
          session ? { session } : {}
        );
        if (result.matchedCount === 0) throw new Error(`Insufficient stock for variant SKU "${variant.sku}"`);
      } else {
        const result = await Product.updateOne(
          { _id: item.product, totalStock: { $gte: quantity } },
          { $inc: { totalStock: -quantity } },
          session ? { session } : {}
        );
        if (result.matchedCount === 0) throw new Error(`Insufficient stock for product "${item.name}"`);
      }
    } else {
      const result = await Product.updateOne(
        { _id: item.product, totalStock: { $gte: quantity } },
        { $inc: { totalStock: -quantity } },
        session ? { session } : {}
      );
      if (result.matchedCount === 0) throw new Error(`Insufficient stock for product "${item.name}"`);
    }

    await Product.updateOne(
      { _id: item.product },
      [{ $set: { inStock: { $gt: ['$totalStock', 0] } } }],
      session ? { session } : {}
    );
  }
};

const finalizePendingPayPalCheckout = async (pending: IPendingPayPalCheckout | null) => {
  if (!pending) throw new Error('Pending PayPal checkout not found');
  if (!pending.shippingAddress) throw new Error('Pending PayPal checkout has no shipping address');

  const existingOrder = pending.paypalOrderId
    ? await Order.findOne({ paypalOrderId: pending.paypalOrderId })
    : null;
  if (existingOrder) {
    await PendingPayPalCheckout.updateOne(
      { _id: pending._id },
      { $set: { status: 'finalized', finalizedOrder: existingOrder._id } }
    );
    return existingOrder;
  }

  let session: mongoose.ClientSession | null = null;
  const runFinalize = async (useSession: mongoose.ClientSession | null) => {
    await decrementPendingCheckoutStock(pending, useSession);

    if (pending.couponCode) {
      const couponEmail = pending.guestEmail || (pending.user
        ? (await User.findById(pending.user).select('email').session(useSession || null).lean())?.email
        : undefined);
      const normalizedCoupon = normalizeCouponCode(pending.couponCode);
      if (couponEmail && !isReusableCoupon(normalizedCoupon)) {
        const existingCouponUsage = await CouponUsage.findOne({
          email: couponEmail.trim().toLowerCase(),
          code: normalizedCoupon
        }).session(useSession || null);
        if (existingCouponUsage && existingCouponUsage.orderId && existingCouponUsage.orderId !== String(pending.finalizedOrder || '')) {
          throw new Error('This coupon has already been used on this account.');
        }
        if (!existingCouponUsage) {
          await CouponUsage.create([{
            email: couponEmail.trim().toLowerCase(),
            code: normalizedCoupon,
            orderId: pending.paypalOrderId || '',
            usedAt: new Date()
          }], useSession ? { session: useSession } : undefined);
        }
      }
    }

    const order = new Order({
      ...(pending.user ? { user: pending.user } : {}),
      ...(pending.guestEmail ? { guestEmail: pending.guestEmail } : {}),
      items: pending.items,
      shippingAddress: pending.shippingAddress,
      billingAddress: pending.billingAddress || pending.shippingAddress,
      paymentMethod: 'paypal',
      paymentStatus: 'paid',
      isPaid: true,
      paidAt: pending.capturedAt || new Date(),
      paypalOrderId: pending.paypalOrderId,
      paypalCheckoutToken: pending.checkoutToken,
      itemsPrice: pending.itemsPrice,
      shippingPrice: pending.shippingPrice,
      taxPrice: pending.taxPrice,
      donationAmount: pending.donationAmount,
      totalPrice: pending.totalPrice,
      notes: pending.notes
    });
    const savedOrder = await order.save(useSession ? { session: useSession } : {});

    if (useSession) {
      await PendingPayPalCheckout.updateOne(
        { _id: pending._id, status: 'finalizing' },
        { $set: { status: 'finalized', finalizedOrder: savedOrder._id } },
        { session: useSession }
      );
    }
    return savedOrder;
  };

  try {
    if (process.env.NODE_ENV !== 'test') {
      session = await mongoose.startSession();
      session.startTransaction();
      try {
        const savedOrder = await runFinalize(session);
        await session.commitTransaction();
        return savedOrder;
      } catch (txError: unknown) {
        const txMessage = txError instanceof Error ? txError.message : String(txError);
        const clientMismatch = txMessage.includes('ClientSession must be from the same MongoClient');
        if (session.inTransaction()) await session.abortTransaction();
        await session.endSession();
        session = null;
        if (!clientMismatch) throw txError;
        // A session bound to a different MongoClient (duplicated mongoose client in
        // the built bundle) fails every transactional op. Retry best-effort without a
        // transaction: the paypalOrderId unique index still blocks double orders.
        logger.warn('PayPal finalize transaction failed with a Mongo client/session mismatch; retrying without a transaction', {
          paypalOrderId: pending.paypalOrderId
        });
        return await runFinalize(null);
      }
    }
    return await runFinalize(null);
  } catch (error: unknown) {
    if (error && typeof error === 'object' && 'code' in error && (error as { code?: number }).code === 11000 && pending.paypalOrderId) {
      const duplicate = await Order.findOne({ paypalOrderId: pending.paypalOrderId });
      if (duplicate) {
        await PendingPayPalCheckout.updateOne(
          { _id: pending._id },
          { $set: { status: 'finalized', finalizedOrder: duplicate._id } }
        );
        return duplicate;
      }
    }
    if (session?.inTransaction()) await session.abortTransaction();
    throw error;
  } finally {
    if (session) await session.endSession();
  }
};

const sendPayPalOrderSideEffects = async (order: Awaited<ReturnType<typeof finalizePendingPayPalCheckout>>, pending: IPendingPayPalCheckout) => {
  const normalizedOrder = normalizeOrderId(order);
  if (!normalizedOrder) return;

  try {
    const { notifyNewOrder } = await import('../utils/orderNotifications');
    const fullOrder = await Order.findById(normalizedOrder._id).populate('user', 'firstName lastName email').lean();
    if (fullOrder) notifyNewOrder(fullOrder);
  } catch (error) {
    logger.error('PayPal order notification failed:', error);
  }

  try {
    const fullOrder = await Order.findById(normalizedOrder._id).lean();
    if (!fullOrder) return;
    const emailAddress = pending.guestEmail || (pending.user
      ? (await User.findById(pending.user).select('email firstName').lean())?.email
      : undefined);
    const userDoc = pending.user ? await User.findById(pending.user).select('email firstName lastName').lean() : null;
    const firstName = userDoc?.firstName || pending.shippingAddress.firstName || 'Customer';

    if (emailAddress && fullOrder.orderNumber) {
      const orderIdStr = String(fullOrder._id);
      // Lane tags let the receipt describe the cart's real delivery lanes (internal use only).
      const emailItems = await withLaneTags(fullOrder.items);
      await addEmailJob(
        'order-confirmation',
        {
          email: emailAddress,
          firstName,
          orderNumber: fullOrder.orderNumber,
          orderData: {
            orderId: orderIdStr,
            items: emailItems,
            totalPrice: fullOrder.totalPrice,
            itemsPrice: fullOrder.itemsPrice,
            shippingPrice: fullOrder.shippingPrice,
            taxPrice: fullOrder.taxPrice,
            donationAmount: fullOrder.donationAmount,
            shippingAddress: fullOrder.shippingAddress,
            paymentMethod: fullOrder.paymentMethod,
            orderStatus: fullOrder.orderStatus,
            createdAt: fullOrder.createdAt,
            isGuestCheckout: Boolean(pending.guestEmail && !pending.user)
          }
        },
        async () => {
          await sendOrderConfirmationEmail(emailAddress, firstName, fullOrder.orderNumber, {
            orderId: orderIdStr,
            items: emailItems,
            totalPrice: fullOrder.totalPrice,
            itemsPrice: fullOrder.itemsPrice,
            shippingPrice: fullOrder.shippingPrice,
            taxPrice: fullOrder.taxPrice,
            donationAmount: fullOrder.donationAmount,
            shippingAddress: fullOrder.shippingAddress,
            paymentMethod: fullOrder.paymentMethod,
            orderStatus: fullOrder.orderStatus,
            createdAt: fullOrder.createdAt,
            isGuestCheckout: Boolean(pending.guestEmail && !pending.user)
          });
        }
      );
    }

    sendAdminNewOrderEmail({
      orderNumber: fullOrder.orderNumber,
      orderId: String(fullOrder._id),
      customerFirstName: userDoc?.firstName || pending.shippingAddress.firstName || 'Guest',
      customerLastName: userDoc?.lastName || pending.shippingAddress.lastName || '',
      customerEmail: emailAddress || '',
      items: fullOrder.items.map((item) => ({ name: item.name, quantity: item.quantity, price: item.price, image: item.image })),
      totalPrice: fullOrder.totalPrice,
      itemsPrice: fullOrder.itemsPrice,
      shippingPrice: fullOrder.shippingPrice,
      taxPrice: fullOrder.taxPrice,
      donationAmount: fullOrder.donationAmount,
      paymentMethod: fullOrder.paymentMethod,
      createdAt: fullOrder.createdAt,
      shippingAddress: fullOrder.shippingAddress
    }).catch((error) => logger.error('PayPal admin notification failed:', error));
  } catch (error) {
    logger.error('PayPal confirmation email failed:', error);
  }
};

// GUEST CHECKOUT: works without authentication. The complete checkout snapshot is
// persisted before PayPal is called; capture never trusts a fresh browser cart.
export const createPayPalCheckoutOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { items, shippingAddress, billingAddress, couponCode, donationAmount = 0, notes, guestEmail, checkoutToken: requestedCheckoutToken } = req.body;
    if (!isCompleteShippingAddress(shippingAddress)) {
      return res.status(400).json({ success: false, message: 'A complete shipping address is required before starting PayPal checkout.' });
    }
    const isGuest = !req.user?._id;
    const customerEmail = isGuest ? (guestEmail || '').trim() : undefined;
    if (isGuest && !customerEmail) {
      return res.status(400).json({ success: false, message: 'Please provide an email address for PayPal order confirmation.' });
    }

    const pricing = await calculateTrustedOrderPricing(
      Array.isArray(items) ? items : [],
      typeof couponCode === 'string' ? couponCode : undefined,
      Number(donationAmount) || 0,
      undefined,
      typeof shippingAddress?.state === 'string' ? shippingAddress.state : undefined,
      typeof shippingAddress?.zipCode === 'string' ? shippingAddress.zipCode : undefined,
      typeof shippingAddress?.country === 'string' ? shippingAddress.country : undefined
    );
    if (pricing.totalPrice < 0.5) {
      return res.status(400).json({ success: false, message: 'Order total must be at least $0.50' });
    }

    const checkoutToken = isValidPayPalCheckoutToken(requestedCheckoutToken)
      ? requestedCheckoutToken
      : randomUUID();
    const pendingData = {
      checkoutToken,
      ...(req.user?._id ? { user: req.user._id } : {}),
      ...(customerEmail ? { guestEmail: customerEmail } : {}),
      items: pricing.items,
      shippingAddress,
      billingAddress: isCompleteShippingAddress(billingAddress) ? billingAddress : shippingAddress,
      couponCode: typeof couponCode === 'string' ? couponCode : undefined,
      donationAmount: pricing.donationAmount,
      itemsPrice: pricing.itemsPrice,
      shippingPrice: pricing.shippingPrice,
      taxPrice: pricing.taxPrice,
      totalPrice: pricing.totalPrice,
      currency: 'USD',
      notes: typeof notes === 'string' ? notes : undefined,
      status: 'created' as const,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000)
    };

    let pending: IPendingPayPalCheckout | null = await PendingPayPalCheckout.findOneAndUpdate(
      { checkoutToken },
      { $setOnInsert: pendingData },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!pending) throw new Error('Unable to create PayPal checkout snapshot.');

    if (pending.paypalOrderId && pending.status !== 'failed') {
      return res.status(200).json({
        success: true,
        data: {
          paypalOrderId: pending.paypalOrderId,
          checkoutToken,
          status: pending.status,
          amount: pending.totalPrice,
          currency: pending.currency
        }
      });
    }

    if (pending.status === 'failed' && !pending.paypalOrderId) {
      await PendingPayPalCheckout.updateOne(
        { _id: pending._id, status: 'failed', paypalOrderId: { $exists: false } },
        { $set: { status: 'created', expiresAt: new Date(Date.now() + 30 * 60 * 1000) } }
      );
      pending = await PendingPayPalCheckout.findById(pending._id);
      if (!pending) throw new Error('Unable to reopen PayPal checkout snapshot.');
    }

    const staleCreatingAt = new Date(Date.now() - 2 * 60 * 1000);
    const claim = await PendingPayPalCheckout.findOneAndUpdate(
      {
        _id: pending._id,
        paypalOrderId: { $exists: false },
        $or: [
          { status: 'created' },
          { status: 'creating', createStartedAt: { $lt: staleCreatingAt } },
          { status: 'creating', createStartedAt: { $exists: false } }
        ]
      },
      {
        $set: {
          status: 'creating',
          createStartedAt: new Date(),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000)
        }
      },
      { new: true }
    );

    if (!claim) {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const latest = await PendingPayPalCheckout.findById(pending._id);
        if (latest?.paypalOrderId) {
          return res.status(200).json({
            success: true,
            data: {
              paypalOrderId: latest.paypalOrderId,
              checkoutToken,
              status: latest.status,
              amount: latest.totalPrice,
              currency: latest.currency
            }
          });
        }
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
      return res.status(409).json({ success: false, message: 'PayPal checkout is being initialized. Please try again shortly.' });
    }

    try {
      const paypalOrder = await createPayPalOrder(claim.totalPrice, 'USD', claim.checkoutToken);
      await PendingPayPalCheckout.updateOne(
        { _id: claim._id, status: 'creating', paypalOrderId: { $exists: false } },
        { $set: { paypalOrderId: paypalOrder.id, status: 'created' } }
      );
      return res.status(200).json({
        success: true,
        data: {
          paypalOrderId: paypalOrder.id,
          checkoutToken: claim.checkoutToken,
          status: paypalOrder.status,
          amount: claim.totalPrice,
          currency: 'USD'
        }
      });
    } catch (error) {
      await PendingPayPalCheckout.updateOne(
        { _id: claim._id, status: 'creating', paypalOrderId: { $exists: false } },
        { $set: { status: 'failed' } }
      );
      throw error;
    }
  } catch (error: unknown) {
    if (error instanceof DeliveryAreaError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    logger.error('PayPal order creation error:', error);
    const message = error instanceof Error ? error.message : 'Failed to create PayPal order';
    return res.status(502).json({ success: false, message });
  }
};

export const capturePayPalCheckoutOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { paypalOrderId, checkoutToken: suppliedCheckoutToken } = req.body;
    if (!paypalOrderId || !suppliedCheckoutToken) {
      return res.status(400).json({ success: false, message: 'PayPal order ID and checkout token are required' });
    }

    // Bind and validate the persisted checkout before calling PayPal capture.
    const preCapturePayPalOrder = await getPayPalOrder(paypalOrderId);
    const checkoutToken = getPayPalCheckoutToken(preCapturePayPalOrder);
    if (!checkoutToken || suppliedCheckoutToken !== checkoutToken) {
      return res.status(400).json({ success: false, message: 'PayPal checkout token does not match the payment.' });
    }

    const pending = await PendingPayPalCheckout.findOne({ checkoutToken, paypalOrderId });
    if (!pending) {
      const historicalOrder = await Order.findOne({ paypalOrderId, paypalCheckoutToken: checkoutToken });
      if (historicalOrder) {
        return res.status(200).json({
          success: true,
          message: 'PayPal payment was already finalized',
          data: { paypalOrderId, paymentStatus: 'paid', amount: historicalOrder.totalPrice, currency: 'USD', order: normalizeOrderId(historicalOrder) }
        });
      }
      return res.status(400).json({ success: false, message: 'PayPal checkout snapshot not found or does not match this payment.' });
    }

    if (pending.user && String(pending.user) !== String(req.user?._id || '')) {
      return res.status(403).json({ success: false, message: 'This PayPal checkout belongs to a different account.' });
    }
    if (pending.expiresAt.getTime() < Date.now() && ['created', 'creating', 'failed'].includes(pending.status)) {
      return res.status(400).json({ success: false, message: 'This PayPal checkout has expired. Please start checkout again.' });
    }

    const alreadyFinalized = await Order.findOne({ paypalOrderId, paypalCheckoutToken: checkoutToken });
    if (alreadyFinalized) {
      await PendingPayPalCheckout.updateOne(
        { _id: pending._id },
        { $set: { status: 'finalized', finalizedOrder: alreadyFinalized._id } }
      );
      return res.status(200).json({
        success: true,
        message: 'PayPal payment was already finalized',
        data: { paypalOrderId, paymentStatus: 'paid', amount: alreadyFinalized.totalPrice, currency: pending.currency, order: normalizeOrderId(alreadyFinalized) }
      });
    }

    // Oct 22: pre-capture the PayPal order is APPROVED and has NO capture yet,
    // so getPayPalCapturedAmount returns null and this guard rejected every
    // checkout. Compare the order's REQUESTED amount instead; the real
    // captured amount is verified after capture below (declined captures
    // still cannot finalize — the Oct 20 protection is unchanged).
    const preCaptureAmount = getPayPalRequestedAmount(preCapturePayPalOrder);
    const preCaptureCurrency = getPayPalRequestedCurrency(preCapturePayPalOrder);
    if (!payPalCurrenciesMatch(pending.currency, preCaptureCurrency) || preCaptureAmount === null || Math.abs(preCaptureAmount - pending.totalPrice) > 0.01) {
      return res.status(400).json({ success: false, message: 'PayPal payment amount or currency does not match this checkout.' });
    }

    let paypalOrder = preCapturePayPalOrder;
    if (paypalOrder.status === 'APPROVED') {
      try {
        paypalOrder = await capturePayPalOrder(paypalOrderId);
      } catch (captureError) {
        // A concurrent retry may have captured it. Re-read PayPal before failing.
        paypalOrder = await getPayPalOrder(paypalOrderId);
        if (paypalOrder.status !== 'COMPLETED') throw captureError;
      }
    }

    // Capture defaults to a minimal { id, status } body. Re-read the order when
    // currency/amount are missing so a real card capture is not rejected as "unknown".
    if (paypalOrder.status === 'COMPLETED' && !hasPayPalSettlement(paypalOrder)) {
      paypalOrder = await getPayPalOrder(paypalOrderId);
    }

    let capturedAmount = getPayPalCapturedAmount(paypalOrder);
    let paypalCurrency = getPayPalCurrency(paypalOrder);
    if (paypalOrder.status === 'COMPLETED' && !hasPayPalSettlement(paypalOrder)) {
      paypalCurrency = preCaptureCurrency;
      capturedAmount = preCaptureAmount;
    }
    if (paypalOrder.status !== 'COMPLETED') {
      return res.status(400).json({ success: false, message: `PayPal payment was not completed. Status: ${paypalOrder.status}` });
    }
    if (!payPalCurrenciesMatch(pending.currency, paypalCurrency)) {
      return res.status(400).json({ success: false, message: `PayPal payment currency mismatch. Expected ${pending.currency}, received ${paypalCurrency ?? 'unknown'}` });
    }
    if (capturedAmount === null || Math.abs(capturedAmount - pending.totalPrice) > 0.01) {
      return res.status(400).json({ success: false, message: `PayPal payment amount mismatch. Expected: $${pending.totalPrice.toFixed(2)}, received: $${capturedAmount ?? 'unknown'}` });
    }

    if (pending.status === 'finalized' && pending.finalizedOrder) {
      const finalized = await Order.findById(pending.finalizedOrder);
      if (finalized) {
        return res.status(200).json({
          success: true,
          message: 'PayPal payment was already finalized',
          data: { paypalOrderId, paymentStatus: 'paid', amount: capturedAmount, currency: pending.currency, order: normalizeOrderId(finalized) }
        });
      }
    }

    await PendingPayPalCheckout.updateOne(
      { _id: pending._id, status: { $in: ['created', 'captured'] } },
      { $set: { status: 'captured', capturedAt: pending.capturedAt || new Date() } }
    );
    const claim = await PendingPayPalCheckout.findOneAndUpdate(
      { _id: pending._id, status: 'captured' },
      { $set: { status: 'finalizing', capturedAt: pending.capturedAt || new Date() } },
      { new: true }
    );
    if (!claim) {
      const latest = await PendingPayPalCheckout.findById(pending._id);
      if (latest?.status === 'finalized' && latest.finalizedOrder) {
        const finalized = await Order.findById(latest.finalizedOrder);
        if (finalized) {
          return res.status(200).json({
            success: true,
            message: 'PayPal payment was already finalized',
            data: { paypalOrderId, paymentStatus: 'paid', amount: capturedAmount, currency: pending.currency, order: normalizeOrderId(finalized) }
          });
        }
      }
      return res.status(409).json({ success: false, message: 'PayPal order finalization is already in progress. Please retry shortly.' });
    }

    let finalizedOrder: Awaited<ReturnType<typeof finalizePendingPayPalCheckout>>;
    try {
      finalizedOrder = await finalizePendingPayPalCheckout(claim);
    } catch (error) {
      await PendingPayPalCheckout.updateOne(
        { _id: claim._id, status: 'finalizing' },
        { $set: { status: 'captured' } }
      );
      throw error;
    }

    await sendPayPalOrderSideEffects(finalizedOrder, claim);

    if (claim.user && claim.shippingAddress) {
      try {
        await rememberShippingAddress(String(claim.user), {
          street: claim.shippingAddress.street,
          city: claim.shippingAddress.city,
          state: claim.shippingAddress.state,
          zipCode: claim.shippingAddress.zipCode,
          country: claim.shippingAddress.country,
        });
      } catch (saveAddressError) {
        logger.warn('Could not remember shipping address after PayPal order', {
          userId: String(claim.user),
          error: saveAddressError instanceof Error ? saveAddressError.message : String(saveAddressError),
        });
      }
    }

    return res.status(200).json({
      success: true,
      message: 'PayPal payment captured and order finalized successfully',
      data: { paypalOrderId, paymentStatus: 'paid', amount: capturedAmount, currency: pending.currency, order: normalizeOrderId(finalizedOrder) }
    });
  } catch (error: unknown) {
    logger.error('PayPal capture error:', error);
    const message = error instanceof Error ? error.message : 'Failed to capture PayPal payment';
    return res.status(502).json({ success: false, message });
  }
};

export const createOrderPaymentIntent = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { totalPrice, paymentMethod, saveForReuse, savedPaymentMethodId } = req.body;

    if (!totalPrice || totalPrice < 0.5) {
      return res.status(400).json({ success: false, message: 'Order total must be at least $0.50' });
    }

    const validMethods = ['credit_card', 'paypal', 'apple_pay', 'google_pay'];
    if (!validMethods.includes(paymentMethod)) {
      return res.status(400).json({ success: false, message: 'Invalid payment method. Use credit_card, paypal, apple_pay, or google_pay' });
    }

    if (!stripe) {
      return res.status(500).json({ success: false, message: 'Card payments are not available that way. Please pay with PayPal, Apple Pay, Google Pay, or cash on delivery.' });
    }

    const amountInCents = Math.round(totalPrice * 100);
    const shouldSaveForReuse = Boolean(req.user?._id) && saveForReuse !== false && !savedPaymentMethodId;

    try {
      const intentParams: Stripe.PaymentIntentCreateParams = {
        amount: amountInCents,
        currency: 'usd',
        payment_method_types: paymentMethod === 'credit_card' ? ['card'] : paymentMethod === 'apple_pay' ? ['card', 'apple_pay'] : paymentMethod === 'google_pay' ? ['card', 'google_pay'] : ['card'],
        metadata: {
          order: 'true',
          userId: String(req.user?._id || 'guest'),
          userEmail: req.user?.email || '',
          userName: req.user ? `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() : 'Guest',
          saveForReuse: shouldSaveForReuse ? 'true' : 'false',
        }
      };

      if (req.user?._id) {
        intentParams.customer = await getOrCreateStripeCustomer(req.user);
      }

      if (shouldSaveForReuse) {
        intentParams.setup_future_usage = 'on_session';
      }

      if (savedPaymentMethodId) {
        if (!req.user?._id) {
          return res.status(401).json({ success: false, message: 'Sign in to use a saved card.' });
        }
        const saved = await PaymentMethod.findOne({
          _id: String(savedPaymentMethodId),
          user: req.user._id,
        });
        if (!saved?.stripePaymentMethodId) {
          return res.status(400).json({ success: false, message: 'Saved card was not found. Add a card again at checkout.' });
        }
        intentParams.payment_method = saved.stripePaymentMethodId;
        intentParams.payment_method_types = ['card'];
      }

      const paymentIntent = await stripe.paymentIntents.create(intentParams);

      res.status(200).json({ success: true, data: { clientSecret: paymentIntent.client_secret, paymentIntentId: paymentIntent.id } });
    } catch (stripeError: unknown) {
      logger.error('Stripe error:', stripeError);
      const errorMessage = stripeError instanceof Error ? stripeError.message : 'Unknown error';
      return res.status(500).json({ success: false, message: 'Payment processing error: ' + errorMessage });
    }
  } catch (error: unknown) {
    logger.error('Payment intent error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to create payment intent';
    res.status(500).json({ success: false, message: errorMessage });
  }
};

export const confirmOrderPayment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { paymentIntentId } = req.body;
    if (!paymentIntentId) return res.status(400).json({ success: false, message: 'Payment Intent ID is required' });
    if (!stripe) return res.status(500).json({ success: false, message: 'Payment processing not configured.' });

    try {
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
      if (paymentIntent.status === 'succeeded') {
        return res.status(200).json({ success: true, message: 'Payment confirmed successfully', data: { paymentStatus: 'paid', paymentIntentId: paymentIntent.id, amount: paymentIntent.amount / 100 } });
      } else {
        return res.status(400).json({ success: false, message: 'Payment not completed', data: { paymentStatus: paymentIntent.status } });
      }
    } catch (stripeError: unknown) {
      logger.error('Stripe verification error:', stripeError);
      const errorMessage = stripeError instanceof Error ? stripeError.message : 'Unknown error';
      return res.status(500).json({ success: false, message: 'Payment verification failed: ' + errorMessage });
    }
  } catch (error: unknown) {
    logger.error('Payment confirmation error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Failed to confirm payment';
    res.status(500).json({ success: false, message: errorMessage });
  }
};
