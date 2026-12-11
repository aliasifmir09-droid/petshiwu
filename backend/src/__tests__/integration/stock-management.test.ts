import request from 'supertest';
import mongoose from 'mongoose';
import { connectDatabase } from '../../utils/database';
import app from '../helpers/testApp';
import { getAdminToken, createTestUser } from '../helpers/testHelpers';
import { nycOrderPayload } from '../helpers/nycOrderPayload';
import Product from '../../models/Product';
import Order from '../../models/Order';
import User from '../../models/User';
import Category from '../../models/Category';

describe('Stock Management', () => {
  let adminToken: string;
  let userToken: string;
  let testUserId: string;
  let testCategoryId: string;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    await connectDatabase();
    
    adminToken = await getAdminToken(app);
    const user = await createTestUser(app);
    userToken = user.token;
    testUserId = (user.user._id as mongoose.Types.ObjectId).toString();

    // Create test category
    const category = await Category.create({
      name: `Test Category ${Date.now()}`,
      slug: `test-category-${Date.now()}`,
      petType: 'dog',
      level: 1,
      position: 1,
      isActive: true
    });
    testCategoryId = (category._id as mongoose.Types.ObjectId).toString();
  });

  afterAll(async () => {
    if (testCategoryId) await Category.findByIdAndDelete(testCategoryId);
    if (testUserId) await User.findByIdAndDelete(testUserId);
    await mongoose.connection.close();
  });

  describe('Stock Restoration on Order Cancellation', () => {
    it('should restore stock when order is cancelled', async () => {
      // Create product with initial stock
      const product = await Product.create({
        name: `Stock Test Product ${Date.now()}`,
        slug: `stock-test-${Date.now()}`,
        description: 'Stock test',
        brand: 'Test',
        basePrice: 10,
        petType: 'dog',
        category: testCategoryId,
        isActive: true,
        inStock: true,
        totalStock: 10,
        variants: []
      });

      const productId = (product._id as mongoose.Types.ObjectId).toString();
      const initialStock = product.totalStock;

      // Create order
      const orderPayload = await nycOrderPayload(
        [{
          product: productId,
          quantity: 3,
          name: 'Stock Test Product',
          image: 'test.jpg',
        }],
        {
          shippingAddress: {
            firstName: 'Test',
            lastName: 'User',
          },
        }
      );
      const orderResponse = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${userToken}`)
        .send(orderPayload);

      expect(orderResponse.status).toBe(201);
      const orderIdRaw = orderResponse.body.data?._id;
      if (!orderIdRaw) {
        throw new Error('Order ID not found in response');
      }
      // Properly extract orderId as string
      let orderId: string;
      if (typeof orderIdRaw === 'string') {
        orderId = orderIdRaw;
      } else if (orderIdRaw instanceof mongoose.Types.ObjectId) {
        orderId = orderIdRaw.toString();
      } else if (orderIdRaw && typeof orderIdRaw === 'object') {
        // Handle ObjectId-like objects with buffer property (from JSON serialization)
        if ('buffer' in orderIdRaw && orderIdRaw.buffer) {
          try {
            const bufferData = orderIdRaw.buffer;
            let buffer: Buffer;
            
            if (Buffer.isBuffer(bufferData)) {
              buffer = bufferData;
            } else if (typeof bufferData === 'object') {
              // Convert object with numeric keys to array, then to Buffer
              const bufferValues = Object.keys(bufferData)
                .filter(k => /^\d+$/.test(k))
                .sort((a, b) => parseInt(a) - parseInt(b))
                .map(k => bufferData[k])
                .filter(v => typeof v === 'number' && v >= 0 && v <= 255);
              
              if (bufferValues.length === 12) {
                buffer = Buffer.from(bufferValues);
              } else {
                throw new Error('Invalid buffer length');
              }
            } else {
              throw new Error('Invalid buffer format');
            }
            
            const objId = new mongoose.Types.ObjectId(buffer);
            orderId = objId.toString();
          } catch (e) {
            // Fall through to other methods
            if ('_id' in orderIdRaw) {
              orderId = String(orderIdRaw._id);
            } else {
              // Try to create ObjectId from the object
              try {
                const objId = new mongoose.Types.ObjectId(orderIdRaw);
                orderId = objId.toString();
              } catch {
                throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
              }
            }
          }
        } else if ('_id' in orderIdRaw) {
          orderId = String(orderIdRaw._id);
        } else {
          // Try to create ObjectId from the object
          try {
            const objId = new mongoose.Types.ObjectId(orderIdRaw);
            orderId = objId.toString();
          } catch {
            throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
          }
        }
      } else {
        throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
      }

      // Verify stock was reduced
      const afterOrderProduct = await Product.findById(productId);
      expect(afterOrderProduct?.totalStock).toBe(initialStock - 3);

      // Cancel order
      const cancelResponse = await request(app)
        .put(`/api/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ reason: 'Changed mind' });

      if (cancelResponse.status !== 200) {
        console.error('Cancel failed:', cancelResponse.status, cancelResponse.body);
      }
      expect(cancelResponse.status).toBe(200);

      // Verify stock was restored
      const afterCancelProduct = await Product.findById(productId);
      expect(afterCancelProduct?.totalStock).toBe(initialStock);

      // Cleanup
      await Product.findByIdAndDelete(productId);
      await Order.findByIdAndDelete(orderId);
    });

    it('should not restore stock if cancellation window expired', async () => {
      const product = await Product.create({
        name: `Expired Cancel Test ${Date.now()}`,
        slug: `expired-cancel-${Date.now()}`,
        description: 'Test',
        brand: 'Test',
        basePrice: 10,
        petType: 'dog',
        category: testCategoryId,
        isActive: true,
        inStock: true,
        totalStock: 10,
        variants: []
      });

      const productId = (product._id as mongoose.Types.ObjectId).toString();

      // Create order
      const orderPayload = await nycOrderPayload(
        [{
          product: productId,
          quantity: 2,
          name: 'Expired Cancel Test',
          image: 'test.jpg',
        }],
        {
          shippingAddress: {
            firstName: 'Test',
            lastName: 'User',
          },
        }
      );
      const orderResponse = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${userToken}`)
        .send(orderPayload);

      expect(orderResponse.status).toBe(201);
      const orderIdRaw = orderResponse.body.data?._id;
      if (!orderIdRaw) {
        throw new Error('Order ID not found in response');
      }
      // Properly extract orderId as string
      let orderId: string;
      if (typeof orderIdRaw === 'string') {
        orderId = orderIdRaw;
      } else if (orderIdRaw instanceof mongoose.Types.ObjectId) {
        orderId = orderIdRaw.toString();
      } else if (orderIdRaw && typeof orderIdRaw === 'object') {
        // Handle ObjectId-like objects with buffer property (from JSON serialization)
        if ('buffer' in orderIdRaw && orderIdRaw.buffer) {
          try {
            const bufferData = orderIdRaw.buffer;
            let buffer: Buffer;
            
            if (Buffer.isBuffer(bufferData)) {
              buffer = bufferData;
            } else if (typeof bufferData === 'object') {
              // Convert object with numeric keys to array, then to Buffer
              const bufferValues = Object.keys(bufferData)
                .filter(k => /^\d+$/.test(k))
                .sort((a, b) => parseInt(a) - parseInt(b))
                .map(k => bufferData[k])
                .filter(v => typeof v === 'number' && v >= 0 && v <= 255);
              
              if (bufferValues.length === 12) {
                buffer = Buffer.from(bufferValues);
              } else {
                throw new Error('Invalid buffer length');
              }
            } else {
              throw new Error('Invalid buffer format');
            }
            
            const objId = new mongoose.Types.ObjectId(buffer);
            orderId = objId.toString();
          } catch (e) {
            // Try to create ObjectId from the object
            try {
              const objId = new mongoose.Types.ObjectId(orderIdRaw);
              orderId = objId.toString();
            } catch {
              throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
            }
          }
        } else {
          // Try to create ObjectId from the object
          try {
            const objId = new mongoose.Types.ObjectId(orderIdRaw);
            orderId = objId.toString();
          } catch {
            throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
          }
        }
      } else {
        throw new Error(`Invalid order ID format: ${JSON.stringify(orderIdRaw)}`);
      }

      // Manually set order creation time to 25 hours ago
      // Use direct MongoDB update to bypass Mongoose timestamp handling
      const oldCreatedAt = new Date(Date.now() - 25 * 60 * 60 * 1000);
      if (!mongoose.connection.db) {
        throw new Error('MongoDB connection not established');
      }
      await mongoose.connection.db.collection('orders').updateOne(
        { _id: new mongoose.Types.ObjectId(orderId) },
        { $set: { createdAt: oldCreatedAt } }
      );

      // Verify the update was applied by refetching
      const updatedOrder = await Order.findById(orderId).lean();
      if (!updatedOrder) {
        throw new Error('Order not found after update');
      }
      const updatedCreatedAt = new Date(updatedOrder.createdAt);
      const hoursSinceOrder = (Date.now() - updatedCreatedAt.getTime()) / (1000 * 60 * 60);
      
      // Debug: log the values if test fails
      if (hoursSinceOrder <= 24) {
        console.error('Timestamp update failed:', {
          oldCreatedAt: oldCreatedAt.toISOString(),
          updatedCreatedAt: updatedCreatedAt.toISOString(),
          hoursSinceOrder,
          now: new Date().toISOString()
        });
      }
      expect(hoursSinceOrder).toBeGreaterThan(24);

      // Try to cancel (should fail)
      const cancelResponse = await request(app)
        .put(`/api/orders/${orderId}/cancel`)
        .set('Authorization', `Bearer ${userToken}`)
        .send({ reason: 'Too late' });

      expect(cancelResponse.status).toBe(400);
      expect(cancelResponse.body.message).toContain('Cancellation window');

      // Stock should remain reduced
      const productAfter = await Product.findById(productId);
      expect(productAfter?.totalStock).toBe(8);

      // Cleanup
      await Product.findByIdAndDelete(productId);
      await Order.findByIdAndDelete(orderId);
    });
  });

  describe('Concurrent Stock Updates', () => {
    it('should handle multiple simultaneous stock updates correctly', async () => {
      const product = await Product.create({
        name: `Concurrent Test ${Date.now()}`,
        slug: `concurrent-${Date.now()}`,
        description: 'Test',
        brand: 'Test',
        basePrice: 10,
        petType: 'dog',
        category: testCategoryId,
        isActive: true,
        inStock: true,
        totalStock: 10,
        variants: []
      });

      const productId = (product._id as mongoose.Types.ObjectId).toString();

      const concurrentPayload = await nycOrderPayload(
        [{
          product: productId,
          quantity: 2,
          name: 'Concurrent Test',
          image: 'test.jpg',
        }],
        {
          shippingAddress: {
            firstName: 'Test',
            lastName: 'User',
          },
        }
      );

      // Create multiple orders simultaneously
      const orders = Array(3).fill(null).map(() =>
        request(app)
          .post('/api/orders')
          .set('Authorization', `Bearer ${userToken}`)
          .send(concurrentPayload)
      );

      const responses = await Promise.all(orders);
      const successfulOrders = responses.filter(r => r.status === 201);
      const failedOrders = responses.filter(r => r.status !== 201);

      // All three can succeed (10 stock, 2 each). Failures are ok if a race loses.
      expect(successfulOrders.length).toBeGreaterThan(0);
      expect(successfulOrders.length + failedOrders.length).toBe(3);

      // Verify final stock is correct
      const finalProduct = await Product.findById(productId);
      const expectedStock = 10 - (successfulOrders.length * 2);
      expect(finalProduct?.totalStock).toBe(expectedStock);

      // Cleanup
      await Product.findByIdAndDelete(productId);
      const orderIds = successfulOrders.map(r => {
        const id = r.body.data?._id;
        if (!id) return null;
        
        // Properly extract ID as string
        let idStr: string;
        if (typeof id === 'string') {
          idStr = id;
        } else if (id instanceof mongoose.Types.ObjectId) {
          idStr = id.toString();
        } else {
          const str = String(id);
          if (mongoose.Types.ObjectId.isValid(str) && str.length === 24) {
            idStr = str;
          } else {
            return null; // Skip invalid IDs
          }
        }
        
        return mongoose.Types.ObjectId.isValid(idStr) ? new mongoose.Types.ObjectId(idStr) : null;
      }).filter((id): id is mongoose.Types.ObjectId => id !== null);
      if (orderIds.length > 0) {
        await Order.deleteMany({ _id: { $in: orderIds } });
      }
    });
  });

});

