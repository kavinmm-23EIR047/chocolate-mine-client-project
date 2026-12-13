'use strict';

const crypto = require('crypto');
const axios = require('axios');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Addon = require('../models/Addon');
const User = require('../models/User');
const { getHsnCode, resolveOrderItemSku } = require('./skuService');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const formatIstDate = (dateVal) => {
  if (!dateVal) return undefined;
  const dt = new Date(dateVal);
  if (Number.isNaN(dt.getTime())) return undefined;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(dt);
};

const formatItemDisplayName = (item) => {
  const baseName = item.name || 'Item';
  const details = [];
  if (item.selectedFlavor || item.customFlavor) {
    details.push(item.selectedFlavor || item.customFlavor);
  }
  if (item.selectedWeight || item.customWeight) {
    details.push(item.selectedWeight || item.customWeight);
  }
  return details.length > 0 ? `${baseName} (${details.join(', ')})` : baseName;
};

const buildItemNote = (item) => {
  const parts = [];
  if (item.cakeMessage) parts.push(`Cake Message: ${item.cakeMessage}`);
  if (item.isCustomCake && item.customDetails) {
    const d = item.customDetails;
    if (d.designTheme) parts.push(`Theme: ${d.designTheme}`);
    if (d.tiers) parts.push(`Tiers: ${d.tiers}`);
    if (d.weight) parts.push(`Weight: ${d.weight}`);
    if (d.flavour) parts.push(`Flavour: ${d.flavour}`);
    if (d.messageOnCake) parts.push(d.messageOnCake);
    if (d.eggless) parts.push('Eggless');
    if (d.lessSugar) parts.push('Less Sugar');
    if (d.notes) parts.push(`Notes: ${d.notes}`);
  }
  if (item.couponCode) parts.push(`Coupon: ${item.couponCode}`);
  return parts.length > 0 ? parts.join(' | ').slice(0, 500) : undefined;
};

const aggregateLineItems = (rawItems) => {
  const map = new Map();
  for (const entry of rawItems) {
    if (!entry || !entry.quantity || entry.quantity <= 0) continue;
    const key = `${entry.sku || ''}::${entry.name || ''}::${entry.unitPrice ?? ''}::${entry.note || ''}`;
    const existing = map.get(key);
    if (existing) {
      existing.quantity += entry.quantity;
    } else {
      map.set(key, { ...entry });
    }
  }
  return Array.from(map.values());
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
    const unitPrice = Math.round(Number(item.finalPrice ?? item.price ?? 0));
    const itemNote = buildItemNote(item);

    if (item.isCustomCake) {
      const customLine = {
        name: formatItemDisplayName(item),
        quantity: qty,
        unitPrice,
        taxRate: 5,
        taxInclusive: true,
        hsnCode: getHsnCode(item.category),
      };
      if (itemNote) customLine.note = itemNote;
      lineItems.push(customLine);
    } else {
      const product = item.productId ? productMap.get(String(item.productId)) : null;
      const sku = item.sku || (product
        ? resolveOrderItemSku(product, {
            selectedWeight: item.selectedWeight || item.customWeight,
            selectedFlavor: item.selectedFlavor || item.customFlavor,
            isCustomCake: false,
          })
        : undefined);

      const lineItem = {
        name: formatItemDisplayName(item),
        quantity: qty,
        unitPrice,
        taxRate: 5,
        taxInclusive: true,
        hsnCode: getHsnCode(item.category || product?.category),
      };
      if (sku) lineItem.sku = sku;
      if (itemNote) lineItem.note = itemNote;
      lineItems.push(lineItem);
    }

    for (const addon of item.addons || []) {
      const addonDoc = addon.addonId ? addonMap.get(String(addon.addonId)) : null;
      const addonSku = addon.sku || addonDoc?.sku;
      const addonQty = Math.max(1, Math.round(Number(addon.qty || 1))) * qty;
      const addonLine = {
        name: addon.name || addonDoc?.name || 'Add-on',
        quantity: addonQty,
        unitPrice: Math.round(Number(addon.price ?? addonDoc?.price ?? 0)),
        taxRate: 5,
        taxInclusive: true,
        hsnCode: '1905',
      };
      if (addonSku) addonLine.sku = addonSku;
      lineItems.push(addonLine);
    }
  }

  return aggregateLineItems(lineItems);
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

  const streetAddress = addressParts.join(', ') || 'Coimbatore';
  const city = order.address?.city || 'Coimbatore';
  const state = 'Tamil Nadu';
  const pincode = order.address?.pincode ? String(order.address.pincode).trim() : undefined;

  const fullShippingAddress = [
    streetAddress,
    `${city}, ${state}${pincode ? ` - ${pincode}` : ''}`,
  ].filter(Boolean).join(', ');

  const couponCodes = Array.from(new Set(
    (order.items || []).map((i) => i.couponCode).filter(Boolean)
  ));

  const combinedNotes = [
    order.cakeMessage ? `Cake Message: ${order.cakeMessage}` : '',
    order.deliverySlot ? `Slot: ${order.deliverySlot}` : '',
    order.notes || '',
    'GST (5%): Inclusive on product price',
  ]
    .filter(Boolean)
    .join(' | ');

  const customer = {
    name: order.address?.fullName || 'Customer',
    phone: order.address?.phone || '',
    address: streetAddress,
    city,
    state,
  };
  if (customerEmail) customer.email = customerEmail;
  if (pincode) customer.pincode = pincode;

  const payload = {
    eventId: `order-${order.orderNumber || order._id}-paid`,
    externalOrderId: String(order.orderNumber || order._id),
    orderNumber: order.orderNumber || undefined,
    orderDate: order.createdAt ? new Date(order.createdAt).toISOString() : undefined,
    currency: 'INR',
    customer,
    shippingAddress: fullShippingAddress,
    items,
    shipping: Number(order.deliveryCharge || 0),
    convenienceFee: Number(order.convenienceFee || 0),
    discount: Number(order.discount || 0),
    taxInclusive: true,
    paymentMethod: order.paymentMethod === 'ONLINE' ? 'Razorpay' : (order.paymentMethod || 'Razorpay'),
    paymentStatus: order.paymentStatus === 'paid' ? 'PAID' : 'PENDING',
  };

  if (couponCodes.length > 0) {
    payload.couponCode = couponCodes.join(', ');
  }

  const deliveryDateStr = formatIstDate(order.deliveryDate);
  if (deliveryDateStr) {
    payload.deliveryDate = deliveryDateStr;
  }

  if (order.deliverySlot) {
    payload.deliverySlot = order.deliverySlot;
  }

  if (combinedNotes) {
    payload.notes = combinedNotes;
  }

  return payload;
};

const postWithRetry = async (url, body, headers, maxAttempts = 3) => {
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

const sendOrderToBillDesk = async (order) => {
  const webhookUrl = process.env.BILLDESK_WEBHOOK_URL;
  const webhookSecret = process.env.BILLDESK_WEBHOOK_SECRET;

  if (!webhookUrl || !webhookSecret) {
    console.warn('⚠️ OllaiBooks webhook env missing (BILLDESK_WEBHOOK_URL / BILLDESK_WEBHOOK_SECRET); skipping sync');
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
      throw new Error('No billable items found for order');
    }

    const body = JSON.stringify(payload);
    const signature = crypto
      .createHmac('sha256', webhookSecret)
      .update(body)
      .digest('hex');

    console.log(`📤 Sending order ${payload.externalOrderId} to OllaiBooks webhook...`);

    const response = await postWithRetry(webhookUrl, body, {
      'Content-Type': 'application/json',
      'x-billpilot-signature': `sha256=${signature}`,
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

module.exports = {
  buildBilldeskItems,
  buildBilldeskPayload,
  sendOrderToBillDesk,
};
