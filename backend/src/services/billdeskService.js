'use strict';

const crypto = require('crypto');
const axios = require('axios');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Addon = require('../models/Addon');
const User = require('../models/User');
const { CUSTOM_CAKE_SKU, resolveOrderItemSku } = require('./skuService');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const getBilldeskConfig = () => {
  const webhookUrl = process.env.BILLDESK_WEBHOOK_URL;
  const webhookSecret = process.env.BILLDESK_WEBHOOK_SECRET;

  if (!webhookUrl || !webhookSecret) {
    console.warn('⚠️ OllaiBooks webhook env missing (BILLDESK_WEBHOOK_URL / BILLDESK_WEBHOOK_SECRET); skipping sync');
    return null;
  }

  return {
    webhookUrl: webhookUrl.replace(/\/$/, ''),
    webhookSecret,
  };
};

const postSignedWebhook = async (url, payload, webhookSecret, maxAttempts = 3) => {
  const body = JSON.stringify(payload);
  const signature = crypto
    .createHmac('sha256', webhookSecret)
    .update(body)
    .digest('hex');

  const headers = {
    'Content-Type': 'application/json',
    'x-billpilot-signature': `sha256=${signature}`,
  };

  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await axios.post(url, body, {
        headers,
        timeout: 60000,
      });
    } catch (err) {
      lastErr = err;
      const status = err.response?.status;
      const retryable = !status || status >= 500 || status === 429;
      if (!retryable || attempt === maxAttempts) {
        throw err;
      }
      console.warn(`⚠️ OllaiBooks webhook attempt ${attempt} failed (${status || err.message}), retrying...`);
      await sleep(attempt * 2000);
    }
  }
  throw lastErr;
};

const resolveItemVariant = (item) => {
  if (typeof item?.variant === 'string' && item.variant.trim()) {
    return item.variant.trim();
  }
  const weight = item?.weight || item?.selectedWeight || item?.customWeight || item?.customDetails?.weight;
  const flavor = item?.selectedFlavor || item?.customFlavor;
  return [weight, flavor]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean)
    .join(' - ');
};

const buildBilldeskItems = async (order) => {
  const items = Array.isArray(order?.items) ? order.items : [];
  if (items.length === 0) return [];

  const missingProductIds = new Set();
  const missingAddonIds = new Set();

  for (const item of items) {
    if (!item.isCustomCake && !item.sku && item.productId && /^[0-9a-fA-F]{24}$/.test(String(item.productId))) {
      missingProductIds.add(String(item.productId));
    }
    for (const addon of item.addons || []) {
      if (!addon.sku && addon.addonId && /^[0-9a-fA-F]{24}$/.test(String(addon.addonId))) {
        missingAddonIds.add(String(addon.addonId));
      }
    }
  }

  const [products, addons] = await Promise.all([
    missingProductIds.size > 0
      ? Product.find({ _id: { $in: Array.from(missingProductIds) } }).lean()
      : [],
    missingAddonIds.size > 0
      ? Addon.find({ _id: { $in: Array.from(missingAddonIds) } }).lean()
      : [],
  ]);

  const productMap = new Map(products.map((p) => [String(p._id), p]));
  const addonMap = new Map(addons.map((a) => [String(a._id), a]));

  const lineItems = [];

  for (const item of items) {
    const qty = Math.max(1, Math.round(Number(item.qty || item.quantity || 1)));
    const unitPrice = Number(item.unitPrice ?? item.price ?? 0);

    if (item.isCustomCake) {
      const note = [item.cakeMessage, item.notes, item.customDetails?.notes]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean)
        .join(' | ');

      lineItems.push({
        sku: CUSTOM_CAKE_SKU,
        name: item.name || item.title || 'Custom Cake',
        variant: resolveItemVariant(item),
        quantity: qty,
        unitPrice,
        note,
      });
    } else {
      const product = item.productId ? productMap.get(String(item.productId)) : null;
      const sku = item.sku || resolveOrderItemSku(product, {
        selectedWeight: item.selectedWeight || item.customWeight,
        selectedFlavor: item.selectedFlavor || item.customFlavor,
        isCustomCake: false,
      });
      lineItems.push({
        sku,
        name: item.name || item.title || sku,
        variant: resolveItemVariant(item),
        quantity: qty,
        unitPrice,
      });
    }

    for (const addon of item.addons || []) {
      const addonDoc = addon.addonId ? addonMap.get(String(addon.addonId)) : null;
      const addonSku = addon.sku || addonDoc?.sku || 'ADDON';
      const addonQty = Math.max(1, Math.round(Number(addon.qty || 1))) * qty;
      lineItems.push({
        sku: addonSku,
        name: addon.name || addonDoc?.name || 'Add-on',
        quantity: addonQty,
        unitPrice: Number(addon.price ?? addonDoc?.price ?? 0),
      });
    }
  }

  return lineItems;
};

const buildBilldeskPayload = async (order) => {
  const items = await buildBilldeskItems(order);

  let customerEmail = order.userId?.email || undefined;
  if (!customerEmail && order.userId && /^[0-9a-fA-F]{24}$/.test(String(order.userId))) {
    const userDoc = await User.findById(order.userId).select('email').lean().catch(() => null);
    customerEmail = userDoc?.email || undefined;
  }

  const addressParts = [
    order.address?.houseNo,
    order.address?.street,
    order.address?.landmark,
  ]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);

  const itemCouponCode = (order.items || []).map((i) => i.couponCode).find(Boolean);

  const customer = {
    name: order.address?.fullName || 'Customer',
    phone: order.address?.phone || '',
    address: addressParts.join(', ') || 'Coimbatore',
    city: order.address?.city || 'Coimbatore',
    state: order.address?.state || 'Tamil Nadu',
    pincode: order.address?.pincode || '',
  };
  if (customerEmail) customer.email = customerEmail;

  return {
    eventId: `order-${order.orderNumber || order._id}-paid`,
    externalOrderId: String(order.orderNumber || order._id),
    orderNumber: order.orderNumber,
    orderDate: order.createdAt,
    deliveryDate: order.deliveryDate,
    deliverySlot: order.deliverySlot || '',
    currency: 'INR',
    orderStatus: order.orderStatus || 'confirmed',
    paymentStatus: order.paymentStatus || 'paid',
    paymentMethod: order.paymentMethod || 'ONLINE',
    gst: order.gst || 'Inclusive on product price',
    subtotal: Number(order.subtotal || 0),
    discount: Number(order.discount || 0),
    couponCode: order.couponCode || itemCouponCode || '',
    shipping: Number(order.deliveryCharge || 0),
    convenienceFee: Number(order.convenienceFee || 0),
    total: Number(order.total || 0),
    notes: [order.cakeMessage, order.notes]
      .map((part) => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean)
      .join(' | '),
    customer,
    items,
  };
};

const sendOrderToBillDesk = async (order, { force = false } = {}) => {
  const config = getBilldeskConfig();
  if (!config) {
    return { skipped: true, reason: 'missing_env' };
  }

  if (!order?._id) {
    return { skipped: true, reason: 'missing_order' };
  }

  if (!force && order.billdeskSync?.synced) {
    return { skipped: true, reason: 'already_synced' };
  }

  const now = new Date();

  try {
    const payload = await buildBilldeskPayload(order);
    if (!payload.items.length) {
      throw new Error('No billable SKU items found for order');
    }

    console.log(`📤 Sending order ${payload.externalOrderId} to OllaiBooks webhook...`);
    const response = await postSignedWebhook(config.webhookUrl, payload, config.webhookSecret);

    await Order.findByIdAndUpdate(order._id, {
      $set: {
        billdeskSync: {
          synced: true,
          syncedAt: new Date(),
          lastAttemptAt: now,
          statusCode: response.status,
          lastError: null,
        },
      },
    });

    console.log(`✅ Order ${payload.externalOrderId} synced to OllaiBooks (${response.status})`);
    return { synced: true, statusCode: response.status, payload };
  } catch (err) {
    const statusCode = err.response?.status || null;
    const responseMsg = err.response?.data ? JSON.stringify(err.response.data) : err.message;
    console.error(`❌ OllaiBooks webhook failed for order ${order.orderNumber || order._id}:`, responseMsg);

    await Order.findByIdAndUpdate(order._id, {
      $set: {
        billdeskSync: {
          synced: false,
          lastAttemptAt: now,
          statusCode,
          lastError: String(responseMsg).slice(0, 500),
        },
      },
    }).catch(() => {});

    return { synced: false, statusCode, error: responseMsg };
  }
};

const syncOrderStatusToBillDesk = async (order) => {
  const config = getBilldeskConfig();
  if (!config) {
    return { skipped: true, reason: 'missing_env' };
  }

  if (!order?._id) {
    return { skipped: true, reason: 'missing_order' };
  }

  if (!order.billdeskSync?.synced) {
    return { skipped: true, reason: 'not_synced' };
  }

  const externalOrderId = String(order.orderNumber || order._id);
  const statusPayload = {
    eventId: `status-${externalOrderId}-${order.orderStatus}-${Date.now()}`,
    eventType: 'order.status_updated',
    externalOrderId,
    orderNumber: order.orderNumber,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    kitchenStatus: order.kitchenStatus,
  };

  try {
    const response = await postSignedWebhook(
      `${config.webhookUrl}/status`,
      statusPayload,
      config.webhookSecret
    );

    console.log(`✅ Order ${externalOrderId} status (${order.orderStatus}) synced to OllaiBooks (${response.status})`);
    return { synced: true, statusCode: response.status, payload: statusPayload };
  } catch (err) {
    const statusCode = err.response?.status || null;
    const responseMsg = err.response?.data ? JSON.stringify(err.response.data) : err.message;
    console.error(`❌ OllaiBooks status webhook failed for order ${externalOrderId}:`, responseMsg);
    return { synced: false, statusCode, error: responseMsg };
  }
};

module.exports = {
  buildBilldeskItems,
  buildBilldeskPayload,
  sendOrderToBillDesk,
  syncOrderStatusToBillDesk,
};
