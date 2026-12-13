'use strict';

const crypto = require('crypto');
const axios = require('axios');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Addon = require('../models/Addon');
const { CUSTOM_CAKE_SKU, resolveOrderItemSku } = require('./skuService');

const aggregateBySku = (rawItems) => {
  const map = new Map();
  for (const entry of rawItems) {
    if (!entry?.sku || !entry.quantity || entry.quantity <= 0) continue;
    map.set(entry.sku, (map.get(entry.sku) || 0) + entry.quantity);
  }
  return Array.from(map.entries()).map(([sku, quantity]) => ({ sku, quantity }));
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
    const qty = Math.max(1, Math.round(Number(item.qty || 1)));

    if (item.isCustomCake) {
      const rupeeUnits = Math.max(1, Math.round(Number(item.price || 0)) * qty);
      lineItems.push({ sku: CUSTOM_CAKE_SKU, quantity: rupeeUnits });
    } else {
      const product = item.productId ? productMap.get(String(item.productId)) : null;
      const sku = item.sku || resolveOrderItemSku(product, {
        selectedWeight: item.selectedWeight || item.customWeight,
        selectedFlavor: item.selectedFlavor || item.customFlavor,
        isCustomCake: false,
      });
      lineItems.push({ sku, quantity: qty });
    }

    for (const addon of item.addons || []) {
      const addonDoc = addon.addonId ? addonMap.get(String(addon.addonId)) : null;
      const addonSku = addon.sku || addonDoc?.sku;
      if (addonSku) {
        const addonQty = Math.max(1, Math.round(Number(addon.qty || 1))) * qty;
        lineItems.push({ sku: addonSku, quantity: addonQty });
      }
    }
  }

  return aggregateBySku(lineItems);
};

const buildBilldeskPayload = async (order) => {
  const items = await buildBilldeskItems(order);
  const addressParts = [
    order.address?.houseNo,
    order.address?.street,
    order.address?.landmark,
  ]
    .map((part) => (typeof part === 'string' ? part.trim() : ''))
    .filter(Boolean);

  return {
    eventId: `order-${order.orderNumber || order._id}-paid`,
    externalOrderId: String(order.orderNumber || order._id),
    currency: 'INR',
    customer: {
      name: order.address?.fullName || 'Customer',
      phone: order.address?.phone || '',
      address: addressParts.join(', ') || 'Coimbatore',
      city: order.address?.city || 'Coimbatore',
      state: 'Tamil Nadu',
    },
    items,
    shipping: Number(order.deliveryCharge || 0),
  };
};

const sendOrderToBillDesk = async (order) => {
  const webhookUrl = process.env.BILLDESK_WEBHOOK_URL;
  const webhookSecret = process.env.BILLDESK_WEBHOOK_SECRET;

  if (!webhookUrl || !webhookSecret) {
    console.warn('⚠️ BillDesk webhook env missing (BILLDESK_WEBHOOK_URL / BILLDESK_WEBHOOK_SECRET); skipping sync');
    return { skipped: true, reason: 'missing_env' };
  }

  if (!order?._id) {
    return { skipped: true, reason: 'missing_order' };
  }

  if (order.billdeskSync?.synced) {
    return { skipped: true, reason: 'already_synced' };
  }

  const now = new Date();

  try {
    const payload = await buildBilldeskPayload(order);
    if (!payload.items.length) {
      throw new Error('No billable SKU items found for order');
    }

    const body = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', webhookSecret)
      .update(body)
      .digest('hex');

    const response = await axios.post(webhookUrl, body, {
      headers: {
        'Content-Type': 'application/json',
        'x-billpilot-signature': `sha256=${signature}`,
      },
      timeout: 15000,
    });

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

    console.log(`✅ Order ${payload.externalOrderId} synced to BillDesk (${response.status})`);
    return { synced: true, statusCode: response.status, payload };
  } catch (err) {
    const statusCode = err.response?.status || null;
    const responseMsg = err.response?.data ? JSON.stringify(err.response.data) : err.message;
    console.error(`❌ BillDesk webhook failed for order ${order.orderNumber || order._id}:`, responseMsg);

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

module.exports = {
  buildBilldeskItems,
  buildBilldeskPayload,
  sendOrderToBillDesk,
};
